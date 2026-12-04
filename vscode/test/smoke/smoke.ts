/**
 * Smoke test of the extension in a real VS Code window, driven with real input.
 *
 * Starts the VS Code that `test:vscode` downloaded with the built extension (vscode/out) and
 * remote debugging, then drives it over the DevTools protocol (cdp.ts): rendering under the
 * real webview CSP, typing, Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z through VS Code, Ctrl+S, a CRLF
 * file, and the dark, light and high-contrast themes. Screenshots go to
 * test-results/vscode-smoke/.
 *
 *   bun run test:smoke        builds the extension first
 *   SMOKE_DARK_ONLY=1         only the full run in the dark theme
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { downloadAndUnzipVSCode } from "@vscode/test-electron";
import {
  CdpSession,
  click,
  contentContext,
  evaluateIn,
  listTargets,
  press,
  typeText,
  type Modifier,
} from "./cdp.ts";

const at = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const EXTENSION = at("vscode/out");
const OUT = at("test-results/vscode-smoke");
const MOD: Modifier = process.platform === "darwin" ? "Meta" : "Control";
const VIEW_TYPE = "markdownStudio.editor";

const NOTES = "# Smoke\n\nFirst paragraph.\n\nLast line\n";
const CRLF = "# Windows\r\n\r\nLine one\r\nLine two\r\n";

const results: { name: string; ok: boolean }[] = [];
function check(name: string, ok: boolean, detail?: string): void {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(
  probe: () => Promise<T | null | undefined | false>,
  ms = 20_000,
): Promise<T> {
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

/** A Markdown Studio webview: its content frame and where it sits in the window. */
interface Studio {
  session: CdpSession;
  ctx: number;
  origin: { x: number; y: number };
  logs: string[];
}

class VsCode {
  readonly child: ChildProcess;
  readonly page: CdpSession;
  readonly pageCtx: number;
  readonly port: number;

  private constructor(child: ChildProcess, page: CdpSession, pageCtx: number, port: number) {
    this.child = child;
    this.page = page;
    this.pageCtx = pageCtx;
    this.port = port;
  }

