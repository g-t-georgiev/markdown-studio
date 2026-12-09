import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  baseName,
  filtersOf,
  handleAt,
  installFileSystemAccess,
  isImageName,
  joinPath,
  parentPath,
  relativeParts,
  reviveHandle,
  TauriDirectoryHandle,
  TauriFileHandle,
  type NativeDialogs,
  type NativeFs,
} from "./fsAccess.ts";

/** A file system in memory, with Windows paths (the separator the app sees most). */
function memoryFs() {
  const files = new Map<string, { data: Uint8Array; mtime: number }>();
  const folders = new Set<string>();
  let clock = 1000;
  const key = (p: string) => p.toLowerCase();
  const children = (p: string) =>
    [...folders, ...files.keys()].filter((c) => parentPath(c) === key(p) && c !== key(p));
  const fs: NativeFs = {
    async readDir(path) {
      if (!folders.has(key(path))) throw new Error(`no folder ${path}`);
      return children(path).map((c) => ({ name: baseName(c), isDirectory: folders.has(c) }));
    },
    async readFile(path) {
      const file = files.get(key(path));
      if (!file) throw new Error(`no file ${path}`);
      return file.data;
    },
    async writeFile(path, data) {
      if (!folders.has(parentPath(key(path)))) throw new Error(`no folder for ${path}`);
      files.set(key(path), { data, mtime: ++clock });
    },
    async stat(path) {
      if (folders.has(key(path))) return { isDirectory: true, size: 0, mtime: 0 };
      const file = files.get(key(path));
      return file ? { isDirectory: false, size: file.data.length, mtime: file.mtime } : null;
    },
    async mkdir(path) {
      for (let p = key(path); !folders.has(p); p = parentPath(p)) folders.add(p);
    },
    async remove(path, recursive) {
      const k = key(path);
      if (files.delete(k)) return;
      if (!recursive && children(k).length) throw new Error("not empty");
      for (const c of files.keys()) if (c.startsWith(`${k}\\`)) files.delete(c);
      for (const c of folders) if (c === k || c.startsWith(`${k}\\`)) folders.delete(c);
    },
  };
  folders.add("c:\\");
  return {
    fs,
    files,
    folders,
    text: (p: string) => new TextDecoder().decode(files.get(key(p))?.data),
  };
}

const dialogs = (answers: Partial<Record<keyof NativeDialogs, string | null>>) => {
  const calls: { kind: string; options: unknown }[] = [];
  const answer = (kind: keyof NativeDialogs) => async (options: unknown) => {
    calls.push({ kind, options });
    return answers[kind] ?? null;
  };
  const d: NativeDialogs = {
    openFile: answer("openFile"),
    saveFile: answer("saveFile"),
    openFolder: answer("openFolder"),
  };
  return { d, calls };
};

describe("desktop paths", () => {
  it("joins, splits and relates Windows and POSIX paths", () => {
    expect(joinPath("C:\\notes", "a.md")).toBe("C:\\notes\\a.md");
    expect(joinPath("C:\\", "a.md")).toBe("C:\\a.md");
    expect(joinPath("/home/me", "a.md")).toBe("/home/me/a.md");
    expect(baseName("C:\\notes\\a.md")).toBe("a.md");
    expect(baseName("/home/me/notes/")).toBe("notes");
    expect(parentPath("C:\\notes\\a.md")).toBe("C:\\notes");
    expect(parentPath("C:\\a.md")).toBe("C:\\");
    expect(parentPath("/a.md")).toBe("/");
    expect(relativeParts("C:\\Notes", "c:\\notes\\Sub\\A.md")).toEqual(["Sub", "A.md"]);
    expect(relativeParts("C:\\notes", "C:\\notes")).toEqual([]);
    expect(relativeParts("C:\\notes", "C:\\notes2\\a.md")).toBeNull();
    expect(relativeParts("/home/me", "/home/me/a.md")).toEqual(["a.md"]);
    expect(relativeParts("/home/me", "/home/Me/a.md")).toBeNull(); // case matters on POSIX
  });

  it("turns the browser's picker types into dialog filters", () => {
    expect(
      filtersOf([{ description: "Markdown", accept: { "text/markdown": [".md", ".markdown"] } }]),
    ).toEqual([{ name: "Markdown", extensions: ["md", "markdown"] }]);
  });
});

