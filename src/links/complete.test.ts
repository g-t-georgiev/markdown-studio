import * as gemoji from "gemoji";
import { markdown } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vite-plus/test";
import { renderDocument } from "../preview/pipeline.ts";
import { completeLine, isQuietZone } from "./complete.ts";
import { collectLinks, type LinkModel } from "./model.ts";
import { provideEmoji } from "../preview/emoji.ts";

// The app loads the emoji table on demand; these tests run with it loaded.
provideEmoji(gemoji);

const DOC = `# Guide

## Install it

See [setup](docs/setup.md#intro), ![logo](img/logo.png) and [home](https://example.com).
Also [[Other Page]], [[Notes|my notes]] and [ref][Ref One].

[Ref One]: ./ref.md
[^note]: A footnote.
`;

function model(source = DOC): LinkModel {
  const doc = renderDocument(source);
  return collectLinks(doc.tree, doc.headings);
}

/** Labels suggested for `before`, and the text they would replace. */
function suggest(before: string, m = model()): { replaces: string; labels: string[] } | null {
  const r = completeLine(before, m);
  return r && { replaces: before.slice(r.start), labels: r.options.map((o) => o.label) };
}

describe("link model", () => {
  it("collects targets, labels and wiki pages", () => {
    const m = model();
    expect(m.targets).toEqual(["docs/setup.md", "img/logo.png", "./ref.md"]);
    expect(m.definitions).toEqual(["Ref One"]);
    expect(m.footnotes).toEqual(["note"]);
    expect(m.wikiPages).toEqual(["Other Page", "Notes"]);
    expect(m.headings.map((h) => h.id)).toEqual(["guide", "install-it"]);
  });

  it("decodes percent-encoded targets", () => {
    expect(model("[a](my%20file.md)").targets).toEqual(["my file.md"]);
  });
});

describe("completion contexts", () => {
  it("suggests heading ids after ](#", () => {
    expect(suggest("see [x](#ins")).toEqual({ replaces: "ins", labels: ["guide", "install-it"] });
    expect(suggest('<a href="#')?.labels).toEqual(["guide", "install-it"]);
  });

  it("suggests used targets and anchors after ](", () => {
    expect(suggest("[x](")).toEqual({
      replaces: "",
      labels: ["docs/setup.md", "img/logo.png", "./ref.md", "#guide", "#install-it"],
    });
    expect(suggest("![y](img/")?.replaces).toBe("img/");
  });

  it("suggests reference labels and footnotes", () => {
    expect(suggest("[text][Re")).toEqual({ replaces: "Re", labels: ["Ref One"] });
    expect(suggest("a claim[^")).toEqual({ replaces: "", labels: ["note"] });
  });

  it("suggests wiki pages and headings", () => {
    expect(suggest("[[")?.labels).toEqual(["Other Page", "Notes", "#Guide", "#Install it"]);
    expect(suggest("[[#Ins")).toEqual({ replaces: "Ins", labels: ["Guide", "Install it"] });
  });

  it("suggests emoji at a word start only", () => {
    const rocket = suggest("ship it :roc");
    expect(rocket?.replaces).toBe(":roc");
    expect(rocket?.labels).toContain(":rocket:");
    expect(suggest("at 10:30")).toBeNull();
    expect(suggest("see http:ex")).toBeNull();
    expect(suggest("one :a")).toBeNull(); // too short to be useful
  });

  it("stays quiet in plain text and after a closed link", () => {
    expect(suggest("just words")).toBeNull();
    expect(suggest("[x](#guide) and")).toBeNull();
  });
});

describe("quiet zones", () => {
  const state = (doc: string) => EditorState.create({ doc, extensions: [markdown()] });
  const at = (doc: string, marker = "|") => {
    const pos = doc.indexOf(marker);
    return isQuietZone(state(doc.replace(marker, "")), pos);
  };

  it("is quiet in code and frontmatter", () => {
    expect(at("```\n[x](|\n```")).toBe(true);
    expect(at("text `[x](|` more")).toBe(true);
    expect(at("---\ntitle: |x\n---\n\nBody")).toBe(true);
    expect(at("<!-- [x](| -->")).toBe(true);
  });

  it("is active in prose, lists and quotes", () => {
    expect(at("text [x](|")).toBe(false);
    expect(at("- item [x](|")).toBe(false);
    expect(at("> quote [x](|")).toBe(false);
    expect(at("---\ntitle: x\n---\n\nBody [x](|")).toBe(false);
  });
});
