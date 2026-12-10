import type { KatexOptions } from "katex";

/**
 * Lazy KaTeX for preview math. The pipeline leaves `$…$` and `$$…$$` as
 * `<code class="math-inline">` / `<pre><code class="math-display">`; KaTeX (about 250 kB)
 * loads only when a document has math, and results are cached so re-renders while typing
 * stay synchronous and flicker-free.
 */

type Katex = { renderToString(tex: string, options?: KatexOptions): string };

const OPTIONS: KatexOptions = { throwOnError: false, strict: "ignore" };
const MAX_CACHE = 500;

let katex: Katex | null = null;
let loading: Promise<Katex> | null = null;
const cache = new Map<string, string>();

const cacheKey = (tex: string, display: boolean) => `${display ? "D" : "I"}\u0000${tex}`;

function load(): Promise<Katex> {
  loading ??= import("katex").then((m) => (katex = m.default));
  return loading;
}

function render(engine: Katex, tex: string, display: boolean): string {
  const html = engine.renderToString(tex, { ...OPTIONS, displayMode: display });
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
  cache.set(cacheKey(tex, display), html);
  return html;
}

/** KaTeX's HTML for `tex`, if it can be had without waiting (cached, or KaTeX loaded). */
export function mathNow(tex: string, display: boolean): string | undefined {
  const hit = cache.get(cacheKey(tex, display));
  if (hit !== undefined) return hit;
  return katex ? render(katex, tex, display) : undefined;
}

/** KaTeX's HTML for `tex`, loading KaTeX first if needed. Errors render inline, in red. */
export async function renderMath(tex: string, display: boolean): Promise<string> {
  return mathNow(tex, display) ?? render(await load(), tex, display);
}