describe("desktop file handles", () => {
  let mem: ReturnType<typeof memoryFs>;
  beforeEach(async () => {
    mem = memoryFs();
    installFileSystemAccess(mem.fs, dialogs({}).d, {});
    await mem.fs.mkdir("C:\\notes\\sub");
    await mem.fs.writeFile("C:\\notes\\a.md", new TextEncoder().encode("# A"));
  });

  it("reads a file with its name, type and modification time", async () => {
    const file = await new TauriFileHandle("C:\\notes\\a.md").getFile();
    expect(file.name).toBe("a.md");
    expect(file.type).toBe("text/markdown");
    expect(await file.text()).toBe("# A");
    expect(file.lastModified).toBeGreaterThan(1000);
  });

  it("writes on close, from text and blobs", async () => {
    const writable = await new TauriFileHandle("C:\\notes\\a.md").createWritable();
    await writable.write("# New");
    await writable.write(new Blob([" text"]));
    expect(mem.text("C:\\notes\\a.md")).toBe("# A");
    await writable.close();
    expect(mem.text("C:\\notes\\a.md")).toBe("# New text");
  });

  it("lists, creates, finds and removes entries like the browser's handles", async () => {
    const root = new TauriDirectoryHandle("C:\\notes");
    const names: string[] = [];
    for await (const entry of root.values()) names.push(`${entry.kind}:${entry.name}`);
    expect(names.sort()).toEqual(["directory:sub", "file:a.md"]);

    await expect(root.getFileHandle("missing.md")).rejects.toMatchObject({ name: "NotFoundError" });
    await expect(root.getFileHandle("sub")).rejects.toMatchObject({ name: "TypeMismatchError" });
    const created = await root.getFileHandle("new.md", { create: true });
    expect(mem.text("C:\\notes\\new.md")).toBe("");
    expect(await root.resolve(created)).toEqual(["new.md"]);

    const sub = await root.getDirectoryHandle("sub");
    await sub.getFileHandle("b.md", { create: true });
    await expect(root.removeEntry("sub")).rejects.toMatchObject({
      name: "InvalidModificationError",
    });
    await root.removeEntry("sub", { recursive: true });
    expect(mem.folders.has("c:\\notes\\sub")).toBe(false);
  });

  it("compares entries by path, ignoring case on Windows", async () => {
    const a = new TauriFileHandle("C:\\Notes\\A.md");
    expect(await a.isSameEntry(new TauriFileHandle("c:\\notes\\a.md"))).toBe(true);
    expect(await a.isSameEntry(new TauriDirectoryHandle("C:\\Notes\\A.md"))).toBe(false);
    expect(await a.queryPermission()).toBe("granted");
  });

  it("survives being stored (structured clone) and revived", async () => {
    const stored = structuredClone(new TauriFileHandle("C:\\notes\\a.md"));
    expect(stored).toEqual({ kind: "file", name: "a.md", path: "C:\\notes\\a.md" });
    const revived = reviveHandle(stored);
    expect(revived).toBeInstanceOf(TauriFileHandle);
    expect(await (await revived.getFile()).text()).toBe("# A");
    expect(reviveHandle(structuredClone(new TauriDirectoryHandle("C:\\notes")))).toBeInstanceOf(
      TauriDirectoryHandle,
    );
    const browserHandle = { kind: "file", name: "x.md" };
    expect(reviveHandle(browserHandle)).toBe(browserHandle);
  });
});

