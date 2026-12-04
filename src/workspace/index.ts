import type { Heading } from "../preview/rehypeHeadings.ts";
import { indexDocument, type DocIndex, type OutLink } from "./indexer.ts";
import { isMarkdown, resolveHref, resolveWiki } from "./paths.ts";
import type { Workspace } from "./workspace.ts";

/** Parses a document's source into its index (in a worker in the browser, directly in tests). */
export type Indexer = (source: string) => Promise<DocIndex>;

export const directIndexer: Indexer = async (source) => indexDocument(source);

/** The index worker, started the usual way (a module worker from its own URL). */
const startWorker = () =>
  new Worker(new URL("./indexWorker.ts", import.meta.url), { type: "module" });

/**
 * An indexer that runs in a Web Worker, so large folders do not block typing. `start` makes
 * the worker, on first use (VS Code starts it differently).
 */
export function workerIndexer(start: () => Worker | Promise<Worker> = startWorker): Indexer {
  let worker: Promise<Worker> | null = null;
  let next = 0;
  const waiting = new Map<number, { resolve: (i: DocIndex) => void; reject: (e: Error) => void }>();
  return (source) => {
    worker ??= Promise.resolve(start()).then((w) => {
      w.onmessage = (e: MessageEvent<{ id: number; index?: DocIndex; error?: string }>) => {
        const job = waiting.get(e.data.id);
        waiting.delete(e.data.id);
        if (e.data.index) job?.resolve(e.data.index);
        else job?.reject(new Error(e.data.error ?? "Indexing failed"));
      };
      return w;
    });
    const id = ++next;
    return new Promise<DocIndex>((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      worker!.then((w) => w.postMessage({ id, source }), reject);
    });
  };
}

/** A link into a file, found in another (or the same) document. */
export interface Backlink {
  /** The document that contains the link. */
  path: string;
  link: OutLink;
}

/**
 * Headings and links of every Markdown file in the workspace, cached by modification time.
 * The open document is indexed from the editor instead of from disk.
 */
export class WorkspaceIndex {
  private readonly docs = new Map<string, { modified: number; index: DocIndex }>();
  private open: { path: string; index: DocIndex } | null = null;
  private syncing: Promise<void> | null = null;
  private again = false;
  private readonly listeners = new Set<() => void>();
  private readonly workspace: Workspace;
  private readonly indexer: Indexer;

  constructor(workspace: Workspace, indexer: Indexer) {
    this.workspace = workspace;
    this.indexer = indexer;
  }

  /** Called when (part of) the index changed. */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  /** The open document's latest headings and links (it may have unsaved changes). */
  setOpen(path: string | null, index: DocIndex | null): void {
    this.open = path && index ? { path, index } : null;
  }

  /** The index of `path`: the open document's live one, or the one read from disk. */
  get(path: string): DocIndex | undefined {
    if (this.open?.path === path) return this.open.index;
    return this.docs.get(path)?.index;
  }

  headingsOf(path: string): Heading[] | undefined {
    return this.get(path)?.headings;
  }

  /** Whether every Markdown file has been indexed at least once. */
  get complete(): boolean {
    return this.workspace.files.filter(isMarkdown).every((f) => this.docs.has(f));
  }

  clear(): void {
    this.docs.clear();
    this.open = null;
    this.emit();
  }

  /** Read and index files that are new or changed; forget deleted ones. */
  sync(): Promise<void> {
    if (this.syncing) {
      this.again = true;
      return this.syncing;
    }
    this.syncing = this.run().finally(() => {
      this.syncing = null;
      if (this.again) {
        this.again = false;
        void this.sync();
      }
    });
    return this.syncing;
  }

  private async run(): Promise<void> {
    const host = this.workspace.host;
    if (!host) return;
    const files = this.workspace.files.filter(isMarkdown);
    const keep = new Set(files);
    let changed = false;
    for (const path of this.docs.keys()) {
      if (!keep.has(path)) {
        this.docs.delete(path);
        changed = true;
      }
    }
    let batch = 0;
    for (const path of files) {
      if (this.workspace.host !== host) return;
      const stat = await host.stat(path).catch(() => null);
      if (!stat) continue;
      if (this.docs.get(path)?.modified === stat.modified) continue;
      try {
        const index = await this.indexer(await host.read(path));
        this.docs.set(path, { modified: stat.modified, index });
        changed = true;
      } catch {
        /* unreadable file: skip it */
      }
      // Let listeners update every few files on a first scan of a big folder.
      if (changed && ++batch % 25 === 0) this.emit();
    }
    if (changed) this.emit();
  }

  /** Every link in the workspace that points at `path` (resolved from its own document). */
  backlinks(path: string): Backlink[] {
    const files = this.workspace.files;
    const out: Backlink[] = [];
    const paths = new Set([...this.docs.keys(), ...(this.open ? [this.open.path] : [])]);
    for (const from of paths) {
      const index = this.get(from);
      if (!index) continue;
      for (const link of index.links) {
        if (resolveLink(link, from, files) === path) out.push({ path: from, link });
      }
    }
    return out.sort((a, b) => a.path.localeCompare(b.path) || a.link.from - b.link.from);
  }
}

/** The workspace file an indexed link points at, or null. */
export function resolveLink(link: OutLink, from: string, files: string[]): string | null {
  if (link.kind === "wiki") return resolveWiki(link.target, files, from).path;
  const resolved = resolveHref(from, link.target);
  if (!resolved) return null;
  const lower = resolved.path.toLowerCase();
  return (
    files.find((f) => f === resolved.path) ?? files.find((f) => f.toLowerCase() === lower) ?? null
  );
}
