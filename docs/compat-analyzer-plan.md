# Platform Compatibility Analyzer: implementation plan

Branch: `feature/compat-analyzer` (from `dev`). This is roadmap item 4 in `CLAUDE.md`.

## Goal

While the user edits, show which platforms will render the current document correctly. For each platform, list the features that degrade or break, let the user click a feature to highlight its lines in the editor, and offer quick fixes where a portable equivalent exists.

Platforms (v1): **CommonMark**, **GFM spec**, **GitHub.com**, **GitLab (GLFM)**, **VS Code preview** (built-in, no extensions), **Obsidian**, **Pandoc** (default `markdown` reader), **VitePress** (markdown-it + its plugins).

## 1. Architecture

```
source ──► parse-only processor (remark: same plugins as preview, no rehype)
             │
             ▼
        mdast + raw HTML nodes
             │  detectFeatures()        ── src/compat/detect.ts
             ▼
   FeatureHit[] { id, line, endLine, from, to }
             │  evaluate(hits, RULES)   ── src/compat/evaluate.ts
             ▼
   PlatformReport[] { platform, level: full|partial|broken, issues[] }
             │
             ├─► badge + popover UI      ── src/compat/ui.ts
             └─► editor decorations       ── src/compat/highlight.ts (CM6 StateField)
```

- **Do not re-run the full preview pipeline.** Build a second `unified()` processor that stops after the remark plugins (`.parse()` + `.runSync()`). Export the remark plugin list from `pipeline.ts` so both processors share it and can never drift.
- **Debounce:** run on the same 150 ms debounce as the preview, or idle-callback it after a render. Measure on a 10k-line file; if it costs more than ~8 ms, move it to a Web Worker (the parse-only processor has no DOM dependencies).
- **Positions:** mdast nodes carry `position` (line/column/offset). Keep `from`/`to` offsets so the editor can highlight exact ranges. Note: `normalizeContainerFences()` keeps line numbers but shifts columns on `::: kind Title` lines, so use whole-line ranges for containers.

## 2. Feature catalogue (detection)

Each feature has a stable `id` and a detector. Most detectors are a node-type check; the extended-syntax plugins already tag their output with `data.hProperties.dataSyntax`, so read that.

| id                                      | Detect in mdast                                                             | Notes                                                                                                                                                                                      |
| :-------------------------------------- | :-------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core`                                  | always                                                                      | headings, lists, emphasis, links, code; never reported                                                                                                                                     |
| `table`                                 | `table`                                                                     |                                                                                                                                                                                            |
| `table-align`                           | `table.align` has a non-null entry                                          |                                                                                                                                                                                            |
| `strikethrough`                         | `delete`                                                                    | from `~~x~~`                                                                                                                                                                               |
| `strike-single`                         | node with `dataSyntax: "strike-single"`                                     | `~two words~`                                                                                                                                                                              |
| `tasklist`                              | `listItem.checked !== null`                                                 |                                                                                                                                                                                            |
| `autolink-literal`                      | `link` whose source text equals its URL and isn't `<…>`                     | compare `position` slice to the URL                                                                                                                                                        |
| `footnote`                              | `footnoteReference` / `footnoteDefinition`                                  |                                                                                                                                                                                            |
| `alert-github`                          | blockquote → div with `dataAlertSource: "github"`                           | `> [!NOTE]` and friends                                                                                                                                                                    |
| `callout-obsidian`                      | `dataAlertSource: "obsidian"`                                               | custom title, fold marker, or non-GitHub type                                                                                                                                              |
| `math-inline` / `math-block`            | `inlineMath` / `math`                                                       | split `$` vs `$$`; GitLab also has ` ```math `                                                                                                                                             |
| `mermaid`                               | `code.lang === "mermaid"`                                                   |                                                                                                                                                                                            |
| `code-lang`                             | `code.lang` set                                                             | used for the `diff` note only                                                                                                                                                              |
| `emoji-shortcode`                       | detect **before** gemoji runs                                               | gemoji replaces text, so run detection on the source slice with `/:[a-z0-9_+-]+:/` restricted to the gemoji name set (`gemoji` package), or add a tiny plugin before gemoji that tags hits |
| `frontmatter-yaml` / `frontmatter-toml` | `yaml` / `toml`                                                             |                                                                                                                                                                                            |
| `html-block` / `html-inline`            | `html` nodes                                                                | then classify tags (next row)                                                                                                                                                              |
| `html-tag:<name>`                       | parse the `html` value with `rehype-parse` (fragment) and collect tag names | needed because platforms sanitize differently (`<details>`, `<kbd>`, `<picture>`, `<iframe>`, `<style>`, `<script>`)                                                                       |
| `html-attr:style` / `html-attr:class`   | same pass                                                                   | GitHub strips `style`/`class`; Obsidian keeps them                                                                                                                                         |
| `wikilink` / `wikiembed`                | `dataSyntax`                                                                |                                                                                                                                                                                            |
| `highlight`                             | `dataSyntax: "highlight"`                                                   |                                                                                                                                                                                            |
| `subscript` / `superscript`             | `dataSyntax`                                                                |                                                                                                                                                                                            |
| `deflist`                               | `defList`                                                                   |                                                                                                                                                                                            |
| `container`                             | `containerDirective` (before transform) or `dataSyntax: "container"`        | record `dataContainer` kind                                                                                                                                                                |
| `heading-id-attr`                       | `{#id}` after a heading                                                     | supported since step 6 (`remarkHeadingIds`); Pandoc and VitePress render it, the rest show it as text                                                                                      |