describe("desktop pickers", () => {
  it("open, save and pick folders through the native dialogs", async () => {
    const mem = memoryFs();
    const { d, calls } = dialogs({
      openFile: "C:\\notes\\a.md",
      saveFile: "C:\\notes\\b.md",
      openFolder: "C:\\notes",
    });
    const target: Record<string, (options?: object) => Promise<unknown>> = {};
    installFileSystemAccess(mem.fs, d, target);

    const [opened] = (await target.showOpenFilePicker({
      types: [{ description: "Markdown", accept: { "text/markdown": [".md"] } }],
    })) as TauriFileHandle[];
    expect(opened.path).toBe("C:\\notes\\a.md");

    const folder = (await target.showDirectoryPicker()) as TauriDirectoryHandle;
    const saved = (await target.showSaveFilePicker({
      suggestedName: "b.md",
      startIn: opened,
    })) as TauriFileHandle;
    expect(saved.name).toBe("b.md");
    // The save dialog starts in the folder of the file passed as startIn.
    expect(calls.find((c) => c.kind === "saveFile")?.options).toMatchObject({
      defaultPath: "C:\\notes\\b.md",
    });
    expect(folder.path).toBe("C:\\notes");
    expect(calls[0].options).toMatchObject({ filters: [{ name: "Markdown", extensions: ["md"] }] });
  });

  it("rejects with AbortError when the dialog is cancelled, as the browser does", async () => {
    const target: Record<string, () => Promise<unknown>> = {};
    installFileSystemAccess(memoryFs().fs, dialogs({}).d, target);
    await expect(target.showOpenFilePicker()).rejects.toMatchObject({ name: "AbortError" });
    await expect(target.showSaveFilePicker()).rejects.toMatchObject({ name: "AbortError" });
    await expect(target.showDirectoryPicker()).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("a folder in the desktop app", () => {
  it("works through BrowserHost, as in the browser", async () => {
    const mem = memoryFs();
    await mem.fs.mkdir("C:\\notes\\docs");
    await mem.fs.writeFile("C:\\notes\\index.md", new TextEncoder().encode("[a](docs/a.md)"));
    await mem.fs.writeFile("C:\\notes\\docs\\a.md", new TextEncoder().encode("# A"));
    installFileSystemAccess(mem.fs, dialogs({ openFolder: "C:\\notes" }).d, globalThis);
    vi.stubGlobal("window", globalThis);
    const { BrowserHost, hasFolderAccess, pickFolder } =
      await import("../workspace/browserHost.ts");
    expect(hasFolderAccess).toBe(true);
    const host = new BrowserHost((await pickFolder())!);
    expect(host.name).toBe("notes");

    expect(await host.list()).toMatchObject({
      files: ["docs/a.md", "index.md"],
      folders: ["docs"],
      truncated: false,
    });
    expect(await host.read("docs/a.md")).toBe("# A");
    await host.write("new/b.md", "# B");
    expect(mem.text("C:\\notes\\new\\b.md")).toBe("# B");
    expect((await host.stat("new/b.md"))?.size).toBe(3);
    expect(await host.stat("missing.md")).toBeNull();
    expect(await host.pathOf(new TauriFileHandle("C:\\notes\\docs\\a.md"))).toBe("docs/a.md");
    expect(await host.pathOf(new TauriFileHandle("D:\\elsewhere.md"))).toBeNull();
    await expect(host.remove("new", { onlyIfEmpty: true })).rejects.toBeTruthy();
    await host.remove("new");
    expect(await host.stat("new/b.md")).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe("paths given to the desktop app", () => {
  it("become file or folder handles, or null when nothing is there", async () => {
    const mem = memoryFs();
    installFileSystemAccess(mem.fs, dialogs({}).d, {});
    await mem.fs.mkdir("C:\\notes");
    await mem.fs.writeFile("C:\\notes\\a.md", new TextEncoder().encode("# A"));
    expect(await handleAt("C:\\notes")).toBeInstanceOf(TauriDirectoryHandle);
    expect(await handleAt("C:\\notes\\a.md")).toBeInstanceOf(TauriFileHandle);
    expect(await handleAt("C:\\notes\\gone.md")).toBeNull();
    expect(isImageName("x.JPG")).toBe(true);
    expect(isImageName("x.md")).toBe(false);
  });
});
