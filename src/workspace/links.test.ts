import { describe, expect, it } from "vite-plus/test";
import { NavHistory } from "./history.ts";
import { linkAt } from "./linkAt.ts";

describe("linkAt", () => {
  const line =
    'See [the guide](docs/guide.md#install "Guide"), [[Ideas#Next|ideas]] and <a href="a.md">a</a>.';

  it("finds Markdown, wiki and HTML links under the cursor", () => {
    expect(linkAt(line, line.indexOf("guide]"))).toMatchObject({
      kind: "href",
      href: "docs/guide.md#install",
    });
    expect(linkAt(line, line.indexOf("Ideas"))).toMatchObject({
      kind: "wiki",
      target: "Ideas",
      anchor: "Next",
    });
    expect(linkAt(line, line.indexOf("a.md"))).toMatchObject({ kind: "href", href: "a.md" });
    expect(linkAt(line, 1)).toBeNull();
  });

  it("handles images, angle brackets, definitions and bare URLs", () => {
    expect(linkAt("![x](<my pic.png>)", 3)).toMatchObject({ href: "<my pic.png>" });
    expect(linkAt("[ref]: ../README.md", 2)).toMatchObject({ href: "../README.md" });
    expect(linkAt("Visit https://example.com/a.", 10)).toMatchObject({
      href: "https://example.com/a",
    });
    expect(linkAt("![[diagram.png|200]]", 5)).toMatchObject({
      kind: "wiki",
      target: "diagram.png",
      anchor: null,
    });
  });
});

describe("history", () => {
  it("goes back and forward like a browser", () => {
    const h = new NavHistory();
    h.push({ path: "a.md", line: 1 });
    h.push({ path: "b.md", line: 10 });
    expect(h.goBack({ path: "c.md", line: 5 })).toEqual({ path: "b.md", line: 10 });
    expect(h.goBack({ path: "b.md", line: 10 })).toEqual({ path: "a.md", line: 1 });
    expect(h.canGoBack).toBe(false);
    expect(h.goForward({ path: "a.md", line: 1 })).toEqual({ path: "b.md", line: 10 });
    h.push({ path: "b.md", line: 12 });
    expect(h.canGoForward).toBe(false);
    h.rename("a.md", "z.md");
    expect(h.goBack(null)).toEqual({ path: "b.md", line: 12 });
    expect(h.goBack(null)).toEqual({ path: "z.md", line: 1 });
  });
});
