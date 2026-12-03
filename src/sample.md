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

Lists, task lists and blockquotes continue automatically when you press <kbd>Enter</kbd>. Press <kbd>Enter</kbd> on an empty item to end the list.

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

Coming next: the **platform compatibility analyzer**, which shows exactly where each of these renders.

[^1]: Like this one. Click the arrow to jump back.
