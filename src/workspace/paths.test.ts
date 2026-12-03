import { describe, expect, it } from "vite-plus/test";
import { MemoryHost } from "./host.ts";
import {
  basename,
  comparePaths,
  dirname,
  hrefFor,
  normalize,
  relativePath,
  resolveHref,
  resolveWiki,
  stem,
  wikiTarget,
} from "./paths.ts";
import { Workspace } from "./workspace.ts";

describe("paths", () => {
  it("splits and normalises", () => {
    expect(dirname("a/b/c.md")).toBe("a/b");
    expect(dirname("c.md")).toBe("");
    expect(basename("a/b/c.md")).toBe("c.md");
    expect(stem("a/My Note.md")).toBe("My Note");
    expect(stem("a/.env")).toBe(".env");
    expect(normalize("a/./b//../c.md")).toBe("a/c.md");
    expect(normalize("a\\b.md")).toBe("a/b.md");
    expect(normalize("../x.md")).toBeNull();
  });

  it("resolves link destinations from a document", () => {
    expect(resolveHref("docs/guide.md", "setup.md#install")).toEqual({
      path: "docs/setup.md",
      anchor: "install",
    });
    expect(resolveHref("docs/guide.md", "../README.md")).toEqual({
      path: "README.md",
      anchor: null,
    });
    expect(resolveHref("docs/guide.md", "/img/a%20b.png")).toEqual({
      path: "img/a b.png",
      anchor: null,
    });
    expect(resolveHref("docs/guide.md", "<my file.md>")).toEqual({
      path: "docs/my file.md",
      anchor: null,
    });
    expect(resolveHref("docs/guide.md", "#intro")).toEqual({
      path: "docs/guide.md",
      anchor: "intro",
    });
    expect(resolveHref("guide.md", "a.md?raw=1")).toEqual({ path: "a.md", anchor: null });
  });

  it("leaves external and escaping links alone", () => {
    expect(resolveHref("a.md", "https://example.com/x.md")).toBeNull();
    expect(resolveHref("a.md", "mailto:me@example.com")).toBeNull();
    expect(resolveHref("a.md", "//cdn.example.com/x.png")).toBeNull();
    expect(resolveHref("a.md", "../outside.md")).toBeNull();
  });

  it("writes relative paths between documents", () => {
    expect(relativePath("docs/guide.md", "docs/setup.md")).toBe("setup.md");
    expect(relativePath("docs/guide.md", "README.md")).toBe("../README.md");
    expect(relativePath("README.md", "docs/img/a.png")).toBe("docs/img/a.png");
    expect(relativePath("a/b/c.md", "a/d/e.md")).toBe("../d/e.md");
    expect(hrefFor("my notes/a (1).md")).toBe("my%20notes/a%20%281%29.md");
  });

  it("sorts folders before files, level by level", () => {
    const paths = ["b.md", "a/z.md", "A.md", "a/b/c.md", "c/x.md"];
    expect(paths.sort(comparePaths)).toEqual(["a/b/c.md", "a/z.md", "c/x.md", "A.md", "b.md"]);
  });
});

describe("wiki links", () => {
  const files = [
    "Home.md",
    "notes/Ideas.md",
    "notes/Home.md",
    "archive/2024/Ideas.md",
    "img/diagram.png",
    "Other.markdown",
  ];

  it("resolves names anywhere, preferring an exact path", () => {
    expect(resolveWiki("Home", files).path).toBe("Home.md");
    expect(resolveWiki("notes/Home", files).path).toBe("notes/Home.md");
    expect(resolveWiki("home", files).path).toBe("Home.md");
    expect(resolveWiki("diagram.png", files).path).toBe("img/diagram.png");
    expect(resolveWiki("Other", files).path).toBe("Other.markdown");
    expect(resolveWiki("Missing", files)).toEqual({ path: null, candidates: [] });
  });

  it("prefers the document's folder, then the shortest path", () => {
    expect(resolveWiki("Home", files, "notes/Ideas.md").path).toBe("Home.md");
    expect(resolveWiki("Ideas", files, "archive/2024/Plan.md").path).toBe("archive/2024/Ideas.md");
    const ideas = resolveWiki("Ideas", files, "Home.md");
    expect(ideas.path).toBe("notes/Ideas.md");
    expect(ideas.candidates).toHaveLength(2);
  });

  it("names files by the shortest unique target", () => {
    expect(wikiTarget("notes/Ideas.md", files)).toBe("notes/Ideas");
    expect(wikiTarget("Other.markdown", files)).toBe("Other");
    expect(wikiTarget("img/diagram.png", files)).toBe("diagram.png");
  });
});

describe("workspace", () => {
  it("lists, writes and refreshes through the host", async () => {
    const host = new MemoryHost("notes", { "a.md": "# A", "sub/b.md": "# B" });
    const ws = new Workspace();
    let changes = 0;
    ws.subscribe(() => changes++);
    await ws.open(host);
    expect(ws.files).toEqual(["sub/b.md", "a.md"]);
    expect(ws.folders).toEqual(["sub"]);
    expect(ws.has("A.md")).toBe(true);
    expect(ws.actual("SUB/B.md")).toBe("sub/b.md");

    await host.write("new/c.md", "text");
    await ws.refresh();
    expect(ws.has("new/c.md")).toBe(true);
    expect(ws.hasFolder("new")).toBe(true);
    expect(await host.read("new/c.md")).toBe("text");
    const before = await host.stat("new/c.md");
    await host.write("new/c.md", "changed");
    expect((await host.stat("new/c.md"))!.modified).toBeGreaterThan(before!.modified);

    await host.remove("sub");
    await ws.refresh();
    expect(ws.files).toEqual(["new/c.md", "a.md"]);
    expect(await host.stat("sub/b.md")).toBeNull();
    expect(changes).toBeGreaterThanOrEqual(3);
    ws.close();
    expect(ws.files).toEqual([]);
  });

  it("refuses paths outside the folder", async () => {
    const host = new MemoryHost("x");
    await expect(host.write("../evil.md", "")).rejects.toThrow(/outside/);
  });
});
