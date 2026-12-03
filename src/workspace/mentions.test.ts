import { describe, expect, it } from "vite-plus/test";
import { MemoryHost } from "./host.ts";
import { directIndexer, WorkspaceIndex } from "./index.ts";
import { findMentions, maskSource, mentionLink } from "./mentions.ts";
import { Workspace } from "./workspace.ts";

describe("unlinked mentions", () => {
  it("finds whole-word mentions in any case", () => {
    const source = "Ideas are cheap. More ideas here, but not IdeasBox or SuperIdeas.\nIDEAS!";
    const found = findMentions(source, "Ideas");
    expect(found.map((m) => [m.text, m.line])).toEqual([
      ["Ideas", 1],
      ["ideas", 1],
      ["IDEAS", 2],
    ]);
    expect(source.slice(found[1].from, found[1].to)).toBe("ideas");
    expect(found[0].context).toBe(
      "Ideas are cheap. More ideas here, but not IdeasBox or SuperIdeas.",
    );
  });

  it("skips code, links, HTML and frontmatter", () => {
    const source = [
      "---",
      "title: Ideas",
      "---",
      '`Ideas` and [Ideas](Ideas.md) and [[Ideas]] and <a title="Ideas">x</a>',
      "```",
      "Ideas",
      "```",
      "[ref]: Ideas.md",
      "Real Ideas mention.",
    ].join("\n");
    expect(findMentions(source, "Ideas").map((m) => m.line)).toEqual([9]);
    expect(maskSource(source)).toHaveLength(source.length);
  });

  it("links with an alias when the text differs from the target", () => {
    expect(mentionLink("Ideas", "Ideas")).toBe("[[Ideas]]");
    expect(mentionLink("ideas", "Ideas")).toBe("[[ideas]]");
    expect(mentionLink("Ideas", "notes/Ideas")).toBe("[[notes/Ideas|Ideas]]");
  });
});

describe("backlinks", () => {
  it("lists links with their line text", async () => {
    const ws = new Workspace();
    await ws.open(
      new MemoryHost("p", {
        "a.md": "# A\n\nSee [[B#Part two]] for more.\n",
        "b.md": "# B\n\n## Part two\n",
        "c.md": "Also [b](b.md).",
      }),
    );
    const index = new WorkspaceIndex(ws, directIndexer);
    await index.sync();
    const links = index.backlinks("b.md");
    expect(links.map((b) => [b.path, b.link.line, b.link.context, b.link.anchor])).toEqual([
      ["a.md", 3, "See [[B#Part two]] for more.", "part-two"],
      ["c.md", 1, "Also [b](b.md).", null],
    ]);
  });
});
