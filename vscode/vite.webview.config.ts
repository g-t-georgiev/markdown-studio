import { fileURLToPath } from "node:url";
import { defineConfig, type ViteUserConfig } from "vite-plus";

type Plugin = NonNullable<ViteUserConfig["plugins"]>[number];

const startWorker = fileURLToPath(new URL("../src/workspace/startWorker.ts", import.meta.url));
const inlineWorker = fileURLToPath(new URL("../src/vscode/worker.ts", import.meta.url));
const same = (a: string, b: string) => a.replace(/\\/g, "/") === b.replace(/\\/g, "/");

/** Starts the index worker inline (a blob: URL): a webview cannot load one from its URL. */
function inlineIndexWorker(): Plugin {
  return {
    name: "markdown-studio:inline-index-worker",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!source.endsWith("startWorker.ts")) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      return resolved && same(resolved.id, startWorker) ? inlineWorker : resolved;
    },
  };
}

/**
 * The app as a VS Code webview page: relative paths (the extension sets a <base>), no public
 * files and no service worker.
 */
export default defineConfig({
  root: fileURLToPath(new URL("../src/vscode", import.meta.url)),
  base: "./",
  publicDir: false,
  plugins: [inlineIndexWorker()],
  build: {
    outDir: fileURLToPath(new URL("out/dist/webview", import.meta.url)),
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
  },
});
