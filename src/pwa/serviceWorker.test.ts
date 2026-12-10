import { describe, expect, it } from "vite-plus/test";
import { lazyFiles, serviceWorkerSource, shellFiles, staleCaches } from "./serviceWorker.ts";
import { SKIP_WAITING } from "./updates.ts";

describe("service worker", () => {
  it("precaches the entry with its static imports and CSS, not lazy chunks", () => {
    const chunks = new Map([
      ["assets/index.js", { imports: ["assets/vendor.js"], css: ["assets/index.css"] }],
      ["assets/vendor.js", { imports: ["assets/index.js"], css: [] }],
      ["assets/mermaid.js", { imports: ["assets/vendor.js"], css: [] }],
    ]);
    expect(shellFiles("assets/index.js", chunks)).toEqual([
      "assets/index.js",
      "assets/index.css",
      "assets/vendor.js",
    ]);
  });

  it("generates a script with a versioned cache and the precache list", () => {
    const source = serviceWorkerSource("abc123", ["./", "assets/index.js"]);
    expect(source).toContain('const CACHE = PREFIX + "abc123";');
    expect(source).toContain('const PRECACHE = ["./","assets/index.js"];');
  });

  it("waits for old windows to close, unless the update notice asks it to take over", () => {
    const source = serviceWorkerSource("abc123", ["./"]);
    // skipWaiting only in the message handler, for the notice's message.
    expect(source.split("skipWaiting()").length - 1).toBe(1);
    const handler = source.slice(source.indexOf('addEventListener("message"'));
    expect(handler).toContain(`event.data !== "${SKIP_WAITING}"`);
    expect(handler.indexOf("skipWaiting()")).toBeLessThan(handler.indexOf("\n});"));
  });

  it("looks in this version's cache before older ones", () => {
    const source = serviceWorkerSource("abc123", ["./"]);
    expect(source).toContain('lookup(new URL("./", scope))');
    expect(source).toContain("lookup(request)");
  });

  it("caches the lazy parts in the background, never the shell twice or unused fonts", () => {
    const files = [
      "index.html",
      "sw.js",
      "assets/index.js",
      "assets/mermaid.js",
      "assets/cpp.js",
      "assets/KaTeX_Main-Regular.woff2",
      "assets/KaTeX_Main-Regular.woff",
      "assets/KaTeX_Main-Regular.ttf",
      "assets/index.js.map",
    ];
    expect(lazyFiles(files, ["./", "assets/index.js"])).toEqual([
      "assets/KaTeX_Main-Regular.woff2",
      "assets/cpp.js",
      "assets/mermaid.js",
    ]);
  });

  it("lists the lazy parts in the script, best-effort after the shell", () => {
    const source = serviceWorkerSource("abc123", ["./"], ["assets/mermaid.js"]);
    expect(source).toContain('const LAZY = ["assets/mermaid.js"];');
    expect(source).toContain(".catch(() => undefined)"); // one failure never fails the install
    expect(source.indexOf("cache.addAll(PRECACHE")).toBeLessThan(source.indexOf("LAZY]"));
  });

  it("finds cached files whatever the server's Vary header says", () => {
    const source = serviceWorkerSource("abc123", ["./"]);
    expect(source).toContain("const MATCH = { ignoreVary: true };");
    // Every lookup passes it.
    const lookups = (source.match(/\bcaches?\.match\(/g) ?? []).length;
    expect(lookups).toBeGreaterThan(0);
    expect(source.split(", MATCH)").length - 1).toBe(lookups);
  });

  it("deletes this scope's older caches, keeping the previous one when taking over", () => {
    expect(staleCaches(["v1", "v2", "v3"], ["v2"], "v3", false)).toEqual(["v1", "v2"]);
    expect(staleCaches(["v1", "v2", "v3"], ["v2"], "v3", true)).toEqual(["v1"]);
    expect(staleCaches(["v2", "v3"], ["v2"], "v3", true)).toEqual([]);
    expect(staleCaches(["v3"], [], "v3", false)).toEqual([]);
    // v2 installed but never activated (v3 replaced it while it waited): v1 serves the windows.
    expect(staleCaches(["v1", "v2", "v3"], ["v1"], "v3", true)).toEqual(["v2"]);
    // Caches from before the marker: the newest older one.
    expect(staleCaches(["v1", "v2", "v3"], [], "v3", true)).toEqual(["v1"]);
  });
});

/** Runs the generated worker in `scope` against `caches`, as far as install and activation go. */
function runWorker(
  caches: FakeCaches,
  scope: string,
  version: string,
  { lazy = [] as string[], saveData = false, fetched = [] as string[] } = {},
) {
  const listeners = new Map<string, (event: unknown) => void>();
  const self = {
    registration: { scope },
    navigator: { connection: { saveData } },
    skipWaiting() {},
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      listeners.set(type, listener),
  };
  const fetch = async (url: URL) => {
    fetched.push(String(url));
    return { ok: true };
  };
  // The point is to run the generated script itself.
  // oxlint-disable-next-line typescript/no-implied-eval
  new Function("self", "caches", "fetch", serviceWorkerSource(version, ["./"], lazy))(
    self,
    caches,
    fetch,
  );
  const dispatch = async (type: string, event: object) => {
    let done: Promise<unknown> = Promise.resolve();
    listeners.get(type)!({ ...event, waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
  };
  return {
    install: () => dispatch("install", {}),
    message: (data: unknown) => dispatch("message", { data }),
    activate: () => dispatch("activate", {}),
  };
}

/** CacheStorage as far as the worker's cleanup uses it: names in creation order. */
class FakeCaches {
  readonly stores = new Map<string, string[]>();
  add(name: string, urls: string[] = []) {
    this.stores.set(name, urls);
  }
  async keys() {
    return [...this.stores.keys()];
  }
  async match(url: URL) {
    for (const urls of this.stores.values()) if (urls.includes(String(url))) return {};
    return undefined;
  }
  async open(name: string) {
    if (!this.stores.has(name)) this.stores.set(name, []);
    const urls = this.stores.get(name)!;
    return {
      keys: async () => urls.map((url) => ({ url })),
      put: async (url: URL) => void urls.push(String(url)),
      addAll: async (list: URL[]) => void urls.push(...list.map(String)),
      delete: async (url: URL) => {
        const at = urls.indexOf(String(url));
        if (at >= 0) urls.splice(at, 1);
        return at >= 0;
      },
    };
  }
  async delete(name: string) {
    return this.stores.delete(name);
  }
}

describe("service worker cache cleanup", () => {
  const MAIN = "https://example.github.io/markdown-studio/branch/main/";
  const DEV = "https://example.github.io/markdown-studio/branch/dev/";
  const name = (scope: string, version: string) => `markdown-studio ${scope} ${version}`;

  it("never deletes another branch's caches, old-style or new", async () => {
    const caches = new FakeCaches();
    caches.add("markdown-studio-aaaaaaaaaaaa", [MAIN, `${MAIN}assets/index.js`]);
    caches.add(name(MAIN, "m1"));
    caches.add("markdown-studio-bbbbbbbbbbbb", [DEV]);
    caches.add(name(DEV, "d1"));
    caches.add(name(DEV, "d2"));
    await runWorker(caches, DEV, "d2").activate();
    expect([...caches.stores.keys()]).toEqual([
      "markdown-studio-aaaaaaaaaaaa",
      name(MAIN, "m1"),
      name(DEV, "d2"),
    ]);
  });

  it("keeps only the version the windows run when the update notice made it take over", async () => {
    const caches = new FakeCaches();
    const active = `${DEV}__active__`;
    caches.add("markdown-studio-cccccccccccc", [DEV]);
    caches.add(name(DEV, "d1"), [DEV, active]);
    // Installed, then replaced by d3 while it waited: no window ever ran it.
    caches.add(name(DEV, "d2"), [DEV]);
    caches.add(name(MAIN, "m1"), [MAIN, `${MAIN}__active__`]);
    caches.add(name(DEV, "d3"), [DEV]);
    await runWorker(caches, DEV, "d3").message(SKIP_WAITING);
    // The browser may stop the worker before it activates: a fresh one must still know.
    await runWorker(caches, DEV, "d3").activate();
    expect([...caches.stores.keys()]).toEqual([name(DEV, "d1"), name(MAIN, "m1"), name(DEV, "d3")]);
    // d3 serves the windows now; d1 is kept, but no longer marked.
    expect(caches.stores.get(name(DEV, "d3"))).toEqual([DEV, active]);
    expect(caches.stores.get(name(DEV, "d1"))).toEqual([DEV]);
    expect(caches.stores.get(name(MAIN, "m1"))).toEqual([MAIN, `${MAIN}__active__`]);

    // Reloading again: d1 goes, d3 stays for the windows still on it.
    caches.add(name(DEV, "d4"), [DEV]);
    await runWorker(caches, DEV, "d4").message(SKIP_WAITING);
    await runWorker(caches, DEV, "d4").activate();
    expect([...caches.stores.keys()]).toEqual([name(MAIN, "m1"), name(DEV, "d3"), name(DEV, "d4")]);

    // An update that waited for every window to close keeps nothing older.
    caches.add(name(DEV, "d5"), [DEV]);
    await runWorker(caches, DEV, "d5").activate();
    expect([...caches.stores.keys()]).toEqual([name(MAIN, "m1"), name(DEV, "d5")]);
  });

  it("does not take a branch's caches for a branch whose name starts the same", async () => {
    const caches = new FakeCaches();
    const DEV_X = "https://example.github.io/markdown-studio/branch/dev-x/";
    caches.add(name(DEV_X, "x1"));
    caches.add("markdown-studio-dddddddddddd", [DEV_X]);
    caches.add(name(DEV, "d1"));
    await runWorker(caches, DEV, "d1").activate();
    expect(caches.stores.size).toBe(3);
  });

  it("downloads the lazy parts at install, copying what an older version has", async () => {
    const caches = new FakeCaches();
    caches.add(name(DEV, "d1"), [DEV, `${DEV}assets/a.js`]);
    const fetched: string[] = [];
    await runWorker(caches, DEV, "d2", { lazy: ["assets/a.js", "assets/b.js"], fetched }).install();
    expect(fetched).toEqual([`${DEV}assets/b.js`]);
    expect(caches.stores.get(name(DEV, "d2"))).toEqual([
      DEV,
      `${DEV}assets/a.js`,
      `${DEV}assets/b.js`,
    ]);
  });

  it("only copies them with Data Saver on, leaving the rest to the first use", async () => {
    const caches = new FakeCaches();
    caches.add(name(DEV, "d1"), [DEV, `${DEV}assets/a.js`]);
    const fetched: string[] = [];
    const lazy = ["assets/a.js", "assets/b.js"];
    await runWorker(caches, DEV, "d2", { lazy, saveData: true, fetched }).install();
    expect(fetched).toEqual([]);
    expect(caches.stores.get(name(DEV, "d2"))).toEqual([DEV, `${DEV}assets/a.js`]);
  });
});
