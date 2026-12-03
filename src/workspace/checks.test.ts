import { describe, expect, it } from "vite-plus/test";
import { completeLine } from "../links/complete.ts";
import { EMPTY_MODEL } from "../links/model.ts";
import { checkWorkspaceLinks, type WorkspaceContext } from "./checks.ts";
import { MemoryHost } from "./host.ts";
import { directIndexer, WorkspaceIndex } from "./index.ts";
import { indexDocument } from "./indexer.ts";
import { Workspace } from "./workspace.ts";

const FILES = {
  "README.md": "# Project\n\nSee [the guide](docs/guide.md#install) and [[Ideas]].\n",
  "docs/guide.md":
    "# Guide\n\n## Install\n\n## Use\n\nBack [home](../README.md) and [[Project Notes]].\n",
  "notes/Ideas.md": "# Ideas\n",
  "archive/2024/Ideas.md": "# Old ideas\n",
  "img/logo.png": "PNG",
};

async function setup() {
  const ws = new Workspace();
  await ws.open(new MemoryHost("project", FILES));
  const index = new WorkspaceIndex(ws, directIndexer);
  await index.sync();
  return { ws, index };
}

function context(
  ws: Workspace,
  index: WorkspaceIndex,
  path: string,
  source: string,
): WorkspaceContext {
  return {
    path,
    source,
    files: ws.files,
    folders: ws.folders,
    headingsOf: (p) => index.headingsOf(p),
  };
}

describe("indexer", () => {
  it("records links with the position of their path", () => {
    const source =
      'Intro [a](docs/a%20b.md#x) ![i](<img/my pic.png>)\n\n[ref]: ../up.md\n\n<img src="x.png">\n\n[[Page#Some Heading|alias]]';
    const { links } = indexDocument(source);
    expect(links.map((l) => [l.kind, l.target, l.anchor, l.image])).toEqual([
      ["href", "docs/a%20b.md#x", "x", false],
      ["href", "img/my pic.png", null, true],
      ["href", "../up.md", null, false],
      ["href", "x.png", null, true],
      ["wiki", "Page", "some-heading", false],
    ]);
    const first = links[0];
    expect(source.slice(first.pathFrom, first.pathTo)).toBe("docs/a%20b.md");
    expect(source.slice(links[1].pathFrom, links[1].pathTo)).toBe("img/my pic.png");
    expect(links[2].line).toBe(3);
  });

  it("skips external links and in-document anchors", () => {
    expect(indexDocument("[a](https://x.y/a.md) [b](#top) [c](mailto:a@b.c)").links).toEqual([]);
  });
});

describe("workspace index", () => {
  it("indexes every note and finds backlinks", async () => {
    const { index } = await setup();
    expect(index.complete).toBe(true);
    expect(index.headingsOf("docs/guide.md")?.map((h) => h.id)).toEqual([
      "guide",
      "install",
      "use",
    ]);
    expect(index.backlinks("README.md").map((b) => b.path)).toEqual(["docs/guide.md"]);
    expect(index.backlinks("notes/Ideas.md").map((b) => b.path)).toEqual(["README.md"]);
  });

  it("re-reads only changed files and forgets deleted ones", async () => {
    const { ws } = await setup();
    let reads = 0;
    const counting = new WorkspaceIndex(ws, async (s) => {
      reads++;
      return indexDocument(s);
    });
    await counting.sync();
    const first = reads;
    await counting.sync();
    expect(reads).toBe(first);
    await ws.host!.write("notes/Ideas.md", "# Ideas\n\n## New\n");
    await ws.host!.remove("archive");
    await ws.refresh();
    await counting.sync();
    expect(reads).toBe(first + 1);
    expect(counting.headingsOf("notes/Ideas.md")?.map((h) => h.id)).toEqual(["ideas", "new"]);
    expect(counting.headingsOf("archive/2024/Ideas.md")).toBeUndefined();
  });
});

describe("checks across files", () => {
  it("reports missing files and anchors, with fixes", async () => {
    const { ws, index } = await setup();
    const source =
      "[a](docs/guid.md) [b](docs/guide.md#instal) [c](docs/guide.md#use) ![l](img/logo.png) [d](docs/)";
    const issues = checkWorkspaceLinks(
      indexDocument(source).links,
      context(ws, index, "README.md", source),
    );
    expect(issues.map((i) => i.message)).toEqual([
      'No file "docs/guid.md" in this folder',
      'No heading "#instal" in guide.md',
    ]);
    const apply = (i: number) => {
      const [c] = issues[i].fix!.changes;
      return source.slice(0, c.from) + c.insert + source.slice(c.to);
    };
    expect(apply(0)).toContain("[a](docs/guide.md)");
    expect(apply(1)).toContain("[b](docs/guide.md#install)");
  });

  it("checks wiki links: missing, ambiguous, and their headings", async () => {
    const { ws, index } = await setup();
    const source = "[[Nothing]] [[Ideas]] [[docs/guide#Install]] [[docs/guide#Nope]]";
    const created: string[] = [];
    const ctx = {
      ...context(ws, index, "README.md", source),
      create: (p: string) => created.push(p),
    };
    const issues = checkWorkspaceLinks(indexDocument(source).links, ctx);
    expect(issues.map((i) => [i.severity, i.message])).toEqual([
      ["warning", 'No note named "Nothing" yet'],
      ["warning", '"Ideas" matches 2 files; this link opens notes/Ideas.md'],
      ["error", 'No heading "nope" in guide.md'],
    ]);
    issues[0].fix!.run!();
    expect(created).toEqual(["Nothing.md"]);
    const [change] = issues[1].fix!.changes;
    expect(source.slice(0, change.from) + change.insert + source.slice(change.to)).toContain(
      "[[notes/Ideas]]",
    );
  });

  it("leaves unindexed files and outside links alone", async () => {
    const { ws } = await setup();
    const source = "[a](docs/guide.md#whatever) [b](../outside.md)";
    const issues = checkWorkspaceLinks(indexDocument(source).links, {
      path: "README.md",
      source,
      files: ws.files,
      folders: ws.folders,
      headingsOf: () => undefined,
    });
    expect(issues).toEqual([]);
  });
});

describe("completion across files", () => {
  it("completes paths, other files' headings and wiki names", async () => {
    const { ws, index } = await setup();
    const c = {
      path: "docs/guide.md",
      files: ws.files,
      headingsOf: (p: string) => index.headingsOf(p),
    };
    const labels = (before: string) =>
      completeLine(before, EMPTY_MODEL, c)?.options.map((o) => o.label);
    expect(labels("See [x](")).toEqual(
      expect.arrayContaining(["../README.md", "../notes/Ideas.md", "../img/logo.png"]),
    );
    expect(labels("See [x](")).not.toContain("guide.md");
    expect(labels("[x](../README.md#")).toEqual(["project"]);
    expect(labels("[[")).toEqual(
      expect.arrayContaining(["README", "notes/Ideas", "archive/2024/Ideas"]),
    );
    expect(labels("[[")).not.toContain("logo.png");
    expect(labels("![[")).toContain("logo.png");
    expect(labels("[[README#")).toEqual(["Project"]);
    expect(labels('<img src="')).toContain("../img/logo.png");
    const image = completeLine("![a](", EMPTY_MODEL, c)!.options.find(
      (o) => o.label === "../img/logo.png",
    );
    expect(image?.boost).toBe(1);
  });
});
