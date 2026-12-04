/**
 * The colour scheme: the system's (`prefers-color-scheme`), unless the host sets one. VS Code
 * does (its theme, from the webview's body class): then every `prefers-color-scheme` rule of
 * the page's stylesheets is pinned to that scheme (the media query cannot be relied on to
 * follow VS Code's theme).
 */
export type Scheme = "light" | "dark";

// No matchMedia in tests (Node).
const system = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
let forced: Scheme | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());
system?.addEventListener("change", () => forced === null && notify());

export function currentScheme(): Scheme {
  return forced ?? (system?.matches ? "dark" : "light");
}

/** Called when the scheme changes. */
export function onSchemeChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const SCHEME_QUERY = /\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/g;
/** Each rewritten rule's own media text. */
const original = new Map<CSSMediaRule, string>();

/** A media text with its colour-scheme queries made always true or always false. */
export function pinMedia(text: string, scheme: Scheme): string {
  return text.replace(SCHEME_QUERY, (_, s: string) =>
    s === scheme ? "(min-width: 0px)" : "(max-width: -1px)",
  );
}

function pinRules(rules: CSSRuleList, scheme: Scheme | null): void {
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule) {
      const text = original.get(rule) ?? rule.media.mediaText;
      if (SCHEME_QUERY.test(text)) {
        SCHEME_QUERY.lastIndex = 0;
        original.set(rule, text);
        rule.media.mediaText = scheme ? pinMedia(text, scheme) : text;
        if (!scheme) original.delete(rule);
      }
    }
    if ("cssRules" in rule) pinRules((rule as CSSGroupingRule).cssRules, scheme);
  }
}

function pinSheets(scheme: Scheme | null): void {
  for (const sheet of document.styleSheets) {
    try {
      pinRules(sheet.cssRules, scheme);
    } catch {
      /* a sheet from another origin: nothing of ours */
    }
  }
}

let watching = false;
/** Stylesheets loaded later (lazy chunks: KaTeX, Mermaid) are pinned too. */
function watchSheets(): void {
  if (watching) return;
  watching = true;
  new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes) {
        if (node instanceof HTMLLinkElement)
          node.addEventListener("load", () => forced && pinSheets(forced), { once: true });
        else if (node instanceof HTMLStyleElement && forced) pinSheets(forced);
      }
  }).observe(document.head, { childList: true });
}

/** Use `scheme` whatever the system prefers (null: follow the system again). */
export function setScheme(scheme: Scheme | null): void {
  if (scheme === forced) return;
  forced = scheme;
  document.documentElement.style.colorScheme = scheme ?? "";
  watchSheets();
  pinSheets(scheme);
  notify();
}

/** Run `fn` with the stylesheets' own media queries (an export reads and pins them itself). */
export function withSystemMedia<T>(fn: () => T): T {
  const scheme = forced;
  if (!scheme) return fn();
  pinSheets(null);
  try {
    return fn();
  } finally {
    pinSheets(scheme);
  }
}

/** VS Code's theme kind from the webview's body class, kept up to date. */
export function followVsCodeTheme(): void {
  const apply = () => {
    const c = document.body.classList;
    const dark = c.contains("vscode-dark") || c.contains("vscode-high-contrast");
    const light = c.contains("vscode-light") || c.contains("vscode-high-contrast-light");
    setScheme(dark && !c.contains("vscode-high-contrast-light") ? "dark" : light ? "light" : null);
  };
  apply();
  new MutationObserver(apply).observe(document.body, {
    attributes: true,
    attributeFilter: ["class"],
  });
}
