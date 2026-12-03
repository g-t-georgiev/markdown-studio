/** Pure helpers for pasted and dropped images: names, alt text and the Markdown to insert. */

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/avif": "avif",
  "image/bmp": "bmp",
};

export function imageExtension(type: string): string {
  return EXTENSIONS[type] ?? "png";
}

/** `image-YYYYMMDD-HHMMSS.png` in local time. */
export function imageFileName(type: string, now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}`;
  const time = `${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  return `image-${date}-${time}.${imageExtension(type)}`;
}

/** Clipboard images arrive as "image.png"; treat that (and empty names) as unnamed. */
export function isGenericName(name: string): boolean {
  return !name || /^image\.(png|jpe?g|gif|webp|bmp)$/i.test(name);
}

/** Alt text from a file name: no extension, separators as spaces. Unnamed images get "image". */
export function altText(name: string): string {
  if (isGenericName(name) || /^image-\d{8}-\d{6}\./.test(name)) return "image";
  return name
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/[[\]\\]/g, "")
    .trim();
}

/** A link destination that survives spaces and parentheses. */
export function destination(path: string): string {
  return /[\s()<>]/.test(path) ? `<${path.replace(/[<>]/g, encodeURIComponent)}>` : path;
}

/** `![alt](path)` for an image saved next to the document. */
export function imageMarkdown(alt: string, path: string): string {
  return `![${alt}](${destination(path)})`;
}

/** The next free `image-N` reference label in `source`. */
export function nextImageLabel(source: string): string {
  let max = 0;
  for (const m of source.matchAll(/^\[image-(\d+)\]:/gim)) max = Math.max(max, Number(m[1]));
  return `image-${max + 1}`;
}

/**
 * Embed an image without a file: `![alt][image-N]` at the cursor and the data URI as a
 * reference definition at the end, so the base64 text stays out of the way.
 */
export function embedImage(
  source: string,
  from: number,
  to: number,
  alt: string,
  dataUrl: string,
): { changes: TextChange[]; cursor: number } {
  const label = nextImageLabel(source);
  const inline = `![${alt}][${label}]`;
  const end = source.length;
  const sep = !source ? "" : source.endsWith("\n\n") ? "" : source.endsWith("\n") ? "\n" : "\n\n";
  return {
    changes: [
      { from, to, insert: inline },
      { from: end, to: end, insert: `${sep}[${label}]: ${dataUrl}\n` },
    ],
    cursor: from + inline.length,
  };
}
