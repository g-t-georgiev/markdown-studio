import { describe, expect, it } from "vite-plus/test";
import { TauriDirectoryHandle, TauriFileHandle } from "./fsAccess.ts";
import { sortOpened } from "./open.ts";

const file = (path: string) => new TauriFileHandle(path) as unknown as FileSystemFileHandle;
const folder = (path: string) =>
  new TauriDirectoryHandle(path) as unknown as FileSystemDirectoryHandle;

describe("files opened or dropped in the desktop app", () => {
  it("open the first folder and the first document; images are inserted", () => {
    const sorted = sortOpened([
      file("C:\\a\\cat.PNG"),
      null, // a path that no longer exists
      file("C:\\a\\one.md"),
      folder("C:\\notes"),
      file("C:\\a\\two.md"),
      folder("C:\\other"),
      file("/home/me/dog.svg"),
    ]);
    expect(sorted.folder?.name).toBe("notes");
    expect(sorted.file?.name).toBe("one.md");
    expect(sorted.images.map((i) => i.name)).toEqual(["cat.PNG", "dog.svg"]);
  });

  it("treat any file that is not an image as a document", () => {
    expect(sortOpened([file("/notes/README")]).file?.name).toBe("README");
    expect(sortOpened([]).images).toEqual([]);
  });
});
