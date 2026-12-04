import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";

/**
 * The app as a VS Code webview page: relative paths (the extension sets a <base>), no public
 * files and no service worker.
 */
export default defineConfig({
  root: fileURLToPath(new URL("../src/vscode", import.meta.url)),
  base: "./",
  publicDir: false,
  build: {
    outDir: fileURLToPath(new URL("out/dist/webview", import.meta.url)),
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
  },
});
