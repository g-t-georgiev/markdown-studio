---
title: Release notes
---

# Release notes

Markdown Studio previews Markdown the way **GitHub**, **Obsidian** and other platforms render it, and tells you where it will not.

> [!NOTE]
> GitHub alerts render with their icons and colours.

> [!tip]+ Obsidian callouts fold
> Click the title to collapse this one.

## Math

The area of a circle is $A = \pi r^2$, and

$$
\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
$$

## Code

```ts
export function greet(name: string): string {
  return `Hello, ${name}!`;
}
```

## Diagrams

```mermaid
flowchart LR
  Write --> Preview --> Check{Renders everywhere?}
  Check -- yes --> Publish
  Check -- no --> Fix --> Preview
```

| Platform | Alerts | Math | Mermaid |
| -------- | :----: | :--: | :-----: |
| GitHub   |   ✓    |  ✓   |    ✓    |
| GitLab   |   ✓    |  ✓   |    ✓    |
| Obsidian |   ✓    |  ✓   |    ✓    |

## Extended syntax

Water is H~2~O, and E = mc^2^. ==Highlights==, [[guide|wiki links]] and footnotes[^1] work too.

Definition list
: A term followed by its definition.

[^1]: Shown at the end of the preview.
