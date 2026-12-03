import type { FeatureId, StaticFeatureId } from "./features.ts";

export type Support =
  | { level: "yes" }
  /** Renders, but differently or degraded. */
  | { level: "partial"; note: string; unverified?: true }
  /** Does not render: syntax shown literally (`raw`), content removed (`stripped`), or plain text (`plain`). */
  | { level: "no"; note: string; fallback: "raw" | "stripped" | "plain"; unverified?: true };

export const PLATFORM_IDS = [
  "commonmark",
  "gfm",
  "github",
  "gitlab",
  "vscode",
  "obsidian",
  "pandoc",
  "vitepress",
] as const;
export type PlatformId = (typeof PLATFORM_IDS)[number];

export interface Platform {
  id: PlatformId;
  name: string;
  /** When this platform's rules were last checked against its docs. */
  verifiedAt: string;
  sources: string[];
}

export const PLATFORMS: Platform[] = [
  {
    id: "commonmark",
    name: "CommonMark",
    verifiedAt: "2026-12-03",
    sources: ["https://spec.commonmark.org/0.31.2/"],
  },
  {
    id: "gfm",
    name: "GFM spec",
    verifiedAt: "2026-12-03",
    sources: ["https://github.github.com/gfm/"],
  },
  {
    id: "github",
    name: "GitHub.com",
    verifiedAt: "2026-12-03",
    sources: [
      "https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax",
      "https://github.blog/changelog/2023-12-14-new-markdown-extension-alerts-provide-distinctive-styling-for-significant-content/",
      // Data URIs: the GitLab issue documents that GitHub strips them too.
      "https://gitlab.com/gitlab-org/gitlab/-/issues/299136",
    ],
  },
  {
    id: "gitlab",
    name: "GitLab",
    verifiedAt: "2026-12-03",
    sources: [
      "https://docs.gitlab.com/user/markdown/",
      "https://gitlab.com/gitlab-org/gitlab/-/issues/299136",
    ],
  },
  {
    id: "vscode",
    name: "VS Code preview",
    verifiedAt: "2026-12-03",
    sources: ["https://code.visualstudio.com/docs/languages/markdown"],
  },
  {
    id: "obsidian",
    name: "Obsidian",
    verifiedAt: "2026-12-03",
    sources: ["https://help.obsidian.md/syntax", "https://help.obsidian.md/callouts"],
  },
  {
    id: "pandoc",
    name: "Pandoc",
    verifiedAt: "2026-12-03",
    sources: ["https://pandoc.org/MANUAL.html#pandocs-markdown"],
  },
  {
    id: "vitepress",
    name: "VitePress",
    verifiedAt: "2026-12-03",
    sources: ["https://vitepress.dev/guide/markdown"],
  },
];

/** A rule may depend on the hit's detail (container kind, HTML tag name…). */
export type Rule = Support | ((detail: string | undefined) => Support);

const YES: Support = { level: "yes" };
const raw = (note: string): Support => ({ level: "no", fallback: "raw", note });
const stripped = (note: string): Support => ({ level: "no", fallback: "stripped", note });
const partial = (note: string): Support => ({ level: "partial", note });
const unverified = (s: Support): Support => (s.level === "yes" ? s : { ...s, unverified: true });

// ── Raw HTML ─────────────────────────────────────────────────

/** GitHub's HTML sanitizer allowlist (html-pipeline); GitLab's is close to it. */
const GITHUB_TAGS = new Set(
  (
    "h1 h2 h3 h4 h5 h6 h7 h8 br b i strong em a pre code img tt div ins del sup sub p picture source " +
    "ol ul table thead tbody tfoot blockquote dl dt dd kbd q samp var hr ruby rt rp li tr td th s " +
    "strike summary details caption figure figcaption abbr bdo cite dfn mark small span time wbr"
  ).split(" "),
);

/** GFM's "disallowed raw HTML" extension escapes these, so they show up as text. */
const GFM_DISALLOWED = new Set(
  "title textarea style xmp iframe noembed noframes script plaintext".split(" "),
);

const htmlTag: Record<PlatformId, Rule> = {
  commonmark: YES,
  gfm: (tag) => (tag && GFM_DISALLOWED.has(tag) ? raw("Escaped by the GFM tagfilter") : YES),
  github: (tag) => (tag && GITHUB_TAGS.has(tag) ? YES : stripped("Removed by GitHub's sanitizer")),
  gitlab: (tag) => (tag && GITHUB_TAGS.has(tag) ? YES : stripped("Removed by GitLab's sanitizer")),
  vscode: (tag) =>
    tag === "script" || tag === "iframe"
      ? stripped("Blocked by the preview's content security policy")
      : YES,
  obsidian: (tag) => (tag === "script" ? stripped("Scripts never run in notes") : YES),
  pandoc: YES,
  vitepress: (tag) =>
    tag === "script" || tag === "style"
      ? partial("Treated as a Vue single-file-component block, not page content")
      : YES,
};

