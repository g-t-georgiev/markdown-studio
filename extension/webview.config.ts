import { fileURLToPath } from "node:url";
import { defineConfig, type ViteUserConfig } from "vite-plus";

type Plugin = NonNullable<ViteUserConfig["plugins"]>[number];
type ModuleInfo = { isEntry: boolean; importers: string[]; importedIds: string[] };
type Chunking = { getModuleInfo(id: string): ModuleInfo | null };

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

/** The package a module belongs to (`@scope/name` or `name`), or null for the app's own code. */
function packageOf(id: string): string | null {
  return /node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/.exec(id)?.[1].replace("\\", "/") ?? null;
}

/** Packages grouped into one lazy chunk each. */
const GROUPS: [name: string, test: RegExp][] = [
  ["shiki", /^(shiki|@shikijs\/|oniguruma-|regex)/],
  ["codemirror-langs", /^(@codemirror\/(lang-|legacy-modes)|@lezer\/)/],
  ["tauri", /^@tauri-apps\//],
  [
    "mermaid",
    /^(mermaid|@mermaid-js\/|d3|dagre|khroma|dompurify|lodash-es|es-toolkit|dayjs|stylis|roughjs|@?chevrotain|langium|@upsetjs\/|@iconify\/|@braintree\/|ts-dedent|marked|uuid|elkjs|cytoscape|cose-base|layout-base)/,
  ],
];

/**
 * Mermaid's layout engines, which only some diagrams use: a module that imports one (directly
 * or not) goes with it, so the rest of Mermaid never loads it.
 */
const LAYOUTS: [name: string, test: RegExp][] = [
  ["mermaid-elk", /^elkjs$/],
  ["mermaid-cytoscape", /^(cytoscape|cose-base|layout-base)/],
];

/** Whether a module is found by walking the import graph from `id` (`next` gives the edges). */
function reaches(
  id: string,
  next: (info: ModuleInfo) => string[],
  found: (id: string, info: ModuleInfo) => boolean,
  ctx: Chunking,
): boolean {
  const seen = new Set([id]);
  const stack = [id];
  while (stack.length > 0) {
    const info = ctx.getModuleInfo(stack.pop()!);
    if (!info) continue;
    for (const other of next(info)) {
      if (seen.has(other)) continue;
      const otherInfo = ctx.getModuleInfo(other);
      if (otherInfo && found(other, otherInfo)) return true;
      seen.add(other);
      stack.push(other);
    }
  }
  return false;
}

/**
 * Names the chunk a lazily loaded module goes to, or null to leave it to Rolldown. A webview
 * reads its files from disk, so hundreds of small chunks buy nothing, and `vsce` warns past 100
 * JavaScript files: the language modes and Mermaid's diagrams go into a few chunks, still
 * loaded only when a document needs them. Whatever the page loads up front (a static import
 * chain from the entry) stays out of every group, so the entry never grows.
 */
function lazyGroups() {
  const initial = new Map<string, boolean>();
  const isInitial = (id: string, ctx: Chunking): boolean => {
    let result = initial.get(id);
    if (result === undefined) {
      const self = ctx.getModuleInfo(id);
      result =
        !!self?.isEntry ||
        reaches(
          id,
          (info) => info.importers,
          (_, info) => info.isEntry,
          ctx,
        );
      initial.set(id, result);
    }
    return result;
  };
  const layoutOf = (id: string, ctx: Chunking): string | undefined =>
    LAYOUTS.find(([, test]) => {
      const uses = (other: string) => test.test(packageOf(other) ?? "");
      return uses(id) || reaches(id, (info) => info.importedIds, uses, ctx);
    })?.[0];
  return (id: string, ctx: Chunking): string | null => {
    const pkg = packageOf(id);
    if (!pkg || isInitial(id, ctx)) return null;
    const group = GROUPS.find(([, test]) => test.test(pkg))?.[0];
    return group === "mermaid" ? (layoutOf(id, ctx) ?? group) : (group ?? null);
  };
}

const SHIKI_LANG = /node_modules[\\/]@shikijs[\\/]langs[\\/]/;

/**
 * Shiki's grammars that other grammars embed (JavaScript, CSS, HTML, Python, …) import only
 * each other: they make one chunk that the rest import, and the rest split by size.
 */
function embeddedGrammars(id: string, ctx: Chunking): string | null {
  return SHIKI_LANG.test(id) && ctx.getModuleInfo(id)?.importers.length
    ? "shiki-langs-common"
    : null;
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
    // build-extension.ts passes the real folder (<out>/unpacked/webview).
    outDir: fileURLToPath(new URL("../dist-extension/unpacked/webview", import.meta.url)),
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // ~240 grammars (7.8 MB): a few chunks, so one language doesn't load them all.
            { name: embeddedGrammars, priority: 1 },
            { name: "shiki-langs", test: SHIKI_LANG, maxSize: 1_500_000 },
            { name: lazyGroups(), includeDependenciesRecursively: false },
          ],
        },
      },
    },
  },
});
