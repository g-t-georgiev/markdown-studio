import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { PLATFORMS } from "../../src/compat/rules.ts";

const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

describe("extension settings", () => {
  it("offers every platform of the analyzer as a target, with its name", () => {
    const items =
      manifest.contributes.configuration.properties["markdownStudio.compatibility.targets"].items;
    expect(items.enum).toEqual(PLATFORMS.map((p) => p.id));
    expect(items.enumDescriptions).toEqual(PLATFORMS.map((p) => p.name));
  });
});
