import { contextOf } from "./indexer.ts";

export interface Mention {
  /** Offsets of the mentioned name in the source. */
  from: number;
  to: number;
  /** The name as written (its case may differ). */
  text: string;
  line: number;
  context: string;
}

/** Code, links, HTML, frontmatter: places where a name is not a mention to link. */
const MASKED = [
  /^(?:---|\+\+\+)\n[\s\S]*?\n(?:---|\+\+\+)(?=\n|$)/g,
  /^( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n {0,3}\2[`~]*[ \t]*(?=\n|$)|$)/gm,
  /`+[^`\n]*`+/g,
  /!?\[\[[^\]\n]*\]\]/g,
  /!?\[[^\]\n]*\]\([^)\n]*\)/g,
  /^ {0,3}\[[^\]\n]+\]:[^\n]*/gm,
  /<[^>\n]+>/g,
  /\bhttps?:\/\/\S+/g,
];

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Replace masked regions with spaces, keeping offsets (and newlines) intact. */
export function maskSource(source: string): string {
  let text = source;
  for (const re of MASKED) {
    text = text.replace(re, (m) => m.replace(/[^\n]/g, " "));
  }
  return text;
}

/**
 * Plain-text mentions of `name` (a note's name) in `source`: whole words, any case, outside
 * code, links, HTML and frontmatter. At most `limit`.
 */
export function findMentions(source: string, name: string, limit = 50): Mention[] {
  if (!name.trim()) return [];
  const text = maskSource(source);
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(name)}(?![\\p{L}\\p{N}_])`, "giu");
  const out: Mention[] = [];
  for (const m of text.matchAll(re)) {
    const from = m.index;
    out.push({
      from,
      to: from + m[0].length,
      text: source.slice(from, from + m[0].length),
      line: source.slice(0, from).split("\n").length,
      context: contextOf(source, from),
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** The wiki link that replaces a mention: `[[target]]`, or `[[target|text]]` if they differ. */
export function mentionLink(text: string, target: string): string {
  const name = target.slice(target.lastIndexOf("/") + 1);
  return text.toLowerCase() === name.toLowerCase() && target === name
    ? `[[${text}]]`
    : `[[${target}|${text}]]`;
}
