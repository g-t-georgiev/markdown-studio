import { describe, expect, it } from "vite-plus/test";
import { detectFeatures } from "../compat/detect.ts";
import { fixSource } from "../compat/fixes.ts";
import { supportFor } from "../compat/rules.ts";
import { indexDocument } from "../workspace/indexer.ts";
import { renderDocument } from "./pipeline.ts";

describe("custom heading ids", () => {
  it("sets the id and removes the attribute from the text", () => {
    const doc = renderDocument("## Install it {#setup}\n\n## Install it\n\nSee [setup](#setup).");
    expect(doc.html).toContain('<h2 id="setup"');
    expect(doc.html).toContain(">Install it</h2>");
    expect(doc.headings.map((h) => [h.id, h.text])).toEqual([
      ["setup", "Install it"],
      ["install-it", "Install it"],
    ]);
    expect(indexDocument("# A {#top}").headings[0].id).toBe("top");
  });

  it("works for setext headings and closing hashes", () => {
    expect(renderDocument("Title {#t}\n=====").headings[0]).toMatchObject({
      id: "t",
      text: "Title",
    });
    expect(renderDocument("## Title {#t} ##").headings[0]).toMatchObject({
      id: "t",
      text: "Title",
    });
  });

  it("leaves escaped braces and other text alone", () => {
    expect(renderDocument("## A \\{#x}").headings[0].text).toBe("A {#x}");
    expect(renderDocument("## A {#x} b").headings[0].text).toBe("A {#x} b");
    expect(renderDocument("Text {#x}").html).toContain("{#x}");
  });

  it("is reported and fixed for platforms without it", () => {
    const source = "# Guide\n\n## Install it {#setup}\n";
    const hits = detectFeatures(source).filter((h) => h.feature === "heading-id-attr");
    expect(hits).toMatchObject([{ line: 3, detail: "setup" }]);
    expect(supportFor("pandoc", "heading-id-attr").level).toBe("yes");
    expect(supportFor("vitepress", "heading-id-attr").level).toBe("yes");
    expect(supportFor("github", "heading-id-attr").level).toBe("no");
    expect(supportFor("obsidian", "heading-id-attr").level).toBe("no");
    const fixed = fixSource(source, (h) => h.feature === "heading-id-attr");
    expect(fixed).toBe('# Guide\n\n## <a id="setup"></a>Install it\n');
    expect(renderDocument(fixed).html).toContain('<a id="setup"></a>');
  });
});
