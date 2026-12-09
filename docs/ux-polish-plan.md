# UX polish: implementation plan

Roadmap item 5 in `CLAUDE.md`: outline/TOC, link IntelliSense, live link validation, slash commands, table assistant and image paste.

## Delivery

One feature per branch and pull request, each branched from the previous one so they never conflict. The order follows the dependencies, not the roadmap list:

| #   | Branch                    | Depends on                    |
| :-- | :------------------------ | :---------------------------- |
| 1   | `feature/outline`         | (this plan)                   |
| 2   | `feature/link-completion` | the headings model from 1     |
| 3   | `feature/link-validation` | headings from 1, links from 2 |
| 4   | `feature/slash-commands`  | the TOC generator from 1      |
| 5   | `feature/table-assistant` | (none)                        |
| 6   | `feature/image-paste`     | (none)                        |

Each PR includes the ones before it until those are merged.

## Shared foundation: the document model

The preview already parses every change (and the compatibility analyzer reuses that parse). Everything here reads the same result instead of parsing again:

- **Headings** are collected from the rendered hast right after `rehype-slug`, so their `id`s are exactly the ones the preview uses (github-slugger, with `-1`, `-2` suffixes for duplicates). `renderDocument()` returns them as `headings: { depth, text, id, line, from, to }[]`.
- **Links, references, definitions and footnotes** come from the mdast (`tree`). Positions go through the analyzer's source map, since container fences are normalised before parsing.
- Work that needs the model runs when the browser is idle after a render, like the analyzer.

Browser limit: an opened file has no folder. The app cannot list sibling files, check that a relative link points at an existing file, or show relative images in the preview. Everything below works within one document; folders came with step 6 (`docs/workspace-plan.md`), which added those checks and relative images in the browser.

## 1. Outline and TOC

- **Panel:** a collapsible list of headings on the left, toggled with Ctrl+Shift+O or a button. Nested by depth, filterable, keyboard navigable (arrows, Enter, Escape). The section containing the cursor (Edit and Split) or the top of the preview (Preview) is highlighted and kept in view.
- **Jump:** clicking a heading scrolls the visible pane(s) to it; in Edit and Split it also moves the cursor there.
- **Insert TOC:** a command that writes a nested list of `[text](#id)` links to every heading (a lone top-level title is skipped), placed after the block the cursor is in. Plain Markdown, so it renders everywhere. Re-running it inside an existing TOC (marked by `<!-- toc -->` … `<!-- /toc -->`) updates it in place.
- **State:** open/closed is remembered in localStorage.

## 2. Link IntelliSense

Completion (CodeMirror autocomplete, contributed as Markdown language data):

| Typed                        | Suggests                                                                |
| :--------------------------- | :---------------------------------------------------------------------- |
| `](#`, `[[#`, `<a href="#`   | heading ids (label shows the heading text and level)                    |
| `](`                         | `#` heading ids and the link/image targets already used in the document |
| `][`, `[` before `]:` labels | reference definition labels                                             |
| `[^`                         | footnote labels                                                         |
| `[[`                         | headings (as `#Heading`) and wiki targets already used                  |
| `:sm` (2+ letters)           | emoji shortcodes with the emoji itself as the icon                      |

Not in code, inline code, HTML comments or frontmatter (the editor grammar has no math nodes, so math is not excluded).

## 3. Live link validation

Diagnostics through `@codemirror/lint` (underline, gutter marker, hover message, actions), pushed after each idle analysis:

| Check                                                 | Severity | Action                           |
| :---------------------------------------------------- | :------- | :------------------------------- |
| `#anchor` (link, wikilink, `href`) matches no heading | error    | change to the closest heading id |
| `[text][label]` / `[label][]` with no definition      | error    | add a definition at the end      |
| `[^label]` with no footnote definition                | error    | add a footnote at the end        |
| Definition never used                                 | warning  | remove the definition            |
| Footnote definition never referenced                  | warning  | (none)                           |
| Empty link target `[text]()`                          | warning  | (none)                           |
| Duplicate heading text (links reach only the first)   | info     | (none)                           |

External URLs are not fetched (CORS and privacy) and relative file links cannot be checked in the browser.

## 4. Slash commands

Typing `/` at the start of a line or after a space (outside code, math and frontmatter) opens a filtered menu. Choosing an item replaces the `/query` with a snippet; Tab moves between its placeholders.

Headings 1–3, bullet, numbered and task lists, quote, code block, table, alert (note, tip, important, warning, caution), details, math block, Mermaid diagram, footnote, horizontal rule, link, image, table of contents, front matter (first line only), today's date.

## 5. Table assistant

Active while the cursor is in a GFM table:

- **Tab / Shift+Tab** move to the next or previous cell and select its content; Tab in the last cell adds a row.
- **Enter** adds a row below and moves to its first cell; **Shift+Enter** inserts `<br>`.
- **Format:** pads and aligns the columns (wide CJK and emoji count as two columns). Runs on Tab/Enter navigation and with Alt+Shift+F.
- **Toolbar:** a small floating bar above the table: insert row/column, delete row/column, align column left/centre/right, format.
- Pure functions (`parseTable`, `formatTable`, row and column operations) in `src/editor/table.ts`, unit tested.

## 6. Image paste and drop

Pasting or dropping an image onto the editor:

- **With the File System Access API** (Chromium): a save dialog opens in the document's folder with a suggested name (`image-YYYYMMDD-HHMMSS.png`); `![](name.png)` is inserted. The preview shows the image for the rest of the session from memory.
- **Without it** (Firefox, Safari), or if the document has never been saved: the image is embedded as a data URI in a reference definition at the end of the document (`![alt][image-1]` … `[image-1]: data:image/png;base64,…`), which keeps the text readable. The analyzer warns that GitHub and GitLab do not render data URIs.
- Dropping a Markdown file still opens it; only image files are inserted.

## Testing

- Unit tests for every pure part: heading collection (duplicate ids), TOC generation and update, completion contexts, each validation rule and its action, table parsing and formatting, image Markdown generation.
- Each PR is checked by hand in the browser before it is pushed.

## 7. Implementation notes (shipped)

- **Order:** shipped as planned, one PR each: outline, link completion, link validation, slash commands, table assistant, image paste.
- **TOC placement:** "Insert TOC" lists every heading except a lone top-level title and goes after the top-level block holding the cursor, so it never lands inside frontmatter, a list or a code fence.
- **Outline layout:** on windows at least 1100 px wide the panel gets its own column (the panes shift right); narrower windows overlay it.
- **Current section in Preview** is read 72 px below the top edge, where a jumped-to heading lands under the floating toolbars.
- **Completion and math:** the editor's Markdown grammar has no math nodes, so completion is not suppressed inside `$…$`.
- **Validation** runs in the analyzer's idle pass. Fix actions apply only if the document has not changed since; the next pass (a moment later) refreshes them. `F8` stays with the compatibility highlights, so the lint keymap is not installed; `Ctrl+Shift+M` opens the problem list.
- **Tables:** rows with more cells than the header widen the table rather than lose the extra cells (GFM would drop them). Enter after the delimiter row creates the first body row.
- **Images:** a new `image-data-uri` analyzer feature (GitHub and GitLab strip `data:` image sources; see the sources in `rules.ts`). The preview's sanitizer now accepts `data:` for `src` only, so embedded images show; `data:` links are still removed. Images saved beside the document are shown in the preview for the session from memory, since the browser cannot read the folder.