// ── The matrix ───────────────────────────────────────────────

const GFM_ONLY_IN_COMMONMARK = raw("Not part of CommonMark; the syntax shows literally");
const VITEPRESS_CONTAINERS = new Set(["info", "tip", "warning", "danger", "details"]);
const plainQuote = (where: string) =>
  partial(`Shown as a plain blockquote with the [!TYPE] marker (${where})`);

type Matrix = Record<PlatformId, Partial<Record<StaticFeatureId, Rule>>>;

/** Heading attributes are not part of CommonMark, GFM or markdown-it's defaults. */
const HEADING_ID_TEXT = raw("Shown as text after the heading; links to #id do not reach it");

const tableRules = (vscodeTasks: Rule): Partial<Record<StaticFeatureId, Rule>> => ({
  table: YES,
  "table-align": YES,
  strikethrough: YES,
  tasklist: vscodeTasks,
  "autolink-literal": YES,
});

export const RULES: Matrix = {
  commonmark: {
    "image-data-uri": YES,
    "heading-id-attr": HEADING_ID_TEXT,
    table: GFM_ONLY_IN_COMMONMARK,
    "table-align": GFM_ONLY_IN_COMMONMARK,
    strikethrough: GFM_ONLY_IN_COMMONMARK,
    "strike-single": GFM_ONLY_IN_COMMONMARK,
    tasklist: raw("Shown as a list item starting with [ ] or [x]"),
    "autolink-literal": partial("Shown as plain text, not a link"),
    "alert-github": plainQuote("no alert support"),
    "callout-obsidian": plainQuote("no callout support"),
    mermaid: partial("Shown as a code block"),
    "frontmatter-yaml": raw("Shown as a horizontal rule followed by text"),
    "frontmatter-toml": raw("Shown as text"),
    "html-attr:style": YES,
    "html-attr:class": YES,
  },
  gfm: {
    "image-data-uri": YES,
    "heading-id-attr": HEADING_ID_TEXT,
    ...tableRules(YES),
    "strike-single": YES,
    "alert-github": plainQuote("alerts are a GitHub.com extension"),
    "callout-obsidian": plainQuote("no callout support"),
    mermaid: partial("Shown as a code block"),
    "frontmatter-yaml": raw("Shown as a horizontal rule followed by text"),
    "frontmatter-toml": raw("Shown as text"),
    "html-attr:style": YES,
    "html-attr:class": YES,
  },
  github: {
    "heading-id-attr": HEADING_ID_TEXT,
    "image-data-uri": stripped(
      "GitHub's sanitizer removes data: image sources; the image is blank",
    ),
    ...tableRules(YES),
    "strike-single": YES,
    footnote: YES,
    "alert-github": YES,
    "callout-obsidian": partial(
      "GitHub only knows NOTE, TIP, IMPORTANT, WARNING and CAUTION without a title or fold marker; anything else is a plain blockquote",
    ),
    "math-inline": YES,
    "math-block": YES,
    mermaid: YES,
    "emoji-shortcode": YES,
    "frontmatter-yaml": partial("Rendered as a table at the top of the file view"),
    "frontmatter-toml": raw("Shown as text"),
    "html-attr:style": stripped("GitHub removes style attributes"),
    "html-attr:class": stripped("GitHub removes class attributes"),
  },
  gitlab: {
    "heading-id-attr": HEADING_ID_TEXT,
    "image-data-uri": stripped(
      "GitLab's sanitizer removes data: image sources; the image is blank",
    ),
    ...tableRules(YES),
    "strike-single": YES,
    footnote: YES,
    "alert-github": unverified(plainQuote("GitLab support for GitHub alerts is unconfirmed")),
    "callout-obsidian": plainQuote("no callout support"),
    "math-inline": YES,
    "math-block": YES,
    mermaid: YES,
    "emoji-shortcode": YES,
    "frontmatter-yaml": YES,
    "frontmatter-toml": YES,
    "html-attr:style": stripped("GitLab removes style attributes"),
    "html-attr:class": stripped("GitLab removes class attributes"),
  },
  vscode: {
    "image-data-uri": YES,
    "heading-id-attr": HEADING_ID_TEXT,
    ...tableRules(raw("The built-in preview shows [ ] literally (needs an extension)")),
    "strike-single": raw("markdown-it only supports ~~double tildes~~"),
    footnote: raw("Needs the Markdown Footnotes extension"),
    "alert-github": plainQuote("the built-in preview has no alert support"),
    "callout-obsidian": plainQuote("no callout support"),
    "math-inline": YES,
    "math-block": YES,
    mermaid: partial("Shown as a code block (needs the Markdown Preview Mermaid extension)"),
    "emoji-shortcode": raw("Needs the Markdown Emoji extension"),
    "frontmatter-yaml": YES,
    "frontmatter-toml": raw("Shown as text"),
    "html-attr:style": YES,
    "html-attr:class": YES,
  },
  obsidian: {
    "image-data-uri": YES,
    "heading-id-attr": raw(
      "Shown as text; Obsidian links to headings by their text (or a ^block id)",
    ),
    ...tableRules(YES),
    "strike-single": raw("Obsidian only supports ~~double tildes~~"),
    footnote: YES,
    "alert-github": YES,
    "callout-obsidian": YES,
    "math-inline": YES,
    "math-block": YES,
    mermaid: YES,
    "emoji-shortcode": raw("No shortcode support; type the emoji itself"),
    "frontmatter-yaml": YES,
    "frontmatter-toml": raw("Only YAML properties are supported"),
    "html-attr:style": YES,
    "html-attr:class": YES,
    wikilink: YES,
    wikiembed: YES,
    highlight: YES,
  },
  pandoc: {
    "image-data-uri": YES,
    "heading-id-attr": YES,
    ...tableRules(YES),
    "strike-single": raw("Pandoc reads ~x~ as subscript, which cannot contain spaces"),
    footnote: YES,
    "alert-github": plainQuote("no alert support in the markdown reader"),
    "callout-obsidian": plainQuote("no callout support"),
    "math-inline": YES,
    "math-block": YES,
    mermaid: partial("Shown as a code block (needs a filter)"),
    "emoji-shortcode": raw("The emoji extension is off by default (+emoji)"),
    "frontmatter-yaml": YES,
    "frontmatter-toml": raw("Only YAML metadata blocks are supported"),
    "html-attr:style": YES,
    "html-attr:class": YES,
    highlight: raw("The mark extension is off by default (+mark)"),
    subscript: YES,
    superscript: YES,
    deflist: YES,
    container: partial("Becomes a fenced div with a class, unstyled"),
  },
  vitepress: {
    "image-data-uri": YES,
    "heading-id-attr": YES,
    ...tableRules(YES),
    "strike-single": raw("markdown-it only supports ~~double tildes~~"),
    footnote: raw("Needs markdown-it-footnote"),
    "alert-github": YES,
    "callout-obsidian": (type) =>
      type && ["note", "tip", "important", "warning", "caution"].includes(type)
        ? partial("Custom titles work; fold markers are lost")
        : plainQuote("only the five GitHub alert types are supported"),
    "math-inline": raw("Math is opt-in (markdown.math)"),
    "math-block": raw("Math is opt-in (markdown.math)"),
    mermaid: partial("Shown as a code block (needs a plugin)"),
    "emoji-shortcode": YES,
    "frontmatter-yaml": YES,
    "frontmatter-toml": raw("Only YAML frontmatter is supported"),
    "html-attr:style": YES,
    "html-attr:class": YES,
    highlight: raw("Needs markdown-it-mark"),
    subscript: raw("Needs markdown-it-sub"),
    superscript: raw("Needs markdown-it-sup"),
    deflist: raw("Needs markdown-it-deflist"),
    container: (kind) =>
      kind && VITEPRESS_CONTAINERS.has(kind)
        ? YES
        : raw("VitePress only knows info, tip, warning, danger and details containers"),
  },
};

const DEFAULT: Support = raw("Not supported; the syntax shows literally");

/** Look up how `platform` handles a feature (and, for some features, the specific hit). */
export function supportFor(platform: PlatformId, feature: FeatureId, detail?: string): Support {
  const rule: Rule | undefined = feature.startsWith("html-tag:")
    ? htmlTag[platform]
    : RULES[platform][feature as StaticFeatureId];
  if (rule === undefined) return DEFAULT;
  return typeof rule === "function" ? rule(detail) : rule;
}

/** The oldest verification date across platforms (shown in the UI footer). */
export function rulesVerifiedAt(): string {
  return PLATFORMS.map((p) => p.verifiedAt).sort()[0];
}