**Detection order trap:** the alerts, containers and inline plugins mutate the tree. Either run detection on the tree after those plugins (and rely on `dataSyntax` tags, as above) or snapshot before. Recommended: after, plus a small pre-gemoji tagging plugin for emoji.

## 3. Rules (the matrix)

`src/compat/rules.ts` exports `RULES: Record<PlatformId, Record<FeatureId, Support>>` where

```ts
type Support =
  | { level: "yes" }
  | { level: "partial"; note: string } // renders, but differently or degraded
  | { level: "no"; note: string; fallback: "raw" | "stripped" | "plain" };
```

Missing entries default to `no` with fallback `raw`. Baseline (from the project spec, extended):

| Feature                                             | CommonMark | GFM  |        GitHub         | GitLab |   VS Code    |     Obsidian     |        Pandoc        |               VitePress               |
| :-------------------------------------------------- | :--------: | :--: | :-------------------: | :----: | :----------: | :--------------: | :------------------: | :-----------------------------------: |
| table / strikethrough / tasklist / autolink-literal |     no     | yes  |          yes          |  yes   |     yes      |       yes        |         yes          |                  yes                  |
| strike-single (`~a b~`)                             |     no     | yes  |          yes          |   ?    |     yes      |        no        |    no (subscript)    |                   ?                   |
| footnote                                            |     no     |  no  |          yes          |  yes   |      no      |       yes        |         yes          |              no (plugin)              |
| alert-github                                        |     no     |  no  |          yes          |   ?    |      ?       |       yes        |          no          |                  no                   |
| callout-obsidian                                    |     no     |  no  | partial (plain quote) |   no   |      no      |       yes        |          no          |                  no                   |
| math-inline / math-block                            |     no     |  no  |          yes          |  yes   |     yes      |       yes        |         yes          |              no (opt-in)              |
| mermaid                                             |     no     |  no  |          yes          |  yes   |      no      |       yes        |          no          |              no (plugin)              |
| emoji-shortcode                                     |     no     |  no  |          yes          |  yes   |      no      |        no        |    yes (`+emoji`)    |                  yes                  |
| frontmatter-yaml                                    |     no     |  no  |    partial (table)    |  yes   | yes (hidden) | yes (properties) |    yes (metadata)    |                  yes                  |
| frontmatter-toml                                    |     no     |  no  |        partial        |  yes   |      no      |        no        |          no          |                  no                   |
| html-tag:details                                    |    yes*    | yes* |          yes          |  yes   |     yes      |       yes        |         yes          |                  yes                  |
| html-attr:style                                     |    yes*    | yes* |     no (stripped)     |   no   |     yes      |       yes        |         yes          |                  yes                  |
| wikilink / wikiembed                                |     no     |  no  |          no           |   no   |      no      |       yes        |          no          |                  no                   |
| highlight (`==`)                                    |     no     |  no  |          no           |   no   |      no      |       yes        |     no (`+mark`)     |              no (plugin)              |
| subscript / superscript (`~x~`, `^x^`)              |     no     |  no  |          no           |   no   |      no      |        no        |         yes          |              no (plugin)              |
| deflist                                             |     no     |  no  |          no           |   no   |      no      |        no        |         yes          |              no (plugin)              |
| container (`:::`)                                   |     no     |  no  |          no           |   no   |      no      |        no        | partial (fenced div) | yes (tip/warning/danger/info/details) |

