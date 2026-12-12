/// <reference types="node" />
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type ViteUserConfig } from "vite-plus";
import { lazyFiles, serviceWorkerSource, shellFiles } from "./src/pwa/serviceWorker.ts";

type Plugin = NonNullable<ViteUserConfig["plugins"]>[number];

/**
 * Emits `sw.js` next to index.html: it precaches the app shell (the page, the entry chunk and
 * its static imports, CSS, the public files), then the lazy parts in the background, so the
 * installed app works fully offline (see src/pwa/serviceWorker.ts).
 */
function serviceWorker(): Plugin {
  let publicDir = "";
  return {
    name: "markdown-studio:service-worker",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle(_options, bundle) {
      const chunks = new Map<string, { imports: string[]; css: string[] }>();
      let entry = "";
      for (const file of Object.values(bundle)) {
        if (file.type !== "chunk") continue;
        const css = [
          ...((file as { viteMetadata?: { importedCss: Set<string> } }).viteMetadata?.importedCss ??
            []),
        ];
        chunks.set(file.fileName, { imports: file.imports, css });
        if (file.isEntry) entry = file.fileName;
      }
      const publicFiles = publicDir ? readdirSync(publicDir) : [];
      const precache = ["./", ...shellFiles(entry, chunks), ...publicFiles].filter(
        (f, i, all) => all.indexOf(f) === i,
      );
      const lazy = lazyFiles(Object.keys(bundle), precache);
      // Hashed names change with their content; the page and public files are hashed here.
      const hash = createHash("sha256").update([...precache, ...lazy].join("\n"));
      const page = bundle["index.html"];
      if (page?.type === "asset") hash.update(page.source);
      for (const f of publicFiles) hash.update(readFileSync(join(publicDir, f)));
      // And the worker's own code: a change to it alone must still be a new version, or the new
      // worker would install into the cache the running one serves from.
      hash.update(serviceWorkerSource("", precache, lazy));
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: serviceWorkerSource(hash.digest("hex").slice(0, 12), precache, lazy),
      });
    },
  };
}

/** What the page loads before it runs: the entry chunk and its static imports (no lazy chunks). */
const ENTRY_BUDGET_KB = 1250;

/**
 * Warns when the JavaScript the page loads up front grows past `ENTRY_BUDGET_KB`. Rolldown's own
 * size warning can't tell that apart from lazy chunks that are one module and can't be split
 * (Mermaid's ELK layout, the largest Shiki grammars), so its limit is set above those instead.
 */
function entryBudget(): Plugin {
  return {
    name: "markdown-studio:entry-budget",
    apply: "build",
    generateBundle(_options, bundle) {
      const chunks = new Map<string, { imports: string[]; css: string[]; size: number }>();
      let entry = "";
      for (const file of Object.values(bundle)) {
        if (file.type !== "chunk") continue;
        chunks.set(file.fileName, { imports: file.imports, css: [], size: file.code.length });
        if (file.isEntry) entry = file.fileName;
      }
      if (!entry) return;
      const kb = Math.round(
        shellFiles(entry, chunks).reduce((sum, f) => sum + (chunks.get(f)?.size ?? 0), 0) / 1024,
      );
      if (kb > ENTRY_BUDGET_KB) {
        this.warn(
          `The page loads ${kb} kB of JavaScript up front (budget ${ENTRY_BUDGET_KB} kB): ` +
            "load the new code lazily (import()) or raise ENTRY_BUDGET_KB in vite.config.ts.",
        );
      }
    },
  };
}

export default defineConfig({
  plugins: [entryBudget(), serviceWorker()],
  build: {
    // Above the largest lazy chunk that is a single module (ELK, ~1.5 MB); entryBudget()
    // watches what the page loads up front.
    chunkSizeWarningLimit: 1600,
  },
  fmt: {},
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  // `vp staged` (the pre-commit hook) formats and lints the staged files. Files with nothing to
  // lint (Markdown, YAML, ...) only get formatted, so no matched pattern is not an error.
  staged: {
    "*.{ts,tsx,js,mjs,json,css,md,html,yml,yaml}": "vp check --fix --no-error-on-unmatched-pattern",
  },
});
