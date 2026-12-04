import { describe, expect, it } from "vite-plus/test";
import { DocumentSync, type OutgoingEdit, type TextEdit } from "./sync.ts";

function apply(text: string, edits: TextEdit[]): string {
  let out = text;
  for (const e of [...edits].sort((a, b) => b.from - a.from))
    out = out.slice(0, e.from) + e.insert + out.slice(e.to);
  return out;
}

/** A fake VS Code document that applies an edit only if its version is current. */
function setup(initial: string) {
  const host = { text: initial, version: 1 };
  const sent: OutgoingEdit[] = [];
  const sync = new DocumentSync(initial, 1, (e) => sent.push(e));
  /** VS Code handles the oldest edit it has not handled yet. */
  const process = (local: string) => {
    const e = sent.shift()!;
    if (e.version !== host.version) return sync.reject(e.id, local);
    host.text = host.text.slice(0, e.from) + e.insert + host.text.slice(e.to);
    host.version++;
    sync.ack(e.id, host.version, local);
  };
  return { host, sent, sync, process };
}

describe("document sync", () => {
  it("sends one minimal edit at a time and batches typing meanwhile", () => {
    const { host, sent, sync, process } = setup("Hello\n");
    let local = "Hello!\n";
    sync.changed(local);
    expect(sent).toEqual([{ from: 5, to: 5, insert: "!", id: 1, version: 1 }]);
    local = "Hello!!!\n";
    sync.changed(local);
    expect(sent).toHaveLength(1); // waits for the first
    process(local);
    expect(sent).toEqual([{ from: 6, to: 6, insert: "!!", id: 2, version: 2 }]);
    process(local);
    expect(host.text).toBe(local);
    expect(sync.pending).toBe(false);
  });

  it("merges a change from VS Code with local edits not yet confirmed", () => {
    const { host, sent, sync, process } = setup("one\ntwo\n");
    let local = "one\ntwo\nthree\n"; // typed at the end; edit 1 is in flight
    sync.changed(local);
    // Meanwhile another editor changed the first line, before VS Code saw edit 1.
    host.text = "ONE\ntwo\n";
    host.version = 2;
    local = apply(local, sync.received(host.text, 2, local));
    expect(local).toBe("ONE\ntwo\nthree\n");
    sync.changed(local); // the local edit goes out again, on top of VS Code's text
    expect(sent.at(-1)).toEqual({ from: 8, to: 8, insert: "three\n", id: 2, version: 2 });
    process(local); // VS Code rejects edit 1 (old version): a late answer, ignored
    expect(sync.pending).toBe(true);
    process(local); // edit 2 applies
    expect(host.text).toBe("ONE\ntwo\nthree\n");
    expect(sync.pending).toBe(false);
  });

  it("uses the edit in flight as the base when VS Code says it is included", () => {
    const { sent, sync } = setup("ab");
    sync.changed("aXb");
    const local = "aXbY"; // typed more while waiting
    // VS Code applied X, and a formatter also uppercased "a".
    const edits = sync.received("AXb", 3, local, sent[0].id);
    expect(apply(local, edits)).toBe("AXbY");
  });

  it("starts again from VS Code's text after a refused edit", () => {
    const { sent, sync } = setup("abc");
    sync.changed("abcd");
    sync.reset("abc", 1); // VS Code refused edit 1 (e.g. a read-only file)
    expect(sync.pending).toBe(false);
    sync.ack(sent[0].id, 2, "abc"); // a late answer: ignored
    sync.changed("abcX");
    expect(sent.at(-1)).toEqual({ from: 3, to: 3, insert: "X", id: 2, version: 1 });
  });

  it("ignores old versions", () => {
    const { sync } = setup("x");
    expect(sync.received("y", 1, "x")).toEqual([]);
  });
});