`?` = **unverified: check against current docs before shipping** (GitLab alerts support; VS Code's handling of `> [!NOTE]`; GitLab and VitePress single-tilde behaviour). `yes*` = allowed by the spec, but the renderer may sanitize it.

Rules for the table:

- **Re-verify before merging.** These platforms change often. Put a `verifiedAt` date and source URL in a comment next to each platform block in `rules.ts`.
- Use **`partial`** whenever the content survives but the presentation is lost. Examples: an Obsidian callout on GitHub becomes a blockquote whose first line reads `[!info] Title`; frontmatter on GitHub renders as a table.
- Use **`no` + `stripped`** when content disappears (e.g. sanitized `<script>`, `style=`), and **`no` + `raw`** when the syntax shows up literally (e.g. `==x==`, `[[Page]]`).

## 4. Evaluation

```ts
interface Issue {
  feature: FeatureId;
  support: Support;
  hits: FeatureHit[];
}
interface PlatformReport {
  platform: PlatformId;
  level: "full" | "partial" | "broken";
  issues: Issue[];
}
```

- The platform level is the worst over its issues: any `no` gives **broken**, else any `partial` gives **partial**, else **full**.
- Severity order within a platform: `stripped` > `raw` > `partial`, then by number of hits.
- The overall badge summarises as "Works on 5/8". A user-configurable **target set** (e.g. "I publish to GitHub and Obsidian") drives the badge colour: green if every target is full, yellow if any target is partial, red if any target is broken. Persist the target set in localStorage.

## 5. UI

- **Badge:** a small pill immediately left of the floating mode toggle (`src/ui/modeToggle.ts` sits top-right). It shows a coloured dot plus "5/8", matches the toggle's frosted style, and has the tooltip "Compatibility".
- **Popover** (click the badge or press `Ctrl+Shift+K`):
  - One row per platform with a status dot, name and short summary ("2 issues").
  - Rows expand to show issues: feature name, note, hit count, and a "Show" button.
  - A checkbox per platform marks it as a target.
  - Footer: "Rules last verified: <date>".
- **Click-to-highlight:** switch to Edit (or Split if the user is already in Split), add a CM6 decoration (`Decoration.line` with a subtle background plus a gutter marker) for every hit of that feature, and scroll to the first hit. Pressing `F8` / `Shift+F8` cycles through hits. Clear the decorations on Escape or the next edit outside them.
- **Accessibility:** the popover is a `dialog` with focus trap; status dots use both colour and an icon (✓, ◐, ✕).

## 6. Quick fixes

Each fix is `(hit, state) => ChangeSpec | null`, offered per hit and as "Fix all for <platform>":

| Feature                 | Fix                                                          | Gains                                         |
| :---------------------- | :----------------------------------------------------------- | :-------------------------------------------- |
| highlight               | `==x==` → `<mark>x</mark>`                                   | GitHub, GitLab, VS Code, Pandoc               |
| subscript / superscript | → `<sub>x</sub>` / `<sup>x</sup>`                            | everything except CommonMark-strict renderers |
| strike-single           | `~a b~` → `~~a b~~`                                          | Obsidian, Pandoc                              |
| wikilink                | `[[Page\|Alias]]` → `[Alias](Page.md)`; `[[#H]]` → `[H](#h)` | everything                                    |
| wikiembed (image)       | `![[a.png\|300]]` → `<img src="a.png" width="300">`          | everything                                    |
| callout-obsidian        | `> [!info] Title` → `> [!NOTE]` + `> **Title**`              | GitHub                                        |
| container               | `::: warning T` … `:::` → `> [!WARNING]` blockquote          | GitHub, Obsidian                              |
| deflist                 | → `**Term**` + indented paragraph (or `<dl>` HTML)           | everything                                    |
| emoji-shortcode         | `:rocket:` → 🚀                                              | everything                                    |
| frontmatter-toml        | → YAML                                                       | GitHub, Obsidian, VS Code                     |

Reuse the slug function from `remarkInline.ts` (`slugify`) for anchors. Every fix must leave `bun run check` clean and pass a round-trip test: parse → fix → parse, then the feature is gone and the text content is preserved.

## 7. Testing (Vitest via `vite-plus/test`)

- `detect.test.ts`: one fixture per feature id → exact hits, with lines.
- `evaluate.test.ts`: fixtures combining features → expected level per platform.
- `fixes.test.ts`: before/after strings for every quick fix, plus round-trip checks.
- A golden-file test on `src/sample.md` (the welcome doc uses nearly every feature).
- Perf smoke test: a 10k-line generated doc analyses in under 50 ms in Node (Worker threshold check).

## 8. Suggested commit sequence

1. Share the remark plugin list from `pipeline.ts`; add the parse-only processor.
2. Feature detectors and tests.
3. Rules table (with `verifiedAt` and sources) plus the evaluator and tests.
4. Badge and popover UI.
5. Editor highlight decorations and hit navigation.
6. Quick fixes and tests.
7. README and welcome doc section; update the roadmap in `CLAUDE.md`.

## 9. Implementation notes (shipped)

Where the implementation differs from the plan above:

- **Parse once.** Parsing is ~95% of the cost (≈1.4 s of a 10k-line document; detection plus evaluation is ≈20 ms). Rather than a Worker that would parse a second time, `renderDocument()` returns the preview's mdast and the analyzer reuses it in an idle callback. The perf test asserts the analyzer's own cost stays under 50 ms.
- **Rules can depend on the hit.** Raw HTML is judged per tag (GitHub/GitLab sanitizer allowlist, GFM tagfilter, VS Code CSP) and VitePress containers per kind, so a rule may be a function of the hit's `detail`.
- **Matrix corrections** after checking current docs: VitePress renders GitHub alerts and task lists; VS Code's built-in preview shows task lists, footnotes and emoji shortcodes literally and alerts as plain blockquotes; markdown-it based renderers (VS Code, VitePress) need `~~` for strikethrough; GitLab documents single-tilde strikethrough; Pandoc's `emoji` and `mark` extensions are off by default. Content that survives in degraded form (Mermaid as a code block, callouts as blockquotes) is `partial`.
- **Still unverified:** GitLab rendering of GitHub-style alerts in issues and merge requests. It ships flagged `unverified` and the UI says so.
- **Fixes** run in passes (re-detecting between them), so nested features are fixed too, and reach the editor as one minimal change (one undo step). A per-hit fix is bound to `Ctrl+.`.
