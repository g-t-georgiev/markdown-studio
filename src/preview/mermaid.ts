/**
 * Lazy, theme-aware Mermaid rendering. Mermaid (~1 MB) is only fetched when a
 * document actually contains a ```mermaid block. Rendered SVGs are cached per
 * (theme, source) so re-renders while typing reuse them.
 */

type MermaidApi = typeof import("mermaid").default;

let mermaidPromise: Promise<MermaidApi> | null = null;
let configuredTheme: string | null = null;
let counter = 0;
const cache = new Map<string, string>();
const MAX_CACHE = 100;

const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

function currentTheme(): "dark" | "default" {
  return darkQuery.matches ? "dark" : "default";
}

async function getMermaid(): Promise<MermaidApi> {
  mermaidPromise ??= import("mermaid").then((m) => m.default);
  const mermaid = await mermaidPromise;
  const theme = currentTheme();
  if (configuredTheme !== theme) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme,
      fontFamily: "inherit",
    });
    configuredTheme = theme;
  }
  return mermaid;
}

export function cachedMermaid(source: string): string | undefined {
  return cache.get(`${currentTheme()}\u0000${source}`);
}

export type MermaidResult = { svg: string } | { error: string };

export async function renderMermaid(source: string): Promise<MermaidResult> {
  const key = `${currentTheme()}\u0000${source}`;
  const hit = cache.get(key);
  if (hit) return { svg: hit };

  const mermaid = await getMermaid();
  try {
    const { svg } = await mermaid.render(`mermaid-${++counter}`, source);
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
    cache.set(key, svg);
    return { svg };
  } catch (err) {
    // Mermaid leaves an error element in <body> when rendering fails.
    document.getElementById(`dmermaid-${counter}`)?.remove();
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** Invoke `cb` when the colour scheme changes (diagrams must be re-rendered). */
export function onThemeChange(cb: () => void): void {
  darkQuery.addEventListener("change", cb);
}
