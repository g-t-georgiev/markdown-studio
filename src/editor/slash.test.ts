import { describe, expect, it } from "vite-plus/test";
import { renderDocument } from "../preview/pipeline.ts";
import { itemsFor, slashContext, slashItems, today } from "./slash.ts";

const items = slashItems(() => {});
const names = (before: string, line = 2) => {
  const ctx = slashContext(before);
  return ctx ? itemsFor(items, ctx, line).map((i) => i.name) : null;
};

/** A snippet with each placeholder replaced by its default text, or "x" where it has none. */
const expand = (template: string) =>
  template.replace(/\$\{([^}]*)\}/g, (_, text: string) => text || "x");

describe("slash context", () => {
  it("opens at a line start or after a space, not inside words or paths", () => {
    expect(slashContext("/")).toEqual({ start: 0, lineStart: true });
    expect(slashContext("  /tab")).toEqual({ start: 2, lineStart: true });
    expect(slashContext("> /no")).toEqual({ start: 2, lineStart: true });
    expect(slashContext("text /li")).toEqual({ start: 5, lineStart: false });
    expect(slashContext("and/or")).toBeNull();
    expect(slashContext("see http://x")).toBeNull();
    expect(slashContext("/a b")).toBeNull();
  });

  it("offers blocks only at a line start", () => {
    expect(names("/")).toContain("Table");
    expect(names("text /")).toEqual(["Link", "Image", "Footnote", "Inline math", "Date"]);
  });

  it("offers front matter only at the very start of the document", () => {
    expect(names("/", 1)).toContain("Front matter");
    expect(names("/", 3)).not.toContain("Front matter");
    expect(names("  /", 1)).not.toContain("Front matter");
  });
});

describe("snippets", () => {
  const html = (name: string) => {
    const item = items.find((i) => i.name === name)!;
    return renderDocument(expand(item.insert as string)).html;
  };

  it.each([
    ["Heading 2", "<h2"],
    ["Numbered list", "<ol"],
    ["Task list", 'type="checkbox"'],
    ["Code block", "<pre"],
    ["Table", "<table"],
    ["Details", "<details"],
    ["Math block", "katex-display"],
    ["Mermaid diagram", "language-mermaid"],
    ["Divider", "<hr"],
    ["Warning", "markdown-alert-warning"],
    ["Link", '<a href="url">text</a>'],
    ["Inline math", 'class="katex"'],
  ])("%s renders as %s", (name, expected) => {
    expect(html(name)).toContain(expected);
  });

  it("writes front matter the preview hides", () => {
    expect(html("Front matter")).not.toContain("title");
  });

  it("formats today's date", () => {
    expect(today(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});
