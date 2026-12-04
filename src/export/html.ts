import { currentScheme, withSystemMedia } from "../theme.ts";
import { filterCss, type RuleLike } from "./css.ts";

/** Layout for the exported page; the app's own layout rules are left behind. */
const PAGE_CSS = `
body { margin: 0; background: var(--bg, Canvas); color: var(--fg, CanvasText); }
.markdown-body { box-sizing: border-box; max-width: 880px; margin: 0 auto; padding: 48px 32px; }
.markdown-body .katex-display { text-align: center; }
@media print {
  body { background: none; }
  .markdown-body { max-width: none; padding: 0; }
}`;

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
  );
}

export interface PageParts {
  title: string;
  css: string;
  body: string;
  colorScheme: "light" | "dark";
}

/** A standalone HTML document around exported content. */
export function documentHtml({ title, css, body, colorScheme }: PageParts): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="${colorScheme}">
<meta name="generator" content="Markdown Studio">
<title>${escapeHtml(title)}</title>
<style>
${css}
${PAGE_CSS}
</style>
</head>
<body>
<article class="markdown-body">
${body}
</article>
</body>
</html>
`;
}

/**
 * Make a copy of the preview static: no buttons or app state, math as MathML (so no fonts are
 * needed), folded callouts open, diagrams at their normal size.
 */
export function cleanContent(root: HTMLElement): void {
  root
    .querySelectorAll("button.copy-code, .diagram-controls, .diagram-status, .alert-fold")
    .forEach((el) => el.remove());
  for (const alert of root.querySelectorAll(".markdown-alert"))
    alert.classList.remove("collapsed", "foldable");
  for (const title of root.querySelectorAll(".markdown-alert-title")) {
    title.removeAttribute("tabindex");
    title.removeAttribute("role");
    title.removeAttribute("aria-expanded");
  }
  for (const figure of root.querySelectorAll<HTMLElement>(".mermaid-diagram")) {
    figure.classList.remove("zoomed", "panning");
    figure.removeAttribute("data-source");
    figure.querySelector<HTMLElement>(".diagram-canvas")?.removeAttribute("style");
  }
  for (const box of root.querySelectorAll<HTMLInputElement>("input[type=checkbox]")) {
    box.setAttribute("disabled", "");
    box.removeAttribute("title");
  }
  for (const katex of root.querySelectorAll(".katex")) {
    const math = katex.querySelector(".katex-mathml math");
    if (!math) continue;
    if (katex.parentElement?.classList.contains("katex-display"))
      math.setAttribute("display", "block");
    katex.replaceWith(math);
  }
  for (const el of root.querySelectorAll("[data-line]")) el.removeAttribute("data-line");
  for (const el of root.querySelectorAll(".flash")) el.classList.remove("flash");
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Embed images as data URIs. Ones that cannot be fetched (other sites without CORS) keep their URL. */
export async function inlineImages(root: HTMLElement): Promise<void> {
  await Promise.all(
    [...root.querySelectorAll<HTMLImageElement>("img")].map(async (img) => {
      const src = img.getAttribute("src");
      if (!src) {
        img.removeAttribute("src");
        return;
      }
      if (src.startsWith("data:")) return;
      try {
        const response = await fetch(src);
        if (!response.ok) throw new Error(String(response.status));
        img.setAttribute("src", await dataUrl(await response.blob()));
      } catch {
        if (src.startsWith("blob:")) img.removeAttribute("src");
      }
    }),
  );
}

/** The page's CSS rules that style something in `content`, pinned to one colour scheme. */
export function collectCss(content: HTMLElement, scheme: "light" | "dark"): string {
  // In VS Code the page's colour-scheme rules are pinned to its theme: read the real ones.
  return withSystemMedia(() => collectPinned(content, scheme));
}

function collectPinned(content: HTMLElement, scheme: "light" | "dark"): string {
  const dark = scheme === "dark";
  const rules: RuleLike[] = [];
  for (const sheet of document.styleSheets) {
    try {
      rules.push(...(sheet.cssRules as unknown as Iterable<RuleLike>));
    } catch {
      // A sheet from another origin cannot be read; nothing of ours lives there.
    }
  }
  return filterCss(rules, {
    keep: (selector) => {
      if (!selector) return true;
      try {
        return content.matches(selector) || content.querySelector(selector) !== null;
      } catch {
        return true; // a selector this test cannot handle: keep it rather than lose styling
      }
    },
    media: (condition) => {
      if (!/prefers-color-scheme/.test(condition)) return null;
      if (/^\(prefers-color-scheme:\s*(dark|light)\)$/.test(condition.trim()))
        return condition.includes("dark") === dark;
      return null;
    },
  });
}

/** A static copy of the rendered preview, ready to export or copy. */
export async function staticCopy(preview: HTMLElement): Promise<HTMLElement> {
  const copy = preview.cloneNode(true) as HTMLElement;
  cleanContent(copy);
  await inlineImages(copy);
  return copy;
}

export { currentScheme };

/**
 * A self-contained HTML document of the rendered preview, in the colour scheme on screen
 * unless another is asked for (printing asks for light).
 */
export async function exportHtml(
  preview: HTMLElement,
  title: string,
  scheme = currentScheme(),
): Promise<string> {
  const copy = await staticCopy(preview);
  return documentHtml({
    title,
    css: collectCss(copy, scheme),
    body: copy.innerHTML,
    colorScheme: scheme,
  });
}

/** Print a document through a hidden frame, so the app's own page and theme stay out of it. */
export async function printHtml(html: string): Promise<void> {
  // A frame left by an earlier print whose afterprint never came.
  document.querySelectorAll("iframe.print-frame").forEach((f) => f.remove());
  const frame = document.createElement("iframe");
  frame.className = "print-frame";
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  frame.srcdoc = html;
  document.body.append(frame);
  await loaded;
  const win = frame.contentWindow!;
  win.addEventListener("afterprint", () => setTimeout(() => frame.remove(), 0), { once: true });
  win.focus();
  win.print();
}
