import { describe, expect, it } from "vite-plus/test";
import { TauriDirectoryHandle } from "./fsAccess.ts";
import { absolutePath } from "./system.ts";

describe("files the desktop app opens in other apps", () => {
  it("get their absolute path from the folder's handle", () => {
    expect(absolutePath(new TauriDirectoryHandle("C:\\notes"), "img/cat.png")).toBe(
      "C:\\notes\\img\\cat.png",
    );
    expect(absolutePath(new TauriDirectoryHandle("/home/me/notes"), "a.pdf")).toBe(
      "/home/me/notes/a.pdf",
    );
  });

  it("have none in a browser folder", () => {
    expect(absolutePath({ kind: "directory", name: "notes" }, "a.pdf")).toBeNull();
  });
});
