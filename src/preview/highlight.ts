import type { HighlighterGeneric } from "shiki";

/**
 * Lazy Shiki highlighting for preview code blocks. The highlighter and each
 * grammar load on first use (separate chunks), and results are cached so
 * re-renders while typing are synchronous and flicker-free.
 */

const THEMES = { light: "github-light", dark: "github-dark" } as const;
const ALIASES: Record<string, string> = {
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  ps: "powershell",
  yml: "yaml",
};
const MAX_CACHE = 500;

type Highlighter = HighlighterGeneric<string, string>;
let highlighterPromise: Promise<Highlighter> | null = null;
let bundledLanguages: Record<string, unknown> = {};
const cache = new Map<string, string>();

function getHighlighter(): Promise<Highlighter> {
  highlighterPromise ??= import("shiki").then(async (shiki) => {
    bundledLanguages = shiki.bundledLanguages;
    return (await shiki.createHighlighter({
      themes: [THEMES.light, THEMES.dark],
      langs: [],
    })) as Highlighter;
  });
  return highlighterPromise;
}

function cacheKey(lang: string, code: string): string {
  return `${lang}\u0000${code}`;
}

function normalizeLang(lang: string): string {
  const l = lang.toLowerCase();
  return ALIASES[l] ?? l;
}

/** Highlighted inner HTML for a `<code>` element, if already cached. */
export function cachedHighlight(lang: string, code: string): string | undefined {
  return cache.get(cacheKey(normalizeLang(lang), code));
}

/** Highlight to the inner HTML of a `<code>` element (lines as spans). Returns null for unknown languages. */
export async function highlight(lang: string, code: string): Promise<string | null> {
  const name = normalizeLang(lang);
  const key = cacheKey(name, code);
  const hit = cache.get(key);
  if (hit !== undefined) return hit;

  const highlighter = await getHighlighter();
  if (!highlighter.getLoadedLanguages().includes(name)) {
    if (!(name in bundledLanguages)) return null;
    await highlighter.loadLanguage(name as never);
  }

  const html = highlighter.codeToHtml(code.replace(/\n$/, ""), {
    lang: name,
    themes: THEMES,
    defaultColor: false,
  });
  // Keep only the contents of <code>…</code>; the preview owns the <pre> wrapper.
  const inner = /<code[^>]*>([\s\S]*)<\/code>/.exec(html)?.[1] ?? null;
  if (inner !== null) {
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
    cache.set(key, inner);
  }
  return inner;
}
