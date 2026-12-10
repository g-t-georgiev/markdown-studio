import { describe, expect, it } from "vite-plus/test";
import { lazyFiles, serviceWorkerSource, shellFiles } from "./serviceWorker.ts";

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
    expect(source).toContain('const CACHE = "markdown-studio-abc123";');
    expect(source).toContain('const PRECACHE = ["./","assets/index.js"];');
    expect(source).not.toContain("skipWaiting");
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
    const lookups = source.split("caches.match(").length - 1;
    expect(lookups).toBeGreaterThan(0);
    expect(source.split(", MATCH)").length - 1).toBe(lookups);
  });
});
