import { describe, expect, it } from "vite-plus/test";
import { makeNonce, webviewHtml } from "./html.ts";

const TEMPLATE = `<!doctype html>
<html><head><title>x</title>
<script type="module" crossorigin src="./assets/index.js"></script>
<link rel="stylesheet" href="./assets/index.css">
</head><body></body></html>`;

describe("the webview page", () => {
  const html = webviewHtml(TEMPLATE, {
    base: "https://file+.vscode-resource.vscode-cdn.net/ext/dist/webview",
    cspSource: "https://*.vscode-cdn.net",
    nonce: "n0nce",
  });

  it("points relative assets at the extension's files", () => {
    expect(html).toContain(
      '<head><base href="https://file+.vscode-resource.vscode-cdn.net/ext/dist/webview/">',
    );
  });

  it("only runs scripts with the nonce", () => {
    expect(html).toContain('<script nonce="n0nce" type="module" crossorigin src=');
    expect(html).toMatch(/script-src 'nonce-n0nce' https:\/\/\*\.vscode-cdn\.net;/);
    expect(html).not.toContain("wasm-unsafe-eval");
    expect(html).toContain("default-src 'none'");
  });

  it("lets export read images back from object URLs, and nothing else from elsewhere", () => {
    const connect = /connect-src ([^;"]*)/.exec(html)?.[1];
    expect(connect).toBe("https://*.vscode-cdn.net blob:");
  });

  it("makes a different nonce each time", () => {
    expect(makeNonce()).toMatch(/^[0-9a-f]{32}$/);
    expect(makeNonce()).not.toBe(makeNonce());
  });
});
