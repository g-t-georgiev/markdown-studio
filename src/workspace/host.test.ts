import { describe, expect, it } from "vite-plus/test";
import { listFolder, type FolderEntry } from "./host.ts";

describe("listFolder", () => {
  it("walks folders, skips tooling folders and sorts", async () => {
    const tree: Record<string, FolderEntry[]> = {
      "": [
        { name: "b.md", folder: false },
        { name: "docs", folder: true },
        { name: "node_modules", folder: true },
        { name: ".git", folder: true },
        { name: "a.md", folder: false },
      ],
      docs: [
        { name: "empty", folder: true },
        { name: "guide.md", folder: false },
      ],
      "docs/empty": [],
    };
    const listing = await listFolder(async (path) => tree[path] ?? []);
    expect(listing).toEqual({
      files: ["docs/guide.md", "a.md", "b.md"], // folder by folder, subfolders first
      folders: ["docs", "docs/empty"],
      truncated: false,
    });
  });
});
