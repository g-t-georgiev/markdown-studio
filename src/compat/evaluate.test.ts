import { describe, expect, it } from "vite-plus/test";
import sample from "../sample.md?raw";
import { parseMarkdown, renderDocument } from "../preview/pipeline.ts";
import { detectFeatures } from "./detect.ts";
import { evaluate, summarize, type Level } from "./evaluate.ts";
import { PLATFORM_IDS, PLATFORMS, RULES, supportFor, type PlatformId } from "./rules.ts";

function levels(source: string): Record<PlatformId, Level> {
  return Object.fromEntries(
    evaluate(detectFeatures(source)).map((r) => [r.platform.id, r.level]),
  ) as Record<PlatformId, Level>;
}

describe("rules", () => {
  it("documents every platform with a date and a source", () => {
    expect(PLATFORMS.map((p) => p.id)).toEqual([...PLATFORM_IDS]);
    for (const p of PLATFORMS) {
      expect(p.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(p.sources.length).toBeGreaterThan(0);
      expect(RULES[p.id]).toBeDefined();
    }
  });

  it("defaults unknown features to raw", () => {
    expect(supportFor("github", "wikilink")).toMatchObject({ level: "no", fallback: "raw" });
  });

  it("decides HTML per tag", () => {
    expect(supportFor("github", "html-tag:kbd", "kbd").level).toBe("yes");
    expect(supportFor("github", "html-tag:iframe", "iframe")).toMatchObject({
      fallback: "stripped",
    });
    expect(supportFor("gfm", "html-tag:script", "script")).toMatchObject({ fallback: "raw" });
    expect(supportFor("pandoc", "html-tag:iframe", "iframe").level).toBe("yes");
  });

  it("decides VitePress containers per kind", () => {
    expect(supportFor("vitepress", "container", "tip").level).toBe("yes");
    expect(supportFor("vitepress", "container", "note").level).toBe("no");
  });
});

describe("evaluate", () => {
  it("rates plain CommonMark as full everywhere", () => {
    expect(new Set(Object.values(levels("# Hi\n\nJust *text*.")))).toEqual(new Set(["full"]));
  });

  it("rates GFM tables", () => {
    expect(levels("| a |\n| - |\n| 1 |")).toEqual({
      commonmark: "broken",
      gfm: "full",
      github: "full",
      gitlab: "full",
      vscode: "full",
      obsidian: "full",
      pandoc: "full",
      vitepress: "full",
    });
  });

  it("rates Obsidian-only syntax", () => {
    const l = levels("See [[Page]] and ==this==.");
    expect(l.obsidian).toBe("full");
    for (const p of [
      "commonmark",
      "gfm",
      "github",
      "gitlab",
      "vscode",
      "pandoc",
      "vitepress",
    ] as const)
      expect(l[p], p).toBe("broken");
  });

  it("treats degraded-but-readable content as partial", () => {
    const l = levels("> [!info] Title\n> Body\n\n```mermaid\ngraph TD\n```");
    expect(l.github).toBe("partial");
    expect(l.obsidian).toBe("full");
    expect(l.vscode).toBe("partial");
  });

  it("orders issues by severity, then by hit count", () => {
    const [github] = evaluate(
      detectFeatures('<iframe src="x"></iframe>\n\n==a== ==b==\n\n> [!info] T\n> x'),
      [PLATFORMS.find((p) => p.id === "github")!],
    );
    expect(github.issues.map((i) => [i.feature, i.hits.length])).toEqual([
      ["html-tag:iframe", 1],
      ["highlight", 2],
      ["callout-obsidian", 1],
    ]);
  });

  it("splits one feature into separate issues when the outcome differs", () => {
    const [vitepress] = evaluate(detectFeatures("::: tip\na\n:::\n\n::: note\nb\n:::"), [
      PLATFORMS.find((p) => p.id === "vitepress")!,
    ]);
    expect(vitepress.issues).toHaveLength(1);
    expect(vitepress.issues[0].hits.map((h) => h.detail)).toEqual(["note"]);
  });
});

describe("summarize", () => {
  const reports = evaluate(detectFeatures("> [!info] T\n> x"));

  it("counts platforms that render fully", () => {
    expect(summarize(reports, []).full).toBe(1);
    expect(summarize(reports, []).total).toBe(8);
  });

  it("colours by the target platforms", () => {
    expect(summarize(reports, ["obsidian"]).status).toBe("ok");
    expect(summarize(reports, ["obsidian", "github"]).status).toBe("warn");
    expect(summarize(evaluate(detectFeatures("==x==")), ["github"]).status).toBe("error");
  });
});

describe("sharing the preview parse", () => {
  it("gives the same hits as a fresh parse (rendering does not mutate the mdast)", () => {
    expect(detectFeatures(sample, renderDocument(sample))).toEqual(detectFeatures(sample));
  });
});

describe("performance", () => {
  it("analyses an already parsed 10k-line document without re-parsing it", () => {
    const block = sample.replace(/^---[\s\S]*?---\n/, "");
    const lines = block.split("\n").length;
    const doc = Array.from({ length: Math.ceil(10_000 / lines) }, () => block).join("\n");
    const parsed = parseMarkdown(doc);
    expect(evaluate(detectFeatures(doc, parsed))).toHaveLength(8); // also warms up the JIT
    // Best of several runs: shared CI runners are noisy, and one slow run says nothing.
    let best = Infinity;
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      evaluate(detectFeatures(doc, parsed));
      best = Math.min(best, performance.now() - start);
    }
    // ~20 ms locally. Parsing (~1 s for 10k lines) is shared with the preview, so a budget
    // well below that still catches the analyzer accidentally parsing again.
    expect(best).toBeLessThan(150);
    // Building the fixture parses 10k lines, which alone can take seconds on a busy runner.
  }, 30_000);
});
