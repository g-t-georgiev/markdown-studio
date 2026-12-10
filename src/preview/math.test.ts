import { describe, expect, it } from "vite-plus/test";
import { mathNow, renderMath } from "./math.ts";

describe("lazy KaTeX", () => {
  it("has nothing synchronously before KaTeX loads", () => {
    expect(mathNow("x_{first}", false)).toBeUndefined();
  });

  it("renders inline and display math once loaded", async () => {
    const inline = await renderMath("a^2", false);
    expect(inline).toMatch(/^<span class="katex">/);
    expect(inline).toContain("katex-mathml");
    const display = await renderMath("b", true);
    expect(display).toMatch(/^<span class="katex-display">/);
  });

  it("answers synchronously after loading, cached or not", async () => {
    await renderMath("c", false);
    expect(mathNow("c", false)).toBe(await renderMath("c", false));
    expect(mathNow("\\frac{1}{2}", true)).toMatch(/^<span class="katex-display">/);
  });

  it("keeps inline and display results apart", async () => {
    expect(await renderMath("d", true)).not.toBe(await renderMath("d", false));
  });

  it("shows a TeX error inline instead of throwing", async () => {
    expect(await renderMath("\\frac{1}", false)).toContain("katex-error");
  });
});
