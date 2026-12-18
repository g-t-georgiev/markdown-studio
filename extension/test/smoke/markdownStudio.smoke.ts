/**
 * Markdown Studio's custom editor in a real window: it renders under the webview CSP in every
 * theme and opens in split mode; typing, Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z and Ctrl+S go through
 * VS Code; a CRLF file is edited in place; a document with everything that loads more (KaTeX
 * and its fonts, Shiki, Mermaid, data: and relative images, emoji) renders; export opens the
 * save dialog. run.ts checks every webview for CSP violations and console errors at the end.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { click, press, typeText } from "./cdp.ts";
import {
  luminance,
  MOD,
  type Scenario,
  sleep,
  type VsCode,
  waitFor,
  type Webview,
} from "./harness.ts";

const manifest = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
const viewType: string = manifest.contributes.customEditors[0].viewType;

const NOTES = "# Smoke\n\nFirst paragraph.\n\nLast line\n";
const CRLF = "# Windows\r\n\r\nLine one\r\nLine two\r\n";
/** A 1×1 PNG, as a relative image and as a data: URI. */
const PIXEL =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const FEATURES = [
  "# Features",
  "",
  "Inline math $e^{i\\pi} + 1 = 0$ and a display:",
  "",
  "$$",
  "\\int_0^1 x^2\\,dx = \\frac{1}{3}",
  "$$",
  "",
  "```ts",
  "const answer: number = 42;",
  "```",
  "",
  "```mermaid",
  "graph LR",
  "  A[Start] --> B[End]",
  "```",
  "",
  "![relative](pixel.png) ![inline](data:image/png;base64," + PIXEL + ")",
  "",
  "Emoji :rocket: :tada:",
  "",
  "Feature end",
  "",
].join("\n");

/** Markdown Studio's webview whose editor contains `marker`. */
const studio = (vs: VsCode, marker: string) =>
  vs.webview(
    `document.querySelector(".cm-content")?.textContent.includes(${JSON.stringify(marker)})`,
  );

const editorText = (view: Webview) =>
  view.eval<string>(
    `[...document.querySelectorAll(".cm-content .cm-line")].map((l) => l.textContent).join("\\n")`,
  );

/** Clicks at the end of the editor's line containing `text`. */
async function clickLine(vs: VsCode, view: Webview, text: string): Promise<void> {
  const r = await view.eval<{ x: number; y: number }>(`(() => {
    const line = [...document.querySelectorAll(".cm-content .cm-line")].find((l) => l.textContent.includes(${JSON.stringify(text)}));
    const b = line.getBoundingClientRect();
    return { x: b.right - 4, y: b.top + b.height / 2 };
  })()`);
  await click(vs.page, { x: view.origin.x + r.x, y: view.origin.y + r.y });
  await press(vs.page, "End");
}

/** The value of the quick input (VS Code's simple save dialog), if it is open. */
const quickInput = (vs: VsCode) =>
  vs.workbench<string | null>(`(() => {
    const widget = document.querySelector(".quick-input-widget");
    return widget && getComputedStyle(widget).display !== "none"
      ? (widget.querySelector("input")?.value ?? "")
      : null;
  })()`);

