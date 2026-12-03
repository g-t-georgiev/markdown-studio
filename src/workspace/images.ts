import type { WorkspaceHost } from "./host.ts";

/**
 * Object URLs for images read from the workspace, so the preview can show relative images.
 * Cached per path (re-renders while typing reuse them) and checked for changes on refresh.
 */
export class ImageUrls {
  private readonly urls = new Map<string, { url: string; modified: number }>();
  private readonly loading = new Map<string, Promise<string | undefined>>();
  private host: WorkspaceHost | null = null;

  setHost(host: WorkspaceHost | null): void {
    if (host === this.host) return;
    this.host = host;
    this.clear();
  }

  /** The URL if it is already loaded. */
  cached(path: string): string | undefined {
    return this.urls.get(path)?.url;
  }

  load(path: string): Promise<string | undefined> {
    const hit = this.urls.get(path);
    if (hit) return Promise.resolve(hit.url);
    const host = this.host;
    if (!host) return Promise.resolve(undefined);
    let pending = this.loading.get(path);
    if (!pending) {
      pending = (async () => {
        try {
          const [blob, stat] = await Promise.all([host.readBlob(path), host.stat(path)]);
          if (host !== this.host) return undefined;
          const url = URL.createObjectURL(blob);
          this.urls.set(path, { url, modified: stat?.modified ?? 0 });
          return url;
        } catch {
          return undefined;
        } finally {
          this.loading.delete(path);
        }
      })();
      this.loading.set(path, pending);
    }
    return pending;
  }

  /** Forget images that changed or disappeared. Resolves to true if any did. */
  async revalidate(): Promise<boolean> {
    const host = this.host;
    if (!host) return false;
    let changed = false;
    for (const [path, entry] of this.urls) {
      const stat = await host.stat(path).catch(() => null);
      if (stat?.modified === entry.modified) continue;
      URL.revokeObjectURL(entry.url);
      this.urls.delete(path);
      changed = true;
    }
    return changed;
  }

  clear(): void {
    for (const { url } of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
    this.loading.clear();
  }
}
