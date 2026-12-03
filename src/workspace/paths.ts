/**
 * Workspace paths: relative to the opened folder, with `/` separators and no leading `/`.
 * Pure functions, shared by the file tree, link following, completion and validation.
 */

export const MARKDOWN_FILE = /\.(md|markdown|mdx|mdown|mkd)$/i;
export const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i;

/** A URL with a scheme (`https:`, `mailto:`, `data:`) or protocol-relative (`//host`). */
export const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

export const isMarkdown = (path: string): boolean => MARKDOWN_FILE.test(path);
export const isImage = (path: string): boolean => IMAGE_FILE.test(path);

export function dirname(path: string): string {
  const at = path.lastIndexOf("/");
  return at === -1 ? "" : path.slice(0, at);
}

export function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** The file name without its extension. */
export function stem(path: string): string {
  const name = basename(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/**
 * Collapse `.`, `..` and repeated slashes. Returns null when the path climbs above the
 * workspace root, since nothing outside the folder can be read.
 */
export function normalize(path: string): string | null {
  const out: string[] = [];
  for (const part of path.replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join("/");
}

export function join(...parts: string[]): string | null {
  return normalize(parts.filter(Boolean).join("/"));
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export interface ResolvedHref {
  /** Workspace path of the target file. */
  path: string;
  /** The `#fragment`, decoded, or null if there is none. */
  anchor: string | null;
}

/**
 * Resolve a link destination written in `fromDoc`. `/x` is relative to the workspace root,
 * anything else to the document's folder; `#x` alone points at the document itself.
 * Returns null for external URLs and paths that leave the workspace.
 */
export function resolveHref(fromDoc: string, href: string): ResolvedHref | null {
  let dest = href.trim();
  if (dest.startsWith("<") && dest.endsWith(">")) dest = dest.slice(1, -1);
  if (!dest || EXTERNAL.test(dest)) return null;
  const hash = dest.indexOf("#");
  const anchor = hash === -1 ? null : decode(dest.slice(hash + 1));
  const pathPart = (hash === -1 ? dest : dest.slice(0, hash)).replace(/\?.*$/, "");
  if (!pathPart) return { path: fromDoc, anchor };
  const raw = decode(pathPart);
  const path = raw.startsWith("/") ? normalize(raw) : join(dirname(fromDoc), raw);
  return path ? { path, anchor } : null;
}

/** The relative path from `fromDoc`'s folder to `target`, as it would be written in a link. */
export function relativePath(fromDoc: string, target: string): string {
  const from = dirname(fromDoc).split("/").filter(Boolean);
  const to = target.split("/");
  let common = 0;
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++;
  return [...from.slice(common).map(() => ".."), ...to.slice(common)].join("/");
}

/** A path made safe for a Markdown link destination (spaces and parentheses escaped). */
export function hrefFor(path: string): string {
  return path.replace(/[ ()<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export interface WikiResolution {
  /** The file the link opens, or null if nothing matches. */
  path: string | null;
  /** Every match, when the name fits more than one file. */
  candidates: string[];
}

/**
 * Resolve `[[target]]` like Obsidian: an exact path from the root, then a path relative to
 * the document, then any file with that name (case-insensitive), preferring the document's
 * own folder and then the shortest path. Names without an extension mean Markdown files.
 */
export function resolveWiki(target: string, files: string[], fromDoc = ""): WikiResolution {
  const page = target.trim().replace(/^\/+/, "");
  if (!page) return { path: null, candidates: [] };
  const hasExt = /\.[a-z0-9]+$/i.test(basename(page));
  const wanted = (hasExt ? page : `${page}.md`).toLowerCase();
  const lower = new Map<string, string>();
  for (const f of files) if (!lower.has(f.toLowerCase())) lower.set(f.toLowerCase(), f);
  const markdownVariant = (base: string): string | undefined => {
    if (hasExt) return lower.get(base);
    for (const ext of [".md", ".markdown", ".mdx"]) {
      const hit = lower.get(base.replace(/\.md$/, ext));
      if (hit) return hit;
    }
    return undefined;
  };

  const exact = markdownVariant(normalize(wanted) ?? wanted);
  if (exact) return { path: exact, candidates: [exact] };
  const relative = join(dirname(fromDoc), wanted);
  const near = relative ? markdownVariant(relative.toLowerCase()) : undefined;
  if (near) return { path: near, candidates: [near] };

  const suffix = `/${wanted.replace(/\.md$/, "")}`;
  const matches = files.filter((f) => {
    const l = f.toLowerCase();
    const bare = hasExt ? l : l.replace(MARKDOWN_FILE, "");
    return (hasExt || isMarkdown(f)) && `/${bare}`.endsWith(hasExt ? `/${wanted}` : suffix);
  });
  if (!matches.length) return { path: null, candidates: [] };
  const folder = dirname(fromDoc);
  const depth = (p: string) => p.split("/").length;
  const best = [...matches].sort(
    (a, b) =>
      Number(dirname(b) === folder) - Number(dirname(a) === folder) ||
      depth(a) - depth(b) ||
      a.localeCompare(b),
  )[0];
  return { path: best, candidates: matches };
}

/** The shortest `[[target]]` that resolves to `path` from anywhere: the name if unique. */
export function wikiTarget(path: string, files: string[]): string {
  const name = isMarkdown(path) ? stem(path) : basename(path);
  const same = files.filter((f) =>
    isMarkdown(path)
      ? isMarkdown(f) && stem(f).toLowerCase() === name.toLowerCase()
      : basename(f).toLowerCase() === name.toLowerCase(),
  );
  if (same.length <= 1) return name;
  return isMarkdown(path) ? path.replace(MARKDOWN_FILE, "") : path;
}

/** Sort paths folder by folder, folders before files, case-insensitively. */
export function comparePaths(a: string, b: string): number {
  const pa = a.split("/");
  const pb = b.split("/");
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    if (pa[i] === pb[i]) continue;
    const aIsDir = i < pa.length - 1;
    const bIsDir = i < pb.length - 1;
    if (aIsDir !== bIsDir) return aIsDir ? -1 : 1;
    return pa[i].localeCompare(pb[i], undefined, { sensitivity: "base", numeric: true });
  }
  return pa.length - pb.length;
}
