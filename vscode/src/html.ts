/** What the webview page needs from VS Code: where its files are and what it may load. */
export interface WebviewPage {
  /** The webview URI of the built webview folder (`dist/webview`). */
  base: string;
  /** `webview.cspSource`: the origin VS Code serves local resources from. */
  cspSource: string;
  /** A fresh random value for each page; only scripts carrying it run. */
  nonce: string;
}

/**
 * The built `index.html` made loadable in a webview: a `<base>` so its relative asset paths
 * resolve to the extension's files, a strict Content Security Policy, and the nonce on every
 * script tag. `wasm-unsafe-eval` is for Shiki's WebAssembly regex engine; inline styles are for
 * Mermaid's SVGs and KaTeX.
 */
export function webviewHtml(template: string, page: WebviewPage): string {
  const csp = [
    "default-src 'none'",
    `img-src ${page.cspSource} https: data: blob:`,
    `media-src ${page.cspSource} https: data: blob:`,
    `font-src ${page.cspSource} data:`,
    `style-src ${page.cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${page.nonce}' ${page.cspSource} 'wasm-unsafe-eval'`,
    `worker-src ${page.cspSource} blob:`,
    `connect-src ${page.cspSource}`,
  ].join("; ");
  const head =
    `<base href="${page.base.replace(/\/?$/, "/")}">` +
    `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
  return template
    .replace(/<head>/i, `<head>${head}`)
    .replace(/<script\b(?![^>]*\bnonce=)/gi, `<script nonce="${page.nonce}"`);
}

/** A random nonce for the Content Security Policy. */
export function makeNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
