import { describe, expect, it } from "vite-plus/test";
import { detectFeatures } from "../compat/detect.ts";
import { supportFor } from "../compat/rules.ts";
import { renderDocument } from "../preview/pipeline.ts";
import {
  altText,
  embedImage,
  imageFileName,
  imageMarkdown,
  isGenericName,
  nextImageLabel,
} from "./images.ts";

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

/** Apply changes like CodeMirror: inserts at the same position keep their given order. */
function apply(source: string, changes: { from: number; to: number; insert: string }[]): string {
  let out = source;
  const ordered = changes.map((c, i) => ({ ...c, i }));
  for (const c of ordered.sort((a, b) => b.from - a.from || b.i - a.i))
    out = out.slice(0, c.from) + c.insert + out.slice(c.to);
  return out;
}

describe("names", () => {
  it("names unnamed images by time and type", () => {
    expect(imageFileName("image/jpeg", new Date(2026, 11, 3, 9, 5, 7))).toBe(
      "image-20261203-090507.jpg",
    );
    expect(imageFileName("image/unknown")).toMatch(/\.png$/);
  });

  it("recognises clipboard names", () => {
    expect(isGenericName("image.png")).toBe(true);
    expect(isGenericName("diagram.png")).toBe(false);
  });

  it("derives alt text from file names", () => {
    expect(altText("team_photo-2024.jpg")).toBe("team photo 2024");
    expect(altText("image.png")).toBe("image");
    expect(altText("image-20261203-090507.png")).toBe("image");
  });

  it("wraps paths with spaces", () => {
    expect(imageMarkdown("a", "my pic.png")).toBe("![a](<my pic.png>)");
    expect(imageMarkdown("a", "pic.png")).toBe("![a](pic.png)");
  });
});

describe("embedding", () => {
  it("numbers labels after existing ones", () => {
    expect(nextImageLabel("text")).toBe("image-1");
    expect(nextImageLabel("[image-2]: data:x\n[Image-7]: data:y")).toBe("image-8");
  });

  it("puts a reference at the cursor and the data at the end", () => {
    const source = "Intro\n\nMore text";
    const { changes, cursor } = embedImage(source, 6, 6, "image", PIXEL);
    const out = apply(source, changes);
    expect(out).toBe(`Intro\n![image][image-1]\nMore text\n\n[image-1]: ${PIXEL}\n`);
    expect(out.slice(0, cursor)).toBe("Intro\n![image][image-1]");
    expect(renderDocument(out).html).toContain(`<img src="${PIXEL}" alt="image"`);
  });

  it("previews data images but still strips data: links", () => {
    const html = renderDocument(`[x](data:text/html,hi) <a href="data:text/html,hi">y</a>`).html;
    expect(html).not.toContain("data:");
  });

  it("works at the very end of the document", () => {
    const { changes } = embedImage("Text", 4, 4, "pic", PIXEL);
    expect(apply("Text", changes)).toBe(`Text![pic][image-1]\n\n[image-1]: ${PIXEL}\n`);
  });

  it("is reported by the analyzer as stripped on GitHub and GitLab", () => {
    const hits = detectFeatures(`![a][i]\n\n[i]: ${PIXEL}\n\n<img src="${PIXEL}">`);
    expect(hits.filter((h) => h.feature === "image-data-uri")).toHaveLength(2);
    expect(supportFor("github", "image-data-uri").level).toBe("no");
    expect(supportFor("gitlab", "image-data-uri").level).toBe("no");
    expect(supportFor("obsidian", "image-data-uri").level).toBe("yes");
  });
});
