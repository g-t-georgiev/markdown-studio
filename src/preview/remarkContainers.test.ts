import { describe, expect, it } from "vite-plus/test";
import { normalizeContainerFences } from "./remarkContainers.ts";
import { slugify } from "./remarkInline.ts";

describe("normalizeContainerFences", () => {
  it("rewrites the space form into directive syntax", () => {
    expect(normalizeContainerFences("::: tip Nice [one]\nx\n:::")).toBe(
      ":::tip[Nice \\[one\\]]\nx\n:::",
    );
    expect(normalizeContainerFences("  :::: details")).toBe("  ::::details");
  });

  it("preserves the line count", () => {
    const src = "a\n::: warning T\nb\n:::\nc";
    expect(normalizeContainerFences(src).split("\n")).toHaveLength(src.split("\n").length);
  });

  it("leaves text without fences untouched", () => {
    const src = "no containers: here";
    expect(normalizeContainerFences(src)).toBe(src);
  });
});

describe("slugify", () => {
  it("matches github-slugger for typical headings", () => {
    expect(slugify("Hello, World!")).toBe("hello-world");
    expect(slugify(" Two  spaces ")).toBe("two--spaces");
    expect(slugify("Ünïcode heading_1")).toBe("ünïcode-heading_1");
  });
});
