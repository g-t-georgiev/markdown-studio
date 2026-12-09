import * as gemoji from "gemoji";
import { describe, expect, it } from "vite-plus/test";
import { renderDocument } from "../preview/pipeline.ts";
import { buildToc, findToc, sectionAt, tocHeadings, upsertToc } from "./toc.ts";
import { provideEmoji } from "../preview/emoji.ts";

// The app loads the emoji table on demand; these tests run with it loaded.
provideEmoji(gemoji);

const headings = (source: string) => renderDocument(source).headings;

/** Apply `upsertToc` (with the document's top-level blocks) and return the new source. */
function upsert(source: string, cursor = source.length): string {
  const doc = renderDocument(source);
  const blocks = doc.tree.children.map((n) => ({
    start: n.position!.start.line,
    end: n.position!.end.line,
  }));
  const change = upsertToc(source, cursor, doc.headings, blocks);
  return change ? source.slice(0, change.from) + change.insert + source.slice(change.to) : source;
}

describe("headings model", () => {
  it("uses the preview's ids, including duplicate suffixes", () => {
    const hs = headings("# Title\n\n## Setup\n\n## Setup\n\nSetext\n------\n");
    expect(hs.map((h) => [h.depth, h.text, h.id, h.line])).toEqual([
      [1, "Title", "title", 1],
      [2, "Setup", "setup", 3],
      [2, "Setup", "setup-1", 5],
      [2, "Setext", "setext", 7],
    ]);
  });

  it("reads the rendered text of inline markup", () => {
    const [h] = headings("## Use `code` and **bold** :rocket:");
    expect(h.text).toBe("Use code and bold 🚀");
    expect(h.id).toBe("use-code-and-bold-");
  });

  it("includes headings nested in alerts and containers", () => {
    const hs = headings("> [!NOTE]\n> ## Inside\n\n::: tip\n### Also\n:::\n");
    expect(hs.map((h) => h.text)).toEqual(["Inside", "Also"]);
  });
});

describe("sectionAt", () => {
  const hs = headings("# A\n\ntext\n\n## B\n\ntext\n\n## C\n");
  it("finds the last heading at or above a line", () => {
    expect(sectionAt(hs, 1)).toBe(0);
    expect(sectionAt(hs, 4)).toBe(0);
    expect(sectionAt(hs, 5)).toBe(1);
    expect(sectionAt(hs, 100)).toBe(2);
  });
  it("is -1 above the first heading", () => {
    expect(sectionAt(headings("intro\n\n# A\n"), 1)).toBe(-1);
  });
});

describe("table of contents", () => {
  it("skips a lone title and nests by depth", () => {
    expect(buildToc(headings("# Doc\n\n## One\n\n### Sub [x]\n\n## Two\n"))).toBe(
      [
        "<!-- toc -->",
        "- [One](#one)",
        "  - [Sub \\[x\\]](#sub-x)",
        "- [Two](#two)",
        "<!-- /toc -->",
      ].join("\n"),
    );
  });

  it("keeps every heading when there are several top-level ones", () => {
    expect(tocHeadings(headings("# A\n\n# B\n")).map((h) => h.text)).toEqual(["A", "B"]);
  });

  it("never skips a nesting level", () => {
    expect(buildToc(headings("## A\n\n#### Deep\n\n## B\n")).split("\n").slice(1, -1)).toEqual([
      "- [A](#a)",
      "  - [Deep](#deep)",
      "- [B](#b)",
    ]);
  });

  it("links to the deduplicated ids", () => {
    expect(buildToc(headings("## Same\n\n## Same\n"))).toContain("[Same](#same-1)");
  });

  it("inserts on a blank line as its own block", () => {
    const source = "# Doc\n\n\n## One\n";
    expect(upsert(source, 6)).toBe(
      "# Doc\n\n<!-- toc -->\n- [One](#one)\n<!-- /toc -->\n\n## One\n",
    );
  });

  it("inserts after a non-blank line", () => {
    expect(upsert("# Doc\n## One", 2)).toBe(
      "# Doc\n\n<!-- toc -->\n- [One](#one)\n<!-- /toc -->\n\n## One",
    );
  });

  it("never splits the block the cursor is in", () => {
    const front = "---\ntitle: x\n---\n# Doc\n\n## One\n";
    expect(upsert(front, 2)).toBe(
      "---\ntitle: x\n---\n\n<!-- toc -->\n- [One](#one)\n<!-- /toc -->\n\n# Doc\n\n## One\n",
    );
    const fence = "## One\n\n```\na\n\nb\n```\n";
    expect(upsert(fence, fence.indexOf("a"))).toBe(
      "## One\n\n```\na\n\nb\n```\n\n<!-- toc -->\n- [One](#one)\n<!-- /toc -->\n",
    );
  });

  it("updates an existing TOC wherever the cursor is", () => {
    const first = upsert("# Doc\n\n## One\n", 5);
    const edited = `${first}\n## Two\n`;
    const updated = upsert(edited, edited.length);
    expect(findToc(updated)).not.toBeNull();
    expect(updated.match(/<!-- toc -->/g)).toHaveLength(1);
    expect(updated).toContain("- [One](#one)\n- [Two](#two)\n<!-- /toc -->");
  });

  it("reports no change when the TOC is current", () => {
    const source = upsert("# Doc\n\n## One\n", 5);
    expect(upsertToc(source, 0, headings(source))).toBeNull();
  });

  it("renders as links to the headings (the markers are invisible)", () => {
    const html = renderDocument(upsert("# Doc\n\n## One\n", 5)).html;
    expect(html).toContain('<a href="#one">One</a>');
    expect(html).not.toContain("toc");
  });
});
