// A webview cannot start a worker from its resource URLs (another origin), so in VS Code the
// index worker is built inline and started from a blob: URL. Loaded only in VS Code.
export { default } from "../workspace/indexWorker.ts?worker&inline";
