/** The parts of a CSSOM rule the export reads (so the filter can be tested without a DOM). */
export interface RuleLike {
  cssText: string;
  selectorText?: string;
  conditionText?: string;
  cssRules?: Iterable<RuleLike>;
}

/** Split a selector list on its top-level commas. */
export function splitSelectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === "," && depth === 0) {
      out.push(list.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(list.slice(start).trim());
  return out.filter(Boolean);
}

const PSEUDO_ELEMENT =
  /::?(?:before|after|marker|placeholder|selection|first-line|first-letter|backdrop|file-selector-button|-webkit-[\w-]+|-moz-[\w-]+)/g;
const STATE =
  /:(?:hover|focus-visible|focus-within|focus|active|visited|any-link|link|target|checked|disabled|enabled|placeholder-shown)(?![\w-])/g;

/**
 * The selector with pseudo-elements and interaction states removed, so it can be tested
 * against a static tree: `.x pre:hover::before` → `.x pre`.
 */
export function staticSelector(selector: string): string {
  return selector.replace(PSEUDO_ELEMENT, "").replace(STATE, "").trim();
}

export interface CssFilter {
  /** Whether a single selector (already made static) applies to the exported content. */
  keep: (selector: string) => boolean;
  /**
   * For an `@media` condition: true to inline its rules, false to drop them, null to keep the
   * block as it is. Used to pin the colour scheme the document was exported in.
   */
  media?: (condition: string) => boolean | null;
}

/** The CSS text of the rules that apply, keeping `@media` and `@supports` around them. */
export function filterCss(rules: Iterable<RuleLike>, filter: CssFilter): string {
  const out: string[] = [];
  for (const rule of rules) {
    if (rule.selectorText !== undefined) {
      const selectors = splitSelectors(rule.selectorText);
      if (selectors.some((s) => s.startsWith(":root") || filter.keep(staticSelector(s))))
        out.push(rule.cssText);
      continue;
    }
    if (!rule.cssRules || rule.conditionText === undefined) continue; // @font-face, @keyframes…
    const at = /^@(media|supports)\b/.exec(rule.cssText)?.[1];
    if (!at) continue;
    const verdict = at === "media" ? (filter.media?.(rule.conditionText) ?? null) : null;
    if (verdict === false) continue;
    const inner = filterCss(rule.cssRules, filter);
    if (!inner) continue;
    out.push(verdict ? inner : `@${at} ${rule.conditionText} {\n${inner}\n}`);
  }
  return out.join("\n");
}
