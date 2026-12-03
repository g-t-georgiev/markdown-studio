import { describe, expect, it } from "vite-plus/test";
import { filterCss, splitSelectors, staticSelector, type RuleLike } from "./css.ts";
import { documentHtml } from "./html.ts";

const style = (selectorText: string, body = "color: red"): RuleLike => ({
  selectorText,
  cssText: `${selectorText} { ${body}; }`,
});
const media = (conditionText: string, rules: RuleLike[]): RuleLike => ({
  conditionText,
  cssText: `@media ${conditionText} { … }`,
  cssRules: rules,
});

describe("selectors", () => {
  it("splits on top-level commas only", () => {
    expect(splitSelectors(".a, .b :is(h1, h2), [x=','] ")).toEqual([
      ".a",
      ".b :is(h1, h2)",
      "[x=',']",
    ]);
  });

  it("drops pseudo-elements and interaction states", () => {
    expect(staticSelector(".x pre:hover::before")).toBe(".x pre");
    expect(staticSelector("a:focus-visible")).toBe("a");
    expect(staticSelector("li:first-child")).toBe("li:first-child");
  });
});

describe("filtering CSS", () => {
  const present = new Set([".markdown-body", ".markdown-body pre"]);
  const keep = (s: string) => present.has(s);

  it("keeps rules that style the content and :root variables", () => {
    const css = filterCss(
      [
        style(":root", "--fg: #000"),
        style(".markdown-body pre:hover"),
        style("#app .pane"),
        style(".markdown-body, .other"),
      ],
      { keep },
    );
    expect(css).toBe(
      ":root { --fg: #000; }\n.markdown-body pre:hover { color: red; }\n.markdown-body, .other { color: red; }",
    );
  });

  it("keeps @media blocks with what applies inside, and pins the colour scheme", () => {
    const rules = [
      media("(prefers-color-scheme: dark)", [style(".markdown-body", "color: white")]),
      media("(prefers-color-scheme: light)", [style(".markdown-body", "color: black")]),
      media("print", [style(".markdown-body pre"), style("#app")]),
      media("(min-width: 1px)", [style("#app")]),
      { cssText: "@font-face { font-family: X; }" },
    ];
    const css = filterCss(rules, {
      keep,
      media: (c) => (c.includes("color-scheme") ? c.includes("light") : null),
    });
    expect(css).toBe(
      ".markdown-body { color: black; }\n@media print {\n.markdown-body pre { color: red; }\n}",
    );
  });
});

describe("the exported page", () => {
  it("escapes the title and declares the colour scheme", () => {
    const html = documentHtml({
      title: "A <b> & C",
      css: "",
      body: "<p>x</p>",
      colorScheme: "dark",
    });
    expect(html).toContain("<title>A &lt;b&gt; &amp; C</title>");
    expect(html).toContain('<meta name="color-scheme" content="dark">');
    expect(html).toContain('<article class="markdown-body">\n<p>x</p>\n</article>');
  });
});
