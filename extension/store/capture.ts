/**
 * Renders the store listing's images into extension/store/: the extension icon (256 px, from
 * public/favicon.svg) and the screenshots the store README links to.
 *
 *   bun run build:extension && bun extension/store/capture.ts
 *
 * Installs the packed extension (dist-extension/markdown-studio-editor-<version>.vsix) into a fresh profile
 * per screenshot of the VS Code that `test:host` downloads, opens extension/store/sample.md and drives the window over the
 * DevTools protocol (the smoke test's client, extension/test/smoke/cdp.ts). The README links to
 * the committed PNGs on raw.githubusercontent.com (dev branch), so they never go into the
 * .vsix: commit them after regenerating.
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  downloadAndUnzipVSCode,
  resolveCliPathFromVSCodeExecutablePath,
} from "@vscode/test-electron";
import {
  CdpSession,
  contentContext,
  evaluateIn,
  listTargets,
  type Modifier,
} from "../test/smoke/cdp.ts";
import { vsixName } from "../../scripts/versions.ts";

const at = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const OUT = at("extension/store");
const WIDTH = 1280;
const HEIGHT = 800;
const MOD: Modifier = process.platform === "darwin" ? "Meta" : "Control";

const VERSION = (JSON.parse(readFileSync(at("package.json"), "utf8")) as { version: string })
  .version;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(probe: () => Promise<T | null | undefined | false>, ms = 60_000) {
  const start = Date.now();
  for (;;) {
    try {
      const value = await probe();
      if (value) return value;
    } catch {
      // Targets come and go while VS Code starts; keep probing.
    }
    if (Date.now() - start > ms) throw new Error("timed out");
    await sleep(250);
  }
}

/** A key chord on the workbench, e.g. chord(page, "KeyM", "m", 77, ["Control", "Shift"]). */
async function chord(
  page: CdpSession,
  code: string,
  key: string,
  keyCode: number,
  modifiers: Modifier[],
) {
  const bits = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };
  const mask = modifiers.reduce((m, mod) => m | bits[mod], 0);
  const base = { modifiers: mask, code, key, windowsVirtualKeyCode: keyCode };
  await page.send("Input.dispatchKeyEvent", { type: "keyDown", ...base });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
}

interface Shot {
  name: string;
  theme: string;
  mode: "preview" | "edit" | "split";
  /** Hide the side bar (Explorer). */
  noSideBar?: boolean;
  /** Open the Problems panel. */
  problems?: boolean;
  /** Text of a preview element to scroll to the top. */
  scrollTo?: string;
}

const SHOTS: Shot[] = [
  { name: "split-dark", theme: "Default Dark Modern", mode: "split" },
  {
    name: "preview-light",
    theme: "Default Light Modern",
    mode: "preview",
    noSideBar: true,
    scrollTo: "Diagrams",
  },
  {
    name: "problems-dark",
    theme: "Default Dark Modern",
    mode: "split",
    problems: true,
    scrollTo: "Extended syntax",
  },
];