  static async launch(port: number, profile: string, workspace: string, file: string) {
    const executable = await downloadAndUnzipVSCode("stable");
    const child = spawn(
      executable,
      [
        `--remote-debugging-port=${port}`,
        `--extensionDevelopmentPath=${EXTENSION}`,
        `--user-data-dir=${profile}`,
        `--extensions-dir=${join(profile, "extensions")}`,
        "--disable-extensions",
        "--skip-welcome",
        "--skip-release-notes",
        "--disable-workspace-trust",
        "--new-window",
        workspace,
        file,
      ],
      { stdio: "ignore" },
    );
    const target = await waitFor(
      async () => (await listTargets(port)).find((t) => t.type === "page"),
      60_000,
    );
    const page = await CdpSession.connect(target.webSocketDebuggerUrl);
    await page.send("Runtime.enable");
    const ctx = await contentContext(page);
    await page.send("Emulation.setDeviceMetricsOverride", {
      width: 1400,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    return new VsCode(child, page, ctx, port);
  }

  workbench<T>(expression: string): Promise<T> {
    return evaluateIn<T>(this.page, this.pageCtx, expression);
  }

  /** The Markdown Studio webview whose editor contains `marker`. */
  studio(marker: string, ms = 30_000): Promise<Studio> {
    return waitFor(async () => {
      for (const target of (await listTargets(this.port)).filter((t) => t.type === "iframe")) {
        const session = await CdpSession.connect(target.webSocketDebuggerUrl);
        const logs: string[] = [];
        session.on("Log.entryAdded", (p) => logs.push(`${p.entry.level}: ${p.entry.text}`));
        await session.send("Log.enable");
        const ctx = await contentContext(session);
        const found = await evaluateIn<boolean>(
          session,
          ctx,
          `!!document.querySelector(".cm-content")?.textContent.includes(${JSON.stringify(marker)})`,
        );
        if (!found) {
          session.close();
          continue;
        }
        // Offset of the content frame: the webview's iframe in the workbench, then its inner
        // frame inside the webview's host page.
        const id = new URL(target.url).searchParams.get("id");
        const outer = await this.workbench<{ x: number; y: number } | null>(`(() => {
          const frame = [...document.querySelectorAll("iframe")].find((f) => f.src.includes(${JSON.stringify(id)}));
          const r = frame?.getBoundingClientRect();
          return r && r.width > 0 ? { x: r.left, y: r.top } : null;
        })()`);
        const { frameTree } = await session.send("Page.getFrameTree");
        const host = await session.send("Page.createIsolatedWorld", {
          frameId: frameTree.frame.id,
        });
        const inner = await evaluateIn<{ x: number; y: number }>(
          session,
          host.executionContextId,
          `(() => { const r = document.getElementById("active-frame")?.getBoundingClientRect(); return r ? { x: r.left, y: r.top } : { x: 0, y: 0 }; })()`,
        );
        if (!outer) {
          session.close();
          continue;
        }
        return { session, ctx, origin: { x: outer.x + inner.x, y: outer.y + inner.y }, logs };
      }
      return null;
    }, ms);
  }

  async screenshot(name: string): Promise<void> {
    const { data } = await this.page.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(OUT, `${name}.png`), Buffer.from(data as string, "base64"));
  }

  async quickOpen(file: string): Promise<void> {
    await press(this.page, "p", [MOD]);
    await sleep(600);
    await typeText(this.page, file);
    await sleep(900);
    await press(this.page, "Enter");
  }

  async close(): Promise<void> {
    this.page.close();
    this.child.kill();
    await sleep(1500);
  }
}

const inStudio = <T>(studio: Studio, expression: string) =>
  evaluateIn<T>(studio.session, studio.ctx, expression);

const editorText = (studio: Studio) =>
  inStudio<string>(
    studio,
    `[...document.querySelectorAll(".cm-content .cm-line")].map((l) => l.textContent).join("\\n")`,
  );

/** Click at the end of the editor's line containing `text` (window coordinates). */
async function clickLine(vs: VsCode, studio: Studio, text: string): Promise<void> {
  const r = await inStudio<{ x: number; y: number }>(
    studio,
    `(() => {
      const line = [...document.querySelectorAll(".cm-content .cm-line")].find((l) => l.textContent.includes(${JSON.stringify(text)}));
      const b = line.getBoundingClientRect();
      return { x: b.right - 4, y: b.top + b.height / 2 };
    })()`,
  );
  await click(vs.page, { x: studio.origin.x + r.x, y: studio.origin.y + r.y });
  await press(vs.page, "End");
}

const unsavedTabs = (vs: VsCode) =>
  vs.workbench<number>(`document.querySelectorAll(".tab.dirty").length`);

function profileFor(theme: string): string {
  const profile = mkdtempSync(join(tmpdir(), "markdown-studio-smoke-profile-"));
  mkdirSync(join(profile, "User"), { recursive: true });
  const settings = {
    "workbench.colorTheme": theme,
    "workbench.editorAssociations": { "*.md": VIEW_TYPE },
    "markdownStudio.defaultMode": "split",
    "markdownStudio.updates.check": false,
    "workbench.startupEditor": "none",
    "window.restoreWindows": "none",
    "security.workspace.trust.enabled": false,
    "update.mode": "none",
    "telemetry.telemetryLevel": "off",
    "chat.disableAIFeatures": true,
    "workbench.secondarySideBar.defaultVisibility": "hidden",
  };
  writeFileSync(join(profile, "User", "settings.json"), JSON.stringify(settings, null, 2));
  return profile;
}

/** Relative luminance (0 dark … 1 light) of a CSS rgb() colour. */
function luminance(color: string): number {
  const [r, g, b] = (color.match(/[\d.]+/g) ?? ["0", "0", "0"]).map(Number);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

async function run(label: string, theme: string, dark: boolean, port: number, full: boolean) {
  const workspace = mkdtempSync(join(tmpdir(), "markdown-studio-smoke-ws-"));
  const notes = join(workspace, "notes.md");
  const crlf = join(workspace, "crlf.md");
  writeFileSync(notes, NOTES);
  writeFileSync(crlf, CRLF);
  let vs: VsCode | null = null;
  try {
    vs = await VsCode.launch(port, profileFor(theme), workspace, notes);
    const code = vs;
    const studio = await code.studio("First paragraph");
    await sleep(1500);
    await code.screenshot(`${label}-1-open`);

    const look = await inStudio<{ body: string; mode: string; preview: string; editor: string }>(
      studio,
      `(() => {
        // The page itself is transparent over the editor background: compare text colours.
        const color = (el) => el ? getComputedStyle(el).color : "";
        return {
          body: document.body.className,
          mode: document.getElementById("app")?.dataset.mode ?? "",
          preview: color(document.querySelector(".markdown-body p")),
          editor: color(document.querySelector(".cm-content .cm-line")),
        };
      })()`,
    );
    check(`[${label}] opens in split mode (markdownStudio.defaultMode)`, look.mode === "split");
    // Light text on a dark theme, dark text on a light one.
    const lightText = (color: string) => color !== "" && luminance(color) > 0.5;
    check(
      `[${label}] the preview and editor follow the ${dark ? "dark" : "light"} theme`,
      lightText(look.preview) === dark && lightText(look.editor) === dark,
      JSON.stringify(look),
    );

    if (full) {
      // Typing reaches the VS Code document.
      await clickLine(code, studio, "Last line");
      await typeText(code.page, " typed");
      await sleep(800);
      check("typing in Markdown Studio edits the document", (await unsavedTabs(code)) > 0);
      const typed = (await editorText(studio)).includes("Last line typed");
      check("the typed text shows in the editor", typed);

      // Undo and redo go through VS Code's history.
      await press(code.page, "z", [MOD]);
      await sleep(800);
      check("Ctrl+Z undoes the typing", !(await editorText(studio)).includes("typed"));
      await press(code.page, "y", [MOD]);
      await sleep(800);
      check("Ctrl+Y redoes it", (await editorText(studio)).includes("Last line typed"));
      await press(code.page, "z", [MOD]);
      await sleep(800);
      await press(code.page, "Z", [MOD, "Shift"]);
      await sleep(800);
      check("Ctrl+Shift+Z redoes it", (await editorText(studio)).includes("Last line typed"));

      // Save.
      await press(code.page, "s", [MOD]);
      await sleep(1200);
      check(
        "Ctrl+S saves",
        readFileSync(notes, "utf8") === NOTES.replace("Last line", "Last line typed"),
      );
      check("the unsaved marker clears", (await unsavedTabs(code)) === 0);
      await code.screenshot(`${label}-2-saved`);

      // A CRLF file: the edit lands in place and the file keeps its line endings.
      await code.quickOpen("crlf.md");
      const windows = await code.studio("Line two");
      await sleep(1000);
      await clickLine(code, windows, "Line one");
      await typeText(code.page, " edited");
      await sleep(800);
      await press(code.page, "s", [MOD]);
      await sleep(1200);
      const saved = readFileSync(crlf, "utf8");
      check(
        "a CRLF file is edited in place and stays CRLF",
        saved === CRLF.replace("Line one", "Line one edited"),
        JSON.stringify(saved),
      );
      await code.screenshot(`${label}-3-crlf`);
      windows.session.close();
    }

    const csp = studio.logs.filter((l) => /Content Security Policy|Refused to/i.test(l));
    check(`[${label}] no CSP violations`, csp.length === 0, csp.slice(0, 2).join(" | "));
    const errors = studio.logs.filter((l) => l.startsWith("error"));
    check(
      `[${label}] no errors in the webview console`,
      errors.length === 0,
      errors.slice(0, 2).join(" | "),
    );
    studio.session.close();
  } catch (error) {
    check(`[${label}] run completed`, false, String(error));
    await vs?.screenshot(`${label}-error`).catch(() => undefined);
  } finally {
    await vs?.close();
  }
}

mkdirSync(OUT, { recursive: true });
await run("dark", "Default Dark Modern", true, 9341, true);
if (!process.env.SMOKE_DARK_ONLY) {
  await run("light", "Default Light Modern", false, 9342, false);
  await run("high-contrast", "Default High Contrast", true, 9343, false);
}
const failed = results.filter((r) => !r.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed. Screenshots: ${OUT}`,
);
process.exit(failed.length ? 1 : 0);
