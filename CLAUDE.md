# Markdown Studio: notes for Claude

Standalone Markdown editor and previewer: VS Code-grade editing, the richest practical Markdown dialect support, and (next) a live Platform Compatibility Analyzer. The full product spec is in the claude.ai project "Markdown preview + editor".

## Stack and commands

- **Vite+** (`vp`): dev server, Rolldown build, Oxlint, Oxfmt, Vitest. **Bun** is the package manager and runtime. TypeScript is strict with `erasableSyntaxOnly`, so no parameter properties and no enums.
- `bun install`, `bun run dev`, `bun run check` (format + lint + type-check; must pass before committing), `bun run build`.
- Imports must come from `vite-plus` (enforced by lint), e.g. `import { defineConfig } from "vite-plus"`. Tests use `vite-plus/test`.

## Branching

- `main`: production/release.
- `dev`: integration. Every `feature/*`, `fix/*` or `polish/*` branch starts from `dev` and merges back with `--no-ff`.
- Commit messages: imperative summary line, then a short bullet body.

## Architecture

- `src/main.ts`: app shell. Modes (preview/edit/split) live in `#app[data-mode]`; also file commands, global shortcuts and drag and drop.
- `src/editor/`: CodeMirror 6 setup, formatting helpers (wrap-on-type, smart URL paste), and Lezer extensions for extended syntax.
- `src/preview/pipeline.ts`: unified pipeline. Order matters:
  remark-parse → frontmatter → gfm (`singleTilde: false`) → math → definition lists → directive → containers → gemoji → alerts → inline extensions → remark-rehype → rehype-raw → source lines (`data-line`) → slug → **sanitize** → KaTeX (after sanitize on purpose).
- Sanitize allowlist: use the `allow(tag, attrs, classes)` helper. It merges class names into the single `className` rule that hast-util-sanitize honours.
- Every custom syntax node carries `data-syntax="…"` (highlight, subscript, superscript, strike-single, wikilink, wikiembed, container) and alerts carry `data-alert-source` (github/obsidian). These exist to feed the compatibility analyzer.
- `src/preview/enhance.ts`: post-render DOM work: alert icons/folding, lazy Shiki highlighting (`highlight.ts`), lazy Mermaid (`mermaid.ts`) with pan/zoom. Async results apply only if the node is still connected, and are cached for flicker-free re-renders.
- `src/sync/scroll.ts`: position is exchanged as fractional 1-based source lines via `data-line` anchors. This powers mode switching and split-view sync.

## Roadmap

1. ~~Core loop~~
2. ~~Rich syntax~~
3. ~~Extended syntax~~
4. **Platform Compatibility Analyzer** (next; full plan in `docs/compat-analyzer-plan.md`): walk the mdast/hast (`data-syntax`, node types, raw HTML tags), evaluate against a per-platform ruleset (CommonMark, GFM, GitHub.com, GitLab, VS Code, Obsidian, Pandoc, VitePress), show a badge next to the mode toggle, click-to-highlight lines, and quick fixes (e.g. `==x==` → `<mark>x</mark>`).
5. UX polish: slash commands, table assistant, link/path IntelliSense, live link validation, outline/TOC, image paste.
6. Desktop shell (Tauri): opening files from wiki/relative links.

## Gotchas

- Single-tilde `~x~` means subscript without spaces and strikethrough with spaces (GitHub renders both as strikethrough). The analyzer should flag this.
- Text/leaf directives (`:name`, `::name`) are restored to source text; only `:::` containers change meaning. `::: kind Title` is normalised to `:::kind[Title]` before parsing (line count preserved).
- Relative links in the preview are intercepted (no navigation) until the desktop shell can open files.