const scenario: Scenario = {
  name: "markdown-studio",
  settings: {
    "workbench.editorAssociations": { "*.md": viewType },
    "markdownStudio.defaultMode": "split",
    "markdownStudio.updates.check": false,
  },
  files: { "notes.md": NOTES, "crlf.md": CRLF, "features.md": FEATURES },
  async run({ vs, theme, full, workspace, check, screenshot }) {
    // Binary, so not in `files` (written as text).
    writeFileSync(join(workspace, "pixel.png"), Buffer.from(PIXEL, "base64"));
    const notes = join(workspace, "notes.md");

    await vs.quickOpen("notes.md");
    const view = await studio(vs, "First paragraph");
    await sleep(1500);
    await screenshot("open");

    const look = await view.eval<{ mode: string; preview: string; editor: string }>(`(() => {
      // The page itself is transparent over the editor background: compare text colours.
      const color = (el) => (el ? getComputedStyle(el).color : "");
      return {
        mode: document.getElementById("app")?.dataset.mode ?? "",
        preview: color(document.querySelector(".markdown-body p")),
        editor: color(document.querySelector(".cm-content .cm-line")),
      };
    })()`);
    check("opens in split mode (markdownStudio.defaultMode)", look.mode === "split");
    const lightText = (color: string) => color !== "" && luminance(color) > 0.5;
    check(
      `the preview and editor follow the ${theme.dark ? "dark" : "light"} theme`,
      lightText(look.preview) === theme.dark && lightText(look.editor) === theme.dark,
      JSON.stringify(look),
    );

    if (full) {
      // Typing reaches the VS Code document.
      await clickLine(vs, view, "Last line");
      await typeText(vs.page, " typed");
      await sleep(800);
      check("typing in Markdown Studio edits the document", (await vs.unsavedTabs()) > 0);
      check(
        "the typed text shows in the editor",
        (await editorText(view)).includes("Last line typed"),
      );

      // Undo and redo go through VS Code's history.
      await press(vs.page, "z", [MOD]);
      await sleep(800);
      check("Ctrl+Z undoes the typing", !(await editorText(view)).includes("typed"));
      await press(vs.page, "y", [MOD]);
      await sleep(800);
      check("Ctrl+Y redoes it", (await editorText(view)).includes("Last line typed"));
      await press(vs.page, "z", [MOD]);
      await sleep(800);
      await press(vs.page, "Z", [MOD, "Shift"]);
      await sleep(800);
      check("Ctrl+Shift+Z redoes it", (await editorText(view)).includes("Last line typed"));

      await press(vs.page, "s", [MOD]);
      await sleep(1200);
      check(
        "Ctrl+S saves",
        readFileSync(notes, "utf8") === NOTES.replace("Last line", "Last line typed"),
      );
      check("the unsaved marker clears", (await vs.unsavedTabs()) === 0);
      await screenshot("saved");

      // A CRLF file: the edit lands in place and the file keeps its line endings.
      const crlf = join(workspace, "crlf.md");
      await vs.quickOpen("crlf.md");
      const windows = await studio(vs, "Line two");
      await sleep(1000);
      await clickLine(vs, windows, "Line one");
      await typeText(vs.page, " edited");
      await sleep(800);
      await press(vs.page, "s", [MOD]);
      await sleep(1200);
      const saved = readFileSync(crlf, "utf8");
      check(
        "a CRLF file is edited in place and stays CRLF",
        saved === CRLF.replace("Line one", "Line one edited"),
        JSON.stringify(saved),
      );
      await screenshot("crlf");
    }

    // Everything that loads more than text.
    await vs.quickOpen("features.md");
    const features = await studio(vs, "Feature end");
    const probe = `(() => {
      const body = document.querySelector(".markdown-body");
      const images = [...body.querySelectorAll("img")];
      return {
        math: !!body.querySelector(".katex"),
        katexFonts: [...document.fonts].some((f) => f.family.includes("KaTeX") && f.status === "loaded"),
        code: !!body.querySelector("pre.highlighted"),
        mermaid: !!body.querySelector(".mermaid-diagram svg"),
        images: images.length === 2 && images.every((i) => i.complete && i.naturalWidth > 0),
        emoji: body.textContent.includes("\\u{1F680}"),
      };
    })()`;
    type Rendered = Record<string, boolean>;
    const rendered = await waitFor(async () => {
      const r = await features.eval<Rendered>(probe);
      return Object.values(r).every(Boolean) ? r : null;
    }, 30_000).catch(() => features.eval<Rendered>(probe));
    const missing = Object.keys(rendered).filter((k) => !rendered[k]);
    check(
      "math, KaTeX fonts, code, Mermaid, images and emoji render",
      missing.length === 0,
      missing.length ? `missing: ${missing.join(", ")}` : undefined,
    );
    await screenshot("features");

    if (full) {
      // Export builds the page in the webview, then VS Code asks where to save it.
      await vs.command("Markdown Studio: Export HTML");
      const dialog = await waitFor(async () => (await quickInput(vs)) ?? false).catch(() => null);
      check(
        "Export HTML builds the page and opens the save dialog",
        dialog?.includes("features.html") ?? false,
        JSON.stringify(dialog),
      );
      await press(vs.page, "Escape");
      await sleep(600);
      await vs.command("Markdown Studio: Copy as HTML");
      await sleep(2000);
    }
  },
};

export default scenario;
