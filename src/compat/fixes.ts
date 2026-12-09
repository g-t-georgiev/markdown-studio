import { emojiNames } from "../preview/emoji.ts";
import { CALLOUT_ALIASES } from "../preview/remarkAlerts.ts";
import { KIND_TO_ALERT } from "../preview/remarkContainers.ts";
import { slugify } from "../preview/remarkInline.ts";
import { detectFeatures } from "./detect.ts";
import type { FeatureHit, FeatureId } from "./features.ts";

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

type Fixer = (text: string, hit: FeatureHit, source: string) => string | null;

const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp|avif|bmp)$/i;

/** Link destination, in angle brackets when it would otherwise break the link. */
function destination(url: string): string {
  return /[\s()<>]/.test(url) ? `<${url.replace(/[<>]/g, encodeURIComponent)}>` : url;
}

function escapeLabel(text: string): string {
  return text.replace(/([[\]\\])/g, "\\$1");
}

function escapeAttr(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/** `[[Page#Heading|Alias]]` → `[Alias](Page.md#heading)`, mirroring how the preview renders it. */
function wikiToLink(target: string): string {
  const [rawPage, alias] = target.split("|", 2);
  const [pageRaw, heading] = rawPage.split("#", 2);
  const page = pageRaw.trim();
  const label = alias?.trim() || (page ? rawPage.trim() : heading?.trim() || rawPage);
  const href = page
    ? `${page}${/\.[a-z0-9]+$/i.test(page) ? "" : ".md"}${heading ? `#${slugify(heading)}` : ""}`
    : `#${slugify(heading ?? "")}`;
  return `[${escapeLabel(label)}](${destination(href)})`;
}

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** Prefix each line with a blockquote marker, keeping blank lines inside the quote. */
function quote(lines: string[]): string[] {
  return lines.map((l) => (l.trim() ? `> ${l}` : ">"));
}

/** The whole source lines a hit covers (block fixes rewrite whole lines). */
function hitLines(hit: FeatureHit, source: string): string[] {
  return source.slice(hit.from, hit.to).split("\n");
}

const tomlValue = (raw: string): string | null => {
  const v = raw.trim();
  if (/^"""|^'''/.test(v) || v.startsWith("{")) return null; // multi-line strings, inline tables
  if (v.startsWith("[") && !v.endsWith("]")) return null; // multi-line arrays
  return v;
};

/** Convert simple TOML (key/value pairs and one level of tables) to YAML, or give up. */
function tomlToYaml(body: string[]): string[] | null {
  const out: string[] = [];
  let indent = "";
  for (const line of body) {
    const t = line.trim();
    if (!t || t.startsWith("#")) {
      out.push(t ? `${indent}${t}` : "");
      continue;
    }
    const table = /^\[([A-Za-z0-9_-]+)\]$/.exec(t);
    if (table) {
      out.push(`${table[1]}:`);
      indent = "  ";
      continue;
    }
    const pair = /^([A-Za-z0-9_-]+|"[^"]*")\s*=\s*(.+)$/.exec(t);
    if (!pair) return null; // dotted keys, arrays of tables, …
    const value = tomlValue(pair[2].replace(/\s+#.*$/, ""));
    if (value === null) return null;
    out.push(`${indent}${pair[1]}: ${value}`);
  }
  return out;
}

const FIXERS: Partial<Record<FeatureId, Fixer>> = {
  // `## Title {#id}` → `## <a id="id"></a>Title`: links to #id keep working everywhere.
  "heading-id-attr": (t, hit) => {
    const m = /^( {0,3}#{1,6}[ \t]+)?(.*?)[ \t]*\{#([^\s{}#]+)\}[ \t]*(?:[ \t]#+[ \t]*)?$/.exec(t);
    if (!m || m[3] !== hit.detail) return null;
    return `${m[1] ?? ""}<a id="${escapeAttr(m[3])}"></a>${m[2]}`;
  },
  highlight: (t) => (/^==[\s\S]+==$/.test(t) ? `<mark>${t.slice(2, -2)}</mark>` : null),
  subscript: (t) => (/^~([^~]+)~$/.test(t) ? `<sub>${t.slice(1, -1)}</sub>` : null),
  superscript: (t) => (/^\^([^^]+)\^$/.test(t) ? `<sup>${t.slice(1, -1)}</sup>` : null),
  "strike-single": (t) => (/^~([^~]+)~$/.test(t) ? `~${t}~` : null),
  wikilink: (t) => {
    const m = /^\[\[([^[\]\n]+)\]\]$/.exec(t);
    return m ? wikiToLink(m[1]) : null;
  },
  wikiembed: (t) => {
    const m = /^!\[\[([^[\]\n]+)\]\]$/.exec(t);
    if (!m) return null;
    const [fileRaw, size] = m[1].split("|", 2);
    const file = fileRaw.trim();
    if (!IMAGE_EXT.test(file)) return wikiToLink(m[1]);
    const dims = size && /^\d+(x\d+)?$/.test(size.trim()) ? size.trim().split("x") : null;
    if (!dims) return `![${escapeLabel(file)}](${destination(file)})`;
    const height = dims[1] ? ` height="${dims[1]}"` : "";
    return `<img src="${escapeAttr(encodeURI(file))}" alt="${escapeAttr(file)}" width="${dims[0]}"${height}>`;
  },
  "emoji-shortcode": (_t, hit) => {
    // A hit exists only once the table is loaded (remarkEmojiHits).
    const names = emojiNames();
    return hit.detail && names && Object.hasOwn(names, hit.detail) ? names[hit.detail] : null;
  },
  "callout-obsidian": (t) => {
    const [first, ...rest] = t.split("\n");
    const m = /^((?:[ \t]*>)+)[ \t]?\[!([A-Za-z]+)\][+-]?[ \t]*(.*)$/.exec(first);
    const kind = m && CALLOUT_ALIASES[m[2].toLowerCase()];
    if (!m || !kind) return null;
    const prefix = `${m[1]} `;
    // Non-GitHub types (info, danger…) keep their name as the title, as the preview shows it.
    const type = m[2].toLowerCase();
    const title = m[3].trim() || (type === kind ? "" : titleCase(type));
    const head = [`${prefix}[!${kind.toUpperCase()}]`];
    if (title) head.push(`${prefix}**${title}**`);
    return [...head, ...rest].join("\n");
  },
  container: (_t, hit, source) => {
    const lines = hitLines(hit, source);
    const open = /^([ \t]*):{3,}[ \t]*([A-Za-z][\w-]*)[ \t]*(?:\[(.*)\][ \t]*|(.*))$/.exec(
      lines[0],
    );
    if (!open) return null;
    const [, indent, kindRaw, bracketTitle, spaceTitle] = open;
    const kind = kindRaw.toLowerCase();
    const title = (bracketTitle ?? spaceTitle ?? "").replace(/\\([[\]])/g, "$1").trim();
    const hasClose = lines.length > 1 && /^[ \t]*:{3,}[ \t]*$/.test(lines[lines.length - 1]);
    const body = lines
      .slice(1, hasClose ? -1 : undefined)
      .map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l.trimStart()));
    let out: string[];
    if (kind === "details" || kind === "spoiler") {
      out = [
        "<details>",
        `<summary>${title || "Details"}</summary>`,
        "",
        ...body,
        "",
        "</details>",
      ];
    } else {
      const alert = KIND_TO_ALERT[kind];
      const heading = title || (alert ? "" : titleCase(kind));
      out = quote([...(heading ? [`**${heading}**`] : []), ...body]);
      out.unshift(`> [!${(alert ?? "note").toUpperCase()}]`);
    }
    return out.map((l) => (l ? indent + l : l)).join("\n");
  },
  deflist: (_t, hit, source) => {
    const out: string[] = [];
    let defs: string[] = [];
    let term: string | null = null;
    const flush = () => {
      if (term === null) return;
      if (out.length) out.push("");
      out.push([`**${term}**`, ...defs].join("\\\n"));
      term = null;
      defs = [];
    };
    for (const line of hitLines(hit, source)) {
      const def = /^[ \t]*:[ \t]+(.*)$/.exec(line);
      if (def) {
        if (term === null) return null;
        defs.push(def[1].trim());
      } else if (!line.trim()) {
        continue;
      } else if (/^[ \t]{2,}\S/.test(line) && defs.length) {
        defs[defs.length - 1] += ` ${line.trim()}`; // lazy continuation of a definition
      } else {
        flush();
        term = line.trim();
      }
    }
    flush();
    return out.length ? out.join("\n") : null;
  },
  "frontmatter-toml": (t) => {
    const lines = t.split("\n");
    if (lines[0].trim() !== "+++" || lines[lines.length - 1].trim() !== "+++") return null;
    const yaml = tomlToYaml(lines.slice(1, -1));
    return yaml ? ["---", ...yaml, "---"].join("\n") : null;
  },
};

export const FIXABLE = new Set(Object.keys(FIXERS) as FeatureId[]);

export function canFix(feature: FeatureId): boolean {
  return FIXABLE.has(feature);
}

/** The portable rewrite for one hit, or null when there is none. */
export function fixHit(hit: FeatureHit, source: string): TextChange | null {
  const fixer = FIXERS[hit.feature];
  if (!fixer) return null;
  const insert = fixer(source.slice(hit.from, hit.to), hit, source);
  return insert === null ? null : { from: hit.from, to: hit.to, insert };
}

/** Apply changes that do not overlap (earlier, i.e. outer, hits win). */
export function applyChanges(source: string, changes: TextChange[]): string {
  const sorted = [...changes].sort((a, b) => a.from - b.from || b.to - a.to);
  let out = "";
  let pos = 0;
  for (const c of sorted) {
    if (c.from < pos) continue; // overlaps an applied change; a later pass picks it up
    out += source.slice(pos, c.from) + c.insert;
    pos = c.to;
  }
  return out + source.slice(pos);
}

/**
 * Fix every wanted hit. Nested hits (a highlight inside a container) overlap their parent,
 * so fix in passes, re-detecting in between, until nothing changes.
 */
export function fixSource(
  source: string,
  wanted: (hit: FeatureHit) => boolean,
  firstHits?: FeatureHit[],
  maxPasses = 5,
): string {
  let current = source;
  let hits = firstHits ?? detectFeatures(current);
  for (let pass = 0; pass < maxPasses; pass++) {
    const changes = hits
      .filter(wanted)
      .map((h) => fixHit(h, current))
      .filter((c): c is TextChange => c !== null);
    if (!changes.length) break;
    const next = applyChanges(current, changes);
    if (next === current) break;
    current = next;
    hits = detectFeatures(current);
  }
  return current;
}

/** Shrink a whole-document replacement to the changed middle, so undo and the cursor behave. */
export function minimalChange(before: string, after: string): TextChange | null {
  if (before === after) return null;
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  let endB = before.length;
  let endA = after.length;
  while (
    endB > start &&
    endA > start &&
    before.charCodeAt(endB - 1) === after.charCodeAt(endA - 1)
  ) {
    endB--;
    endA--;
  }
  return { from: start, to: endB, insert: after.slice(start, endA) };
}
