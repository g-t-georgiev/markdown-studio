import { describe, expect, it } from "vite-plus/test";
import sample from "../sample.md?raw";
import { renderDocument } from "../preview/pipeline.ts";
import { closest, validateLinks, type LinkIssue } from "./validate.ts";

function check(source: string): LinkIssue[] {
  const doc = renderDocument(source);
  return validateLinks(source, doc, doc.headings);
}

/** Issues as `severity: flagged text → message`. */
function summary(source: string): string[] {
  return check(source).map((i) => `${i.severity}: ${source.slice(i.from, i.to)} → ${i.message}`);
}

/** Apply the fix of the issue whose flagged text is `flagged`. */
function applyFix(source: string, flagged: string): string {
  const issue = check(source).find((i) => source.slice(i.from, i.to) === flagged);
  if (!issue?.fix) throw new Error(`no fix for ${flagged}`);
  let out = source;
  for (const c of [...issue.fix.changes].sort((a, b) => b.from - a.from))
    out = out.slice(0, c.from) + c.insert + out.slice(c.to);
  return out;
}

describe("anchors", () => {
  const doc = "# Getting started\n\n## Install\n\n";

  it("accepts links to headings, duplicate suffixes and HTML ids", () => {
    expect(
      summary(
        `${doc}[a](#install) [b](#getting-started)\n\n## Install\n\n[c](#install-1)\n\n<a id="custom"></a>\n\n[d](#custom)\n`,
      ).filter((s) => !s.startsWith("info")),
    ).toEqual([]);
  });

  it("flags a missing anchor and suggests the closest heading", () => {
    const source = `${doc}See [it](#instal).\n`;
    expect(summary(source)).toEqual([
      'error: [it](#instal) → No heading with the id "#instal" in this document',
    ]);
    expect(applyFix(source, "[it](#instal)")).toBe(`${doc}See [it](#install).\n`);
  });

  it("offers no fix when nothing is close", () => {
    expect(check(`${doc}[x](#zebra-crossing)`)[0].fix).toBeUndefined();
  });

  it("checks definitions, wiki links and raw HTML", () => {
    const source = `${doc}[r]: #instll\n\n[[#Instal]] and <a href="#nope">x</a> [r]\n`;
    expect(summary(source)).toEqual([
      'error: [r]: #instll → No heading with the id "#instll" in this document',
      'error: [[#Instal]] → No heading with the id "#instal" in this document',
      'error: href="#nope" → No heading with the id "#nope" in this document',
    ]);
    expect(applyFix(source, "[[#Instal]]")).toContain("[[#Install]]");
    expect(applyFix(source, "[r]: #instll")).toContain("[r]: #install\n");
  });

  it("accepts wiki links by heading text", () => {
    expect(summary(`${doc}[[#Getting started|start]] [[#install]]`)).toEqual([]);
  });
});

describe("references and footnotes", () => {
  it("flags undefined references and adds a definition", () => {
    const source = "Read [the guide][guide] and [faq][].\n";
    expect(summary(source)).toEqual([
      'error: guide → No definition for the reference "[guide]"',
      'error: faq → No definition for the reference "[faq]"',
    ]);
    const fixed = applyFix(source, "guide");
    expect(fixed).toBe("Read [the guide][guide] and [faq][].\n\n[guide]: <>\n");
    const issue = check(source)[0];
    expect(fixed.slice(issue.fix!.select!, issue.fix!.select! + 2)).toBe(">\n");
  });

  it("matches labels case-insensitively and ignores code and escapes", () => {
    expect(summary("[a][Ref  One] `[b][c]` \\[d][e]\n\n[ref one]: https://example.com\n")).toEqual(
      [],
    );
  });

  it("flags undefined footnotes and unused ones", () => {
    const source = "Claim[^1] and[^missing].\n\n[^1]: Yes.\n[^spare]: Unused.\n";
    expect(summary(source)).toEqual([
      'error: [^missing] → No footnote "[^missing]"',
      'warning: [^spare]: Unused. → The footnote "[^spare]" is never referenced',
    ]);
    expect(applyFix(source, "[^missing]")).toBe(`${source}\n[^missing]: \n`);
  });

  it("flags unused definitions and removes them", () => {
    const source = "Text [a][used].\n\n[used]: https://a.example\n[spare]: https://b.example\n";
    expect(summary(source)).toEqual([
      'warning: [spare]: https://b.example → The definition "[spare]" is never used',
    ]);
    expect(applyFix(source, "[spare]: https://b.example")).toBe(
      "Text [a][used].\n\n[used]: https://a.example\n",
    );
  });

  it("does not mistake alerts, tasks or wiki links for references", () => {
    expect(summary("> [!NOTE]\n> Hi\n\n- [ ] [[Page]] [x]\n")).toEqual([]);
  });
});

describe("other checks", () => {
  it("warns about empty link targets", () => {
    expect(summary("[text]()")).toEqual(["warning: [text]() → Empty link target"]);
  });

  it("notes duplicate headings", () => {
    expect(summary("## Setup\n\n## Setup\n")).toEqual([
      'info: ## Setup → Same text as the heading on line 1: "#setup" links go there; this one is "#setup-1"',
    ]);
  });

  it("keeps positions right after a normalised container fence", () => {
    const source = "## Real\n\n::: tip Title\n[x](#rael)\n:::\n";
    const [issue] = check(source);
    expect(source.slice(issue.from, issue.to)).toBe("[x](#rael)");
  });

  it("finds nothing wrong in the welcome document", () => {
    expect(summary(sample)).toEqual([]);
  });
});

describe("closest", () => {
  it("prefers prefixes, then small edit distances", () => {
    expect(closest("inst", ["install", "instance-x"])).toBe("install");
    expect(closest("instal", ["install", "uninstall"])).toBe("install");
    expect(closest("zzz", ["install"])).toBeNull();
  });
});
