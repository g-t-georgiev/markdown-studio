/**
 * Starts the index worker: a module worker from its own URL. The VS Code webview build swaps
 * this module for `src/vscode/worker.ts` (see `extension/vite.webview.config.ts`), so each build
 * contains only the worker it uses.
 */
export function startWorker(): Worker {
  return new Worker(new URL("./indexWorker.ts", import.meta.url), { type: "module" });
}