async function capture(shot: Shot, port: number): Promise<void> {
  const profile = mkdtempSync(join(tmpdir(), "markdown-studio-store-profile-"));
  mkdirSync(join(profile, "User"), { recursive: true });
  writeFileSync(
    join(profile, "User", "settings.json"),
    JSON.stringify({
      "workbench.colorTheme": shot.theme,
      "workbench.editorAssociations": { "*.md": "markdownStudio.editor" },
      "markdownStudio.defaultMode": shot.mode,
      "markdownStudio.compatibility.targets": ["github"],
      "markdownStudio.updates.check": false,
      "workbench.startupEditor": "none",
      "window.restoreWindows": "none",
      "security.workspace.trust.enabled": false,
      "update.mode": "none",
      "telemetry.telemetryLevel": "off",
      "chat.disableAIFeatures": true,
      "workbench.secondarySideBar.defaultVisibility": "hidden",
      "workbench.layoutControl.enabled": false,
      "window.commandCenter": false,
    }),
  );
  const workspace = join(mkdtempSync(join(tmpdir(), "markdown-studio-store-")), "notes");
  mkdirSync(workspace);
  const file = join(workspace, "release-notes.md");
  copyFileSync(at("extension/store/sample.md"), file);
  writeFileSync(
    join(workspace, "guide.md"),
    "# Guide\n\nSee the [release notes](release-notes.md).\n",
  );
  writeFileSync(join(workspace, "README.md"), "# Notes\n");

  // Installed, not run from dist-extension/unpacked: a development host says so in the title bar.
  const executable = await downloadAndUnzipVSCode("stable");
  const dirs = [`--user-data-dir=${profile}`, `--extensions-dir=${join(profile, "extensions")}`];
  execFileSync(
    resolveCliPathFromVSCodeExecutablePath(executable),
    [
      "--install-extension",
      at(`dist-extension/${vsixName("markdown-studio-editor", VERSION)}`),
      ...dirs,
    ],
    { stdio: "inherit", shell: process.platform === "win32" },
  );
  const child: ChildProcess = spawn(
    executable,
    [
      `--remote-debugging-port=${port}`,
      ...dirs,
      "--skip-welcome",
      "--skip-release-notes",
      "--disable-workspace-trust",
      "--new-window",
      workspace,
      file,
    ],
    { stdio: "ignore" },
  );
  try {
    const target = await waitFor(async () =>
      (await listTargets(port)).find((t) => t.type === "page"),
    );
    const page = await CdpSession.connect(target.webSocketDebuggerUrl);
    await page.send("Runtime.enable");
    await page.send("Emulation.setDeviceMetricsOverride", {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });
    // The Markdown Studio webview, once the preview has rendered the diagram.
    const studio = await waitFor(async () => {
      for (const t of (await listTargets(port)).filter((t) => t.type === "iframe")) {
        const session = await CdpSession.connect(t.webSocketDebuggerUrl);
        const ctx = await contentContext(session);
        const ready = await evaluateIn<boolean>(
          session,
          ctx,
          `!!document.querySelector(".markdown-body svg[id^='mermaid'], .markdown-body .mermaid svg")`,
        );
        if (ready) return { session, ctx };
        session.close();
      }
      return null;
    });
    if (shot.noSideBar) await chord(page, "KeyB", "b", 66, [MOD]);
    if (shot.problems) await chord(page, "KeyM", "M", 77, [MOD, "Shift"]);
    await sleep(1500);
    if (shot.scrollTo)
      await evaluateIn(
        studio.session,
        studio.ctx,
        `(() => {
          const el = [...document.querySelectorAll(".markdown-body h1, .markdown-body h2")]
            .find((h) => h.textContent.includes(${JSON.stringify(shot.scrollTo)}));
          el?.scrollIntoView({ block: "start" });
        })()`,
      );
    await sleep(1500);
    const { data } = await page.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(OUT, `${shot.name}.png`), Buffer.from(data as string, "base64"));
    console.log(`extension/store/${shot.name}.png`);

    if (shot === SHOTS[0]) {
      // The icon: the app's SVG drawn at 256 px by Chromium.
      const svg = readFileSync(at("public/favicon.svg")).toString("base64");
      const { result } = await page.send("Runtime.evaluate", {
        expression: `(async () => {
          const img = new Image();
          img.src = "data:image/svg+xml;base64,${svg}";
          await img.decode();
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 256;
          canvas.getContext("2d").drawImage(img, 0, 0, 256, 256);
          return canvas.toDataURL("image/png").split(",")[1];
        })()`,
        awaitPromise: true,
        returnByValue: true,
      });
      writeFileSync(join(OUT, "icon.png"), Buffer.from(result.value as string, "base64"));
      console.log("extension/store/icon.png");
    }
    studio.session.close();
    page.close();
  } finally {
    child.kill();
    await sleep(1500);
  }
}

mkdirSync(OUT, { recursive: true });
let port = 9351;
for (const shot of SHOTS) await capture(shot, port++);
