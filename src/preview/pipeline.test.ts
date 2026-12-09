import * as gemoji from "gemoji";
import { describe, expect, it } from "vite-plus/test";
import sample from "../sample.md?raw";
import { renderMarkdown } from "./pipeline.ts";
import { provideEmoji } from "./emoji.ts";

// The app loads the emoji table on demand; these tests run with it loaded.
provideEmoji(gemoji);

/** Render and collapse whitespace between tags so assertions stay readable. */
function html(source: string): string {
  return renderMarkdown(source).replace(/>\s+</g, "><").trim();
}

describe("core and GFM", () => {
  it("tags block elements with their 1-based source line", () => {
    const out = html("# Title\n\nPara\n\n- item");
    expect(out).toContain('<h1 data-line="1" id="title">Title</h1>');
    expect(out).toContain('<p data-line="3">Para</p>');
    expect(out).toContain('<li data-line="5">item</li>');
  });

  it("renders tables with alignment", () => {
    const out = html("| a | b |\n| :- | -: |\n| 1 | 2 |");
    expect(out).toContain("<table");
    expect(out).toMatch(/<th align="left">a<\/th>/);
    expect(out).toMatch(/<td align="right">2<\/td>/);
  });

  it("renders double-tilde strikethrough and task lists", () => {
    const out = html("~~gone~~\n\n- [x] done\n- [ ] todo");
    expect(out).toContain("<del>gone</del>");
    expect(out).toMatch(/<input type="checkbox" checked disabled/);
  });

  it("renders footnotes", () => {
    const out = html("Text[^1]\n\n[^1]: Note");
    expect(out).toContain('href="#user-content-fn-1"');
    expect(out).toContain('id="user-content-fn-1"');
    expect(out).toContain("Note");
  });

  it("hides YAML and TOML frontmatter", () => {
    expect(html("---\ntitle: x\n---\n\nBody")).toBe('<p data-line="5">Body</p>');
    expect(html('+++\ntitle = "x"\n+++\n\nBody')).toBe('<p data-line="5">Body</p>');
  });

  it("produces GitHub-compatible heading ids without a clobber prefix", () => {
    expect(html("## Hello, World!")).toContain('id="hello-world"');
  });
});

describe("sanitizing", () => {
  it("strips scripts, event handlers and style attributes", () => {
    const out = html('<script>alert(1)</script>\n\n<p onclick="x()" style="color:red">hi</p>');
    expect(out).not.toContain("<script");
    expect(out).not.toContain("onclick");
    expect(out).not.toContain("style=");
    expect(out).toContain("hi");
  });

  it("keeps details, kbd and mark", () => {
    const out = html(
      "<details><summary>S</summary>\n\nBody\n\n</details>\n\n<kbd>K</kbd> <mark>m</mark>",
    );
    expect(out).toContain("<details");
    expect(out).toContain("<summary>S</summary>");
    expect(out).toContain("<kbd>K</kbd>");
    expect(out).toContain("<mark>m</mark>");
  });

  it("drops javascript: URLs", () => {
    expect(html("[x](javascript:alert(1))")).not.toContain("javascript:");
  });
});

describe("rich syntax", () => {
  it("renders GitHub alerts", () => {
    const out = html("> [!WARNING]\n> Careful");
    expect(out).toContain('class="markdown-alert markdown-alert-warning"');
    expect(out).toContain('data-alert-source="github"');
    expect(out).toContain('<p class="markdown-alert-title">Warning</p>');
  });

  it("renders Obsidian callouts with titles and fold markers", () => {
    const out = html("> [!info]- Custom *title*\n> Body");
    expect(out).toContain('data-alert-source="obsidian"');
    expect(out).toContain('data-alert-fold="-"');
    expect(out).toContain("Custom <em>title</em>");
    expect(out).toContain("Body");
  });

  it("leaves unknown alert types as blockquotes", () => {
    expect(html("> [!BANANA]\n> x")).toContain("<blockquote");
  });

  it("leaves inline and display math for the preview's lazy KaTeX", () => {
    const out = html("$a^2$\n\n$$\nb\n$$");
    expect(out).toContain('<code class="language-math math-inline">a^2</code>');
    expect(out).toMatch(/<pre[^>]*><code class="language-math math-display">b<\/code><\/pre>/);
    expect(out).not.toContain("katex");
  });

  it("keeps mermaid blocks as language-tagged code for lazy rendering", () => {
    expect(html("```mermaid\ngraph TD\n```")).toContain('class="language-mermaid"');
  });

  it("replaces emoji shortcodes", () => {
    expect(html(":rocket:")).toContain("🚀");
  });
});

describe("extended syntax", () => {
  it("renders highlight, subscript, superscript and single-tilde strike", () => {
    const out = html("==hi== H~2~O x^2^ ~two words~");
    expect(out).toContain('<mark data-syntax="highlight">hi</mark>');
    expect(out).toContain('<sub data-syntax="subscript">2</sub>');
    expect(out).toContain('<sup data-syntax="superscript">2</sup>');
    expect(out).toContain('<del data-syntax="strike-single">two words</del>');
  });

  it("does not transform inside code", () => {
    const out = html("`==x==` and\n\n```\n[[Page]]\n```");
    expect(out).not.toContain("<mark");
    expect(out).not.toContain("wikilink");
  });

  it("renders wiki links with aliases and headings", () => {
    const out = html("[[My Page|Alias]] [[#Some Heading]] [[Other#Part B]]");
    expect(out).toContain('href="My%20Page.md"');
    expect(out).toContain(">Alias</a>");
    expect(out).toContain('href="#some-heading"');
    expect(out).toContain('href="Other.md#part-b"');
    expect(out).toContain('data-syntax="wikilink"');
  });

  it("renders image embeds with a size", () => {
    const out = html("![[pic.png|300x200]]");
    expect(out).toMatch(/<img[^>]*src="pic.png"/);
    expect(out).toContain('width="300"');
    expect(out).toContain('height="200"');
    expect(out).toContain('data-syntax="wikiembed"');
  });

  it("renders definition lists", () => {
    const out = html("Term\n: Definition");
    expect(out).toContain("<dl");
    expect(out).toContain(">Term</dt>");
    expect(out).toMatch(/>Definition\s*<\/dd>/);
  });

  it("renders both container fence styles", () => {
    const spaced = html("::: warning Be careful\nBody\n:::");
    expect(spaced).toContain('data-container="warning"');
    expect(spaced).toContain('<p class="markdown-alert-title">Be careful</p>');

    const details = html(":::details[More]\nHidden\n:::");
    expect(details).toContain("<details");
    expect(details).toContain("<summary>More</summary>");
  });

  it("restores text and leaf directives to their source", () => {
    expect(html("Ratio 3:1 at 10:30, see :name and ::leaf")).toContain(
      "Ratio 3:1 at 10:30, see :name and ::leaf",
    );
  });
});

describe("welcome document", () => {
  it("renders without throwing and matches the snapshot", () => {
    expect(renderMarkdown(sample)).toMatchSnapshot();
  });
});
