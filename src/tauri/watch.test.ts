import { describe, expect, it } from "vite-plus/test";
import { relevantChange } from "./watch.ts";

describe("folder changes in the desktop app", () => {
  it("count changes to the folder's notes, images and folders", () => {
    expect(relevantChange("C:\\notes", ["C:\\notes\\a.md"])).toBe(true);
    expect(relevantChange("C:\\notes", ["C:\\notes\\img\\cat.png"])).toBe(true);
    expect(relevantChange("C:\\notes", ["c:\\NOTES\\new folder"])).toBe(true);
    expect(relevantChange("/home/me/notes", ["/home/me/notes/a.md"])).toBe(true);
  });

  it("ignore what the tree skips and what is outside", () => {
    expect(relevantChange("C:\\notes", ["C:\\notes\\.git\\index"])).toBe(false);
    expect(relevantChange("C:\\notes", ["C:\\notes\\node_modules\\x\\y.js"])).toBe(false);
    expect(relevantChange("/home/me/notes", ["/home/me/notes/.obsidian/workspace.json"])).toBe(
      false,
    );
    expect(relevantChange("C:\\notes", ["C:\\other\\a.md"])).toBe(false);
  });

  it("count a batch when any path in it matters", () => {
    expect(relevantChange("C:\\notes", ["C:\\notes\\.git\\HEAD", "C:\\notes\\a.md"])).toBe(true);
  });
});
