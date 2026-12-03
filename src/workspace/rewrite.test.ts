import { describe, expect, it } from "vite-plus/test";
import {
  applyTextChanges,
  headingContent,
  rewriteForMove,
  rewriteHeadingLinks,
  withHeadingContent,
} from "./rewrite.ts";

const FILES = ["README.md", "docs/guide.md", "notes/Ideas.md", "img/logo.png"];

describe("heading lines", () => {
  it("reads and replaces the text, keeping markers and ids", () => {
    expect(headingContent("## Install **now** ##")).toBe("Install **now**");
    expect(withHeadingContent("## Install ##", "Setup")).toBe("## Setup ##");
    expect(withHeadingContent("### Old {#keep}", "New")).toBe("### New {#keep}");
    expect(headingContent("Title")).toBe("Title");
    expect(withHeadingContent("Title {#t}", "Name")).toBe("Name {#t}");
  });
});

describe("renaming a heading", () => {
  const rename = {
    target: "docs/guide.md",
    oldId: "install",
    newId: "setup",
    oldText: "Install",
    newText: "Setup",
  };

  it("updates links from other documents", () => {
    const source = [
      "See [it](docs/guide.md#install), [other](docs/guide.md#use) and [ext](https://x.y/guide.md#install).",
      "Wiki: [[guide#Install]] and [[guide#Install|alias]] and [[Ideas#Install]].",
      '<a href="docs/guide.md#install">html</a>',
      "",
      "[ref]: docs/guide.md#install",
    ].join("\n");
    const out = applyTextChanges(source, rewriteHeadingLinks(source, "README.md", rename, FILES));
    expect(out).toBe(
      [
        "See [it](docs/guide.md#setup), [other](docs/guide.md#use) and [ext](https://x.y/guide.md#install).",
        "Wiki: [[guide#Setup]] and [[guide#Setup|alias]] and [[Ideas#Install]].",
        '<a href="docs/guide.md#setup">html</a>',
        "",
        "[ref]: docs/guide.md#setup",
      ].join("\n"),
    );
  });

  it("updates anchors inside the document itself", () => {
    const source = "## Setup\n\nJump to [it](#install) or [[#Install]].";
    const changes = rewriteHeadingLinks(source, "docs/guide.md", rename, FILES);
    expect(applyTextChanges(source, changes)).toBe(
      "## Setup\n\nJump to [it](#setup) or [[#Setup]].",
    );
    expect(rewriteHeadingLinks(source, "README.md", rename, FILES)).toEqual([]);
  });
});

describe("moving files", () => {
  const moveGuide = (p: string) => (p === "docs/guide.md" ? "guides/start.md" : null);
  const after = ["README.md", "guides/start.md", "notes/Ideas.md", "img/logo.png"];

  it("updates links to the moved file", () => {
    const source =
      "[g](docs/guide.md#install) [[guide]] [[guide#Use|x]] [r](/docs/guide.md) [i](notes/Ideas.md)";
    const out = applyTextChanges(
      source,
      rewriteForMove(source, "README.md", "README.md", moveGuide, FILES, after),
    );
    expect(out).toBe(
      "[g](guides/start.md#install) [[start]] [[start#Use|x]] [r](/guides/start.md) [i](notes/Ideas.md)",
    );
  });

  it("updates the moved file's own relative links", () => {
    const source = "[home](../README.md) ![logo](../img/logo.png) [self](#top) [[Ideas]]";
    const out = applyTextChanges(
      source,
      rewriteForMove(source, "docs/guide.md", "guides/deep/start.md", moveGuide, FILES, [
        "README.md",
        "guides/deep/start.md",
        "notes/Ideas.md",
        "img/logo.png",
      ]),
    );
    expect(out).toBe("[home](../../README.md) ![logo](../../img/logo.png) [self](#top) [[Ideas]]");
  });

  it("moves whole folders", () => {
    const moveFolder = (p: string) => (p.startsWith("notes/") ? `archive/${p.slice(6)}` : null);
    const source = "[i](notes/Ideas.md) [[notes/Ideas]] [[Ideas]]";
    const out = applyTextChanges(
      source,
      rewriteForMove(source, "README.md", "README.md", moveFolder, FILES, [
        "README.md",
        "docs/guide.md",
        "archive/Ideas.md",
        "img/logo.png",
      ]),
    );
    expect(out).toBe("[i](archive/Ideas.md) [[Ideas]] [[Ideas]]");
  });
});
