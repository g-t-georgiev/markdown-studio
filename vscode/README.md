# Markdown Studio for VS Code

Preview Markdown the way GitHub, Obsidian and other platforms render it: GitHub alerts and Obsidian callouts, KaTeX math, Mermaid diagrams, syntax-highlighted code, footnotes, wiki links, definition lists, `==highlight==`, sub- and superscript, and `:::` containers.

## Use

- Open a Markdown file and click **Open in Markdown Studio** in the editor title bar, or right-click the file in the Explorer.
- To make it the default for Markdown files: right-click a `.md` tab, **Reopen Editor With…**, then **Configure default editor for '\*.md'…**.

The file stays an ordinary VS Code document: undo, save, Git and other extensions work as usual.

While a file is open in Markdown Studio, the places that will not render on your target platforms and broken links show in the **Problems** panel, many with a quick fix. Links, backlinks and relative images work across the folder.

## Export

From the editor title's **…** menu or the Command Palette: **Export HTML…** (a self-contained page), **Copy as HTML**, and **Print or Save as PDF…** (opens the page in your browser with the print dialog).

## Settings

- `markdownStudio.compatibility.targets`: the platforms the document must render on (default: GitHub). Also set from the compatibility badge.
- `markdownStudio.defaultMode`: `preview`, `edit` or `split` for a newly opened file.
- `markdownStudio.problems`: report problems in the Problems panel (default: on).
- `markdownStudio.updates.check`: check for a new release once a day (default: on).

## Updates

New versions install over the old one; there is never a need to uninstall first. Once a day Markdown Studio checks for a new release and offers **Update**, **Release Notes** or **Skip This Version**. **Markdown Studio: Check for Updates** checks right away.

To install any other version, run **Markdown Studio: Install Another Version…** (also in the extension's gear menu in the Extensions view, and behind **Other Versions…** when you are up to date). It lists every release, newest first, with links to its release notes. After going back to an earlier version, Markdown Studio offers only versions newer than the one you went back from.

Installed from the Marketplace or Open VSX, VS Code updates Markdown Studio itself, and the same command opens VS Code's own **Install Specific Version…** list.
