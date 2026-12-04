import { describe, expect, it } from "vite-plus/test";
import { WorkspaceError } from "../workspace/host.ts";
import { mimeType, VsCodeHost } from "./host.ts";
import type { ToExtension } from "./protocol.ts";

function setup() {
  const sent: ToExtension[] = [];
  const host = new VsCodeHost("notes", (m) => sent.push(m));
  return { sent, host };
}

describe("VS Code workspace host", () => {
  it("sends requests and settles them by id", async () => {
    const { sent, host } = setup();
    const a = host.read("a.md");
    const b = host.stat("b.md");
    expect(sent).toEqual([
      { type: "fs", id: 1, request: { op: "read", path: "a.md" } },
      { type: "fs", id: 2, request: { op: "stat", path: "b.md" } },
    ]);
    host.answer({ type: "fs", id: 2, ok: true, value: null });
    host.answer({ type: "fs", id: 1, ok: true, value: "# A" });
    expect(await a).toBe("# A");
    expect(await b).toBeNull();
  });

  it("turns error codes back into workspace errors", async () => {
    const { host } = setup();
    const read = host.read("gone.md");
    host.answer({ type: "fs", id: 1, ok: false, code: "not-found", message: "gone.md is missing" });
    const err = await read.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WorkspaceError);
    expect((err as WorkspaceError).code).toBe("not-found");
  });

  it("rejects paths outside the folder before asking", () => {
    const { sent, host } = setup();
    expect(() => host.read("../secret.md")).toThrow(WorkspaceError);
    expect(sent).toEqual([]);
  });

  it("sends blobs as bytes and types images by extension", async () => {
    const { sent, host } = setup();
    const write = host.write("img/a.png", new Blob([new Uint8Array([1, 2])]));
    await Promise.resolve();
    await new Promise((r) => setTimeout(r));
    const request = sent[0] as Extract<ToExtension, { type: "fs" }>;
    expect(request.request).toEqual({
      op: "write",
      path: "img/a.png",
      content: new Uint8Array([1, 2]),
    });
    host.answer({ type: "fs", id: 1, ok: true, value: null });
    await write;
    expect(mimeType("x/Logo.SVG")).toBe("image/svg+xml");
    expect(mimeType("notes.md")).toBe("");
  });
});
