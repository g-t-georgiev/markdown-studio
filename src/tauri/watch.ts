/**
 * Watching the open folder in the desktop app, so the tree, the index, links and images
 * follow changes made by other programs (the browser can only look again on focus).
 */
import { SKIPPED_FOLDER } from "../workspace/host.ts";
import { relativeParts } from "./fsAccess.ts";

/**
 * Whether a change to `paths` matters to the folder at `root`: at least one of them is inside
 * it and not in a folder the listing skips (`.git`, `node_modules`, hidden folders).
 */
export function relevantChange(root: string, paths: string[]): boolean {
  return paths.some((path) => {
    const parts = relativeParts(root, path);
    return parts !== null && !parts.slice(0, -1).some((name) => SKIPPED_FOLDER.test(name));
  });
}

/** Call `changed` (debounced) when files in `root` change; resolves to a function that stops. */
export async function watchFolder(root: string, changed: () => void): Promise<() => void> {
  const { watch } = await import("@tauri-apps/plugin-fs");
  return watch(
    root,
    (event) => {
      if (relevantChange(root, event.paths)) changed();
    },
    { recursive: true, delayMs: 300 },
  );
}
