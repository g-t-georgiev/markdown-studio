// Must come first: it provides the `document` the Markdown parser expects (see the file).
import "./workerShim.ts";
// The worker has the emoji table from the start (heading ids depend on it); see emoji.ts.
import { nameToEmoji } from "gemoji";
import { provideEmoji } from "../preview/emoji.ts";
import { indexDocument } from "./indexer.ts";

provideEmoji({ nameToEmoji });

// The project compiles against the DOM library; a worker's global scope only needs these two.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ id: number; source: string }>) => void) | null;
  postMessage(message: unknown): void;
};

/** Parses workspace files off the main thread: `{ id, source }` in, `{ id, index }` out. */
scope.onmessage = (event) => {
  const { id, source } = event.data;
  try {
    scope.postMessage({ id, index: indexDocument(source) });
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
