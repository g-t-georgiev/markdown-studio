import type { WorkspaceHost, WorkspaceListing } from "./host.ts";

const EMPTY: WorkspaceListing = { files: [], folders: [], truncated: false };

/** The open folder (if any) and its latest listing. */
export class Workspace {
  private hostValue: WorkspaceHost | null = null;
  private listingValue: WorkspaceListing = EMPTY;
  private listedValue = false;
  private fileSet = new Set<string>();
  private lowerSet = new Set<string>();
  private refreshing: Promise<void> | null = null;
  private readonly listeners = new Set<() => void>();

  get host(): WorkspaceHost | null {
    return this.hostValue;
  }

  get listing(): WorkspaceListing {
    return this.listingValue;
  }

  /**
   * Whether the open folder's listing has arrived. Until then `files` is empty, and checking
   * links against it would report every target as missing.
   */
  get listed(): boolean {
    return this.listedValue;
  }

  get files(): string[] {
    return this.listingValue.files;
  }

  get folders(): string[] {
    return this.listingValue.folders;
  }

  /** Whether `path` is a file in the folder (case-insensitive, as on Windows and macOS). */
  has(path: string): boolean {
    return this.fileSet.has(path) || this.lowerSet.has(path.toLowerCase());
  }

  /** The path as it is spelled on disk, for a case-insensitive match. */
  actual(path: string): string | null {
    if (this.fileSet.has(path)) return path;
    const lower = path.toLowerCase();
    return this.files.find((f) => f.toLowerCase() === lower) ?? null;
  }

  hasFolder(path: string): boolean {
    return !path || this.listingValue.folders.includes(path);
  }

  /** Called after every listing change (open, close, refresh). */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  async open(host: WorkspaceHost): Promise<void> {
    this.hostValue = host;
    this.set(EMPTY, false);
    await this.refresh();
  }

  close(): void {
    this.hostValue = null;
    this.set(EMPTY, false);
  }

  /** List the folder again; concurrent calls share one scan. */
  refresh(): Promise<void> {
    const host = this.hostValue;
    if (!host) return Promise.resolve();
    this.refreshing ??= host
      .list()
      .then((listing) => {
        if (this.hostValue === host) this.set(listing, true);
      })
      .finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  private set(listing: WorkspaceListing, listed: boolean): void {
    this.listingValue = listing;
    this.listedValue = listed;
    this.fileSet = new Set(listing.files);
    this.lowerSet = new Set(listing.files.map((f) => f.toLowerCase()));
    for (const fn of this.listeners) fn();
  }
}
