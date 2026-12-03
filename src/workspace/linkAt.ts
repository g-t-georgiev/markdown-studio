/** A link found in the editor text, for Ctrl+click. */
export type LinkAt =
  | { kind: "href"; href: string; from: number; to: number }
  | { kind: "wiki"; target: string; anchor: string | null; from: number; to: number };

const PATTERNS: { re: RegExp; make: (m: RegExpExecArray) => Omit<LinkAt, "from" | "to"> | null }[] =
  [
    // [[Page#Heading|alias]] and ![[embed]]
    {
      re: /!?\[\[([^\]\n]+)\]\]/g,
      make: (m) => {
        const [rawPage] = m[1].split("|", 1);
        const hash = rawPage.indexOf("#");
        return {
          kind: "wiki",
          target: (hash === -1 ? rawPage : rawPage.slice(0, hash)).trim(),
          anchor: hash === -1 ? null : rawPage.slice(hash + 1).trim(),
        };
      },
    },
    // [text](dest "title"), ![alt](<dest with spaces>)
    {
      re: /!?\[(?:[^\]\\\n]|\\.)*\]\(\s*(<[^>\n]*>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g,
      make: (m) => ({ kind: "href", href: m[1] }),
    },
    // [label]: dest
    { re: /^ {0,3}\[[^\]]+\]:\s*(<[^>\n]*>|\S+)/g, make: (m) => ({ kind: "href", href: m[1] }) },
    // <a href="…">, <img src="…">
    {
      re: /\b(?:href|src)\s*=\s*(["'])([^"'\n]*)\1/gi,
      make: (m) => ({ kind: "href", href: m[2] }),
    },
    // <https://autolinks>
    { re: /<([a-z][a-z0-9+.-]*:[^\s<>]+)>/gi, make: (m) => ({ kind: "href", href: m[1] }) },
    // bare URLs (GFM autolink literals)
    {
      re: /\bhttps?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/gi,
      make: (m) => ({ kind: "href", href: m[0] }),
    },
  ];

/** The link covering `offset` in a line of source text, or null. */
export function linkAt(line: string, offset: number): LinkAt | null {
  for (const { re, make } of PATTERNS) {
    re.lastIndex = 0;
    for (const m of line.matchAll(re)) {
      const from = m.index;
      const to = from + m[0].length;
      if (offset < from || offset > to) continue;
      const link = make(m as RegExpExecArray);
      if (link) return { ...link, from, to } as LinkAt;
    }
  }
  return null;
}
