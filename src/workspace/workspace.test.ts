import { describe, expect, it } from "vite-plus/test";
import type { WorkspaceListing } from "./host.ts";
import { MemoryHost } from "./host.ts";
import { Workspace } from "./workspace.ts";

/** A host whose listing arrives only when the test lets it. */
class SlowHost extends MemoryHost {
  private release: (() => void) | null = null;

  override async list(): Promise<WorkspaceListing> {
    await new Promise<void>((resolve) => (this.release = resolve));
    return super.list();
  }

  finish(): void {
    this.release?.();
  }
}

describe("Workspace.listed", () => {
  it("stays false until the folder's listing arrives", async () => {
    const ws = new Workspace();
    expect(ws.listed).toBe(false);
    const host = new SlowHost("project", { "a.md": "# A\n" });
    const opening = ws.open(host);
    // The host is set at once, but there are no files yet: links can't be checked.
    expect(ws.host).toBe(host);
    expect(ws.files).toEqual([]);
    expect(ws.listed).toBe(false);
    await Promise.resolve();
    host.finish();
    await opening;
    expect(ws.listed).toBe(true);
    expect(ws.files).toEqual(["a.md"]);
  });

  it("is false again after closing or opening another folder", async () => {
    const ws = new Workspace();
    await ws.open(new MemoryHost("first", { "a.md": "" }));
    expect(ws.listed).toBe(true);
    ws.close();
    expect(ws.listed).toBe(false);

    await ws.open(new MemoryHost("second", { "b.md": "" }));
    const slow = new SlowHost("third", { "c.md": "" });
    const opening = ws.open(slow);
    expect(ws.listed).toBe(false);
    await Promise.resolve();
    slow.finish();
    await opening;
    expect(ws.listed).toBe(true);
  });

  it("ignores a listing that arrives after another folder was opened", async () => {
    const ws = new Workspace();
    const slow = new SlowHost("slow", { "a.md": "" });
    const first = ws.open(slow);
    ws.close();
    await Promise.resolve();
    slow.finish();
    await first;
    expect(ws.listed).toBe(false);
    expect(ws.files).toEqual([]);
  });
});
