# Markdown Studio Editor

**See your Markdown the way GitHub, Obsidian and GitLab will show it, and find out where it won't render, before you publish.**

Markdown Studio is a Markdown editor and live preview for VS Code. It renders GitHub alerts, Obsidian callouts, KaTeX math, Mermaid diagrams, highlighted code, footnotes, wiki links and more. As you type, it checks the document against the platforms you publish to and lists anything they won't render in the **Problems** panel, many with a quick fix.

![Markdown Studio in split view: the Markdown source beside its preview with a GitHub alert, an Obsidian callout, math and highlighted code](https://raw.githubusercontent.com/g-t-georgiev/markdown-studio/dev/extension/store/split-dark.png)

## Features

- **Preview, edit or split view.** A full editor with Markdown syntax highlighting and a preview that scrolls in step with it. Switch modes from the toolbar.
- **Rich syntax.** GitHub alerts (`> [!NOTE]`), Obsidian callouts that fold, `$math$` and `$$display math$$` (KaTeX), Mermaid diagrams, syntax-highlighted code in over 200 languages, tables, task lists, footnotes, emoji `:shortcodes:`, definition lists, `==highlight==`, `H~2~O` and `x^2^`, `[[wiki links]]` and `:::` containers.
- **Platform compatibility analyzer.** Choose your targets (GitHub, GitLab, the VS Code preview, Obsidian, Pandoc, VitePress, CommonMark, the GFM spec). Anything that won't render on them goes to the **Problems** panel, many with a quick fix.
- **Links that work across the folder.** Completion for headings, files and wiki pages. Broken links are reported, and backlinks and relative images just work.
- **Export.** Self-contained HTML, Copy as HTML, or Print / Save as PDF.
- **An ordinary VS Code document.** Undo, save, Git and other extensions work as usual. Light, dark and high-contrast themes are followed.

![The preview in a light theme with a Mermaid flowchart, a table and extended syntax](https://raw.githubusercontent.com/g-t-georgiev/markdown-studio/dev/extension/store/preview-light.png)

## Getting started

1. Open a Markdown file.
2. Click **Open in Markdown Studio** in the editor title bar, or right-click the file in the Explorer and choose it.
3. To make it the default for Markdown files: right-click a `.md` tab, choose **Reopen Editor With…**, then **Configure default editor for '\*.md'…**.

## Compatibility checks

The badge in the toolbar shows how many of the eight platforms render the document fully. Click it to see each platform and choose your targets (default: GitHub). Each place that would show up differently on a target is listed in the **Problems** panel with what that platform does instead, for example "the syntax shows literally".

![Compatibility problems for GitHub in the Problems panel: subscript, superscript, highlights, wiki links and definition lists](https://raw.githubusercontent.com/g-t-georgiev/markdown-studio/dev/extension/store/problems-dark.png)

## Export

From the editor title's **…** menu or the Command Palette:

- **Export HTML…** saves a self-contained page, with images embedded and only the styles it uses.
- **Copy as HTML** copies the rendered document, ready to paste into an email or a document.
- **Print or Save as PDF…** opens the page in your browser with the print dialog, always in a light theme.

## Settings

| Setting                                | Default      | What it does                                                                                  |
| -------------------------------------- | ------------ | --------------------------------------------------------------------------------------------- |
| `markdownStudio.compatibility.targets` | `["github"]` | The platforms the document must render on. Also set from the compatibility badge.             |
| `markdownStudio.defaultMode`           | `preview`    | `preview`, `edit` or `split` for a newly opened file. A tab you've used keeps its mode.       |
| `markdownStudio.problems`              | on           | Report compatibility and link problems in the Problems panel.                                 |
| `markdownStudio.updates.check`         | see Updates  | Check GitHub for a new release once a day: on for the GitHub build, off from the Marketplace. |

## Updates

Installed from the Visual Studio Marketplace or Open VSX, VS Code keeps Markdown Studio up to date. To go back to an earlier version, use **Install Specific Version…** in the extension's gear menu.

Installed from a `.vsix` on [GitHub Releases](https://github.com/g-t-georgiev/markdown-studio/releases), Markdown Studio checks for a new release once a day and offers **Update**, **Release Notes** or **Skip This Version**. **Markdown Studio: Check for Updates** checks right away, and **Markdown Studio: Install Another Version…** lists every release. A new version installs over the old one, so you never need to uninstall first.

## Also on the web

Markdown Studio also runs in the browser, with no install: [open the web app](https://g-t-georgiev.github.io/markdown-studio/branch/main/). It opens single files in any modern browser, and whole folders in Chrome and Edge.

## Feedback

Found a bug or missing a feature? [Open an issue](https://github.com/g-t-georgiev/markdown-studio/issues). Markdown Studio is open source under the MIT license.
