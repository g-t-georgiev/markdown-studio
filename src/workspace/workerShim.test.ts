import { describe, expect, it } from "vite-plus/test";
import "./workerShim.ts";

describe("worker shim", () => {
  it("decodes named character references like the DOM does", () => {
    const el = (globalThis as unknown as { document: Document }).document.createElement("i");
    el.innerHTML = "&copy;";
    expect(el.textContent).toBe("©");
    el.innerHTML = "&notarealentity;";
    expect(el.textContent).toBe("&notarealentity;");
  });
});
