# Markdown Studio

A standalone Markdown editor and previewer with VS Code-grade editing, the richest practical Markdown dialect support, and (coming soon) a live **Platform Compatibility Analyzer** that tells you where your document will render correctly (GitHub, VS Code, Obsidian, GitLab, Pandoc, CommonMark).

## Stack

| Layer                     | Choice                                                                                                 |
| :------------------------ | :----------------------------------------------------------------------------------------------------- |
| Toolchain                 | [Vite+](https://viteplus.dev) (`vp`: dev server, Rolldown build, Oxlint, Oxfmt, Vitest)                |
| Runtime / package manager | [Bun](https://bun.sh)                                                                                  |
| Language                  | TypeScript (strict, erasable syntax only)                                                              |
| Editor                    | CodeMirror 6 (`@codemirror/lang-markdown` + nested code-block languages)                               |
| Rendering                 | unified: remark-parse → remark-gfm → remark-frontmatter → remark-rehype → rehype-raw → rehype-sanitize |

## Getting started

Requires [Bun](https://bun.sh) (`powershell -c "irm bun.sh/install.ps1 | iex"` on Windows).

```sh
bun install
bun run dev      # vp dev   → http://localhost:5173
bun run check    # vp check → format + lint + type-check
bun run build    # tsc && vp build
```

Installing the global `vp` CLI is optional (`irm https://vite.plus/ps1 | iex`); the scripts use the project-local copy.

## What works today (core loop)

- **Floating top-right toggle** for Preview ↔ Edit, plus a Split view button
- **Position-preserving mode switches**: the same source line stays at the top, and the block you were editing flashes when you return to Preview
- **Split view** with two-way scroll sync
- **Interactive preview**: click task checkboxes to update the source, double-click a block to jump to it in the editor, copy buttons on code blocks
- **Editor**: Markdown and code-block syntax highlighting, list, task and blockquote continuation on Enter, auto-closing brackets, wrap-on-type for `* _ \` ~ = ( [ <`, smart URL paste (`[selection](url)`), search, folding, multi-cursor
- **Files**: open, save and save as through the File System Access API (Chromium/Edge), drag and drop, and automatic draft recovery
- **Rendering**: CommonMark + GFM (tables, task lists, strikethrough, autolinks), YAML/TOML frontmatter, and sanitized raw HTML
- Light and dark themes that follow the system setting

### Shortcuts

| Action                        | Shortcut                                        |
| :---------------------------- | :---------------------------------------------- |
| Toggle Preview / Edit         | `Ctrl+E`                                        |
| Split view                    | `Ctrl+\`                                        |
| Bold / Italic / Strikethrough | `Ctrl+B` / `Ctrl+I` / `Ctrl+Shift+X`            |
| Inline code / Link            | ``Ctrl+` `` / `Ctrl+K`                          |
| New / Open / Save / Save as   | `Ctrl+N` / `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S` |

## Project layout

```
src/
  main.ts               app shell, modes, file commands, shortcuts
  editor/setup.ts       CodeMirror 6 configuration and theme
  editor/formatting.ts  wrap-on-type, formatting keymap, smart paste
  preview/pipeline.ts   unified pipeline + sanitize schema + source-line mapping
  preview/preview.ts    preview DOM, task toggling, copy buttons
  sync/scroll.ts        line-based scroll mapping and split-view sync
  files/fileService.ts  File System Access API with fallbacks
  ui/modeToggle.ts      floating Preview/Edit/Split control
```

## Roadmap

1. ~~Core loop: editor, preview, floating toggle, scroll sync~~
2. Rich syntax: GitHub alerts, footnotes, KaTeX math, Mermaid, emoji, Shiki highlighting, WikiLinks, `==highlight==`, definition lists, containers, sub/superscript
3. Platform Compatibility Analyzer: an AST walk produces a per-platform report, with click-to-highlight and quick fixes
4. UX polish: slash commands, table assistant, link/path IntelliSense, live link validation, outline/TOC, image paste
5. Desktop shell (Tauri)
