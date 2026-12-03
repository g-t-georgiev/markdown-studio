import { describe, expect, it } from "vite-plus/test";
import { serviceWorkerSource, shellFiles } from "./serviceWorker.ts";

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
});
