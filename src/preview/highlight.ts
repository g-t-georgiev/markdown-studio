import type { HighlighterCore, LanguageInput } from "shiki/core";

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

let highlighterPromise: Promise<HighlighterCore> | null = null;
let bundledLanguages: Record<string, LanguageInput> = {};
const cache = new Map<string, string>();

/**
 * The core highlighter with only the two themes it uses: importing `shiki` itself would ship
 * a chunk for each of its ~65 themes. It uses Shiki's JavaScript regex engine rather than the
 * Oniguruma WebAssembly one: that one ships as a large base64 chunk that Windows Defender's
 * heuristic flags as `Trojan:Script/ObfusScript.A!ml`. `forgiving` skips the rare grammar
 * patterns JavaScript regexes can't express instead of failing the whole block.
 */
function getHighlighter(): Promise<HighlighterCore> {
  highlighterPromise ??= Promise.all([
    import("shiki/core"),
    import("shiki/engine/javascript"),
    import("shiki/langs"),
  ]).then(([core, javascript, langs]) => {
    bundledLanguages = langs.bundledLanguages;
    return core.createHighlighterCore({
      themes: [import("shiki/themes/github-light.mjs"), import("shiki/themes/github-dark.mjs")],
      langs: [],
      engine: javascript.createJavaScriptRegexEngine({ forgiving: true }),
    });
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
    await highlighter.loadLanguage(bundledLanguages[name]);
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
