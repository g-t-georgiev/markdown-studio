/// <reference types="node" />
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type ViteUserConfig } from "vite-plus";
import { serviceWorkerSource, shellFiles } from "./src/pwa/serviceWorker.ts";

type Plugin = NonNullable<ViteUserConfig["plugins"]>[number];

/**
 * Emits `sw.js` next to index.html: it precaches the app shell (the page, the entry chunk and
 * its static imports, CSS, the public files) and caches lazy chunks when they first load.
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
      // Hashed names change with their content; the page and public files are hashed here.
      const hash = createHash("sha256").update(precache.join("\n"));
      const page = bundle["index.html"];
      if (page?.type === "asset") hash.update(page.source);
      for (const f of publicFiles) hash.update(readFileSync(join(publicDir, f)));
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: serviceWorkerSource(hash.digest("hex").slice(0, 12), precache),
      });
    },
  };
}

export default defineConfig({
  plugins: [serviceWorker()],
  fmt: {},
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
});
