---
title: Welcome to Markdown Studio
tags: [markdown, editor]
---

# Welcome to Markdown Studio

A focused place to **read**, _write_ and ~~wrestle~~ work with Markdown.

Use the floating toggle in the top-right corner, or press <kbd>Ctrl</kbd> + <kbd>E</kbd>, to switch between **Preview** and **Edit**. Press <kbd>Ctrl</kbd> + <kbd>\\</kbd> for a side-by-side split. You stay at the same place in the document when you switch.

## Things to try

- [x] Open this file in Preview mode
- [ ] Click this checkbox: it updates the source
- [ ] Double-click any paragraph to jump to it in the editor
- [ ] Select a word in the editor and type `*`, `` ` `` or `~` to wrap it
- [ ] Select text and paste a URL to make a link

## Editing shortcuts

| Action                |                     Shortcut                      |
| :-------------------- | :-----------------------------------------------: |
| Toggle Preview / Edit |          <kbd>Ctrl</kbd> + <kbd>E</kbd>           |
| Split view            |          <kbd>Ctrl</kbd> + <kbd>\\</kbd>          |
| Bold / Italic         |   <kbd>Ctrl</kbd> + <kbd>B</kbd> / <kbd>I</kbd>   |
| Inline code           |          <kbd>Ctrl</kbd> + <kbd>`</kbd>           |
| Insert link           |          <kbd>Ctrl</kbd> + <kbd>K</kbd>           |
| Strikethrough         | <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>X</kbd> |
| Open / Save           |   <kbd>Ctrl</kbd> + <kbd>O</kbd> / <kbd>S</kbd>   |
| Outline and TOC       | <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>O</kbd> |
| Files panel           | <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>E</kbd> |
| Rename heading        |                   <kbd>F2</kbd>                   |
| Print or save as PDF  |          <kbd>Ctrl</kbd> + <kbd>P</kbd>           |

Lists, task lists and blockquotes continue automatically when you press <kbd>Enter</kbd>. Press <kbd>Enter</kbd> on an empty item to end the list.

Type <kbd>/</kbd> at the start of a line for a menu of blocks (tables, alerts, diagrams, a table of contents…); <kbd>Tab</kbd> moves between the placeholders. Inside a table, <kbd>Tab</kbd> moves between cells and <kbd>Enter</kbd> adds a row, and the pipes line up as you go. Paste or drop an image to add it.

Links complete as you type: `](#` suggests this document's headings, `[[` its wiki pages, `[^` its footnotes, and `:` plus two letters an emoji. Broken anchors, references and footnotes are underlined as you type: hover for a fix, or press <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>M</kbd> for the list.

In Chrome and Edge, **Open Folder** (or drop a folder on the window) works on a whole folder of notes: a file tree, links that open other files, completion and link checks across files, backlinks, and renames that update every link. Install the app from the address bar to open `.md` files from your file manager, even offline.

## Code

```ts
function greet(name: string): string {
  return `Hello, ${name}!`;
}
```

> Blockquotes work too, along with nested lists:
>
> 1. First
> 2. Second
>    - Nested bullet

## Alerts

> [!NOTE]
> GitHub-style alerts: `NOTE`, `TIP`, `IMPORTANT`, `WARNING` and `CAUTION`.

> [!TIP]
> Obsidian callouts work too, including custom titles and folding.

> [!warning]- Click to expand (an Obsidian fold callout)
> This one starts collapsed.

## Math

Inline math like $e^{i\pi} + 1 = 0$, and display math:

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

## Diagrams

```mermaid
flowchart LR
  A[Write Markdown] --> B{Preview?}
  B -- yes --> C[Rendered view]
  B -- no --> D[Editor]
  C <--> D
```

Hold <kbd>Ctrl</kbd> and scroll to zoom a diagram, or drag to pan it.

## Diffs, emoji and footnotes

```diff
- old line
+ new line
```

Shortcodes become emoji :rocket: :sparkles:, and footnotes link both ways.[^1]

<details>
<summary>Raw HTML is supported (and sanitized)</summary>

You can use `<details>`, `<kbd>`, <mark>mark</mark>, H<sub>2</sub>O, x<sup>2</sup> and more. Scripts and event handlers are removed.

</details>

---

## Extended syntax

Beyond GitHub: ==highlighted text==, H~2~O and E = mc^2^, plus [[Wiki Links]], [[Another Note|aliased links]] and [[#Math|links to headings]].

Markdown Studio
: A focused Markdown editor and previewer.
: Definition lists come from Pandoc and PHP Markdown Extra.

::: tip Containers
VuePress- and VitePress-style `:::` containers render like alerts.
:::

::: details Click to reveal
`::: details` blocks turn into collapsible sections.
:::

---

## Will it render elsewhere?

The badge next to the mode toggle (<kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>K</kbd>) shows how many of eight platforms (CommonMark, GFM, GitHub, GitLab, VS Code, Obsidian, Pandoc, VitePress) render this document fully. Tick the platforms you publish to and the badge colour follows them.

> [!NOTE]
> This document mixes every dialect on purpose, so it scores 0/8: no single platform renders all of it. Expand **GitHub** and click **Fix all for GitHub** to rewrite what breaks there into portable syntax; <kbd>Ctrl</kbd> + <kbd>Z</kbd> undoes it.

- Expand a platform to see what breaks and why
- **Show** highlights every occurrence in the editor; <kbd>F8</kbd> and <kbd>Shift</kbd> + <kbd>F8</kbd> move between them, <kbd>Esc</kbd> clears
- **Fix** rewrites it portably, for example `==x==` into `<mark>x</mark>` or `[[Page]]` into `[Page](Page.md)`; <kbd>Ctrl</kbd> + <kbd>.</kbd> fixes the syntax under the cursor

[^1]: Like this one. Click the arrow to jump back.
