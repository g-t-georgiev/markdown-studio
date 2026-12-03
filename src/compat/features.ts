/** Every syntax feature the analyzer can detect. `html-tag:<name>` is open-ended. */
export const FEATURES = [
  "table",
  "table-align",
  "strikethrough",
  "strike-single",
  "tasklist",
  "autolink-literal",
  "footnote",
  "alert-github",
  "callout-obsidian",
  "math-inline",
  "math-block",
  "mermaid",
  "emoji-shortcode",
  "frontmatter-yaml",
  "frontmatter-toml",
  "html-attr:style",
  "html-attr:class",
  "wikilink",
  "wikiembed",
  "highlight",
  "subscript",
  "superscript",
  "deflist",
  "container",
  "image-data-uri",
  "heading-id-attr",
] as const;

export type StaticFeatureId = (typeof FEATURES)[number];
export type FeatureId = StaticFeatureId | `html-tag:${string}`;

export interface FeatureHit {
  feature: FeatureId;
  /** 1-based lines in the original source. */
  line: number;
  endLine: number;
  /** Offsets into the original source (what the editor holds). */
  from: number;
  to: number;
  /** Alert/container kind, emoji name, HTML tag name… */
  detail?: string;
}

const LABELS: Record<StaticFeatureId, string> = {
  table: "Tables",
  "table-align": "Table column alignment",
  strikethrough: "Strikethrough (~~x~~)",
  "strike-single": "Single-tilde strikethrough (~a b~)",
  tasklist: "Task lists",
  "autolink-literal": "Bare URLs (autolinks)",
  footnote: "Footnotes",
  "alert-github": "GitHub alerts (> [!NOTE])",
  "callout-obsidian": "Obsidian callouts (> [!info] Title)",
  "math-inline": "Inline math ($x$)",
  "math-block": "Display math ($$)",
  mermaid: "Mermaid diagrams",
  "emoji-shortcode": "Emoji shortcodes (:rocket:)",
  "frontmatter-yaml": "YAML frontmatter",
  "frontmatter-toml": "TOML frontmatter",
  "html-attr:style": "HTML style attributes",
  "html-attr:class": "HTML class attributes",
  wikilink: "Wiki links ([[Page]])",
  wikiembed: "Wiki embeds (![[file]])",
  highlight: "Highlights (==x==)",
  subscript: "Subscript (H~2~O)",
  superscript: "Superscript (x^2^)",
  deflist: "Definition lists",
  container: "Custom containers (:::)",
  "image-data-uri": "Embedded images (data: URIs)",
  "heading-id-attr": "Custom heading ids ({#id})",
};

export function featureLabel(id: FeatureId): string {
  if (id.startsWith("html-tag:")) return `HTML <${id.slice("html-tag:".length)}>`;
  return LABELS[id as StaticFeatureId] ?? id;
}
