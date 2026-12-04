// A webview cannot start a worker from its resource URLs (another origin), so in VS Code the
// index worker is built inline and started from a blob: URL. The webview build uses this
// module in place of `src/workspace/startWorker.ts`.
import InlineWorker from "../workspace/indexWorker.ts?worker&inline";

export function startWorker(): Worker {
  return new InlineWorker();
}
