import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { distributionManifest } from "./distribution.ts";

const source = JSON.parse(
  readFileSync(new URL("../extension/package.json", import.meta.url), "utf8"),
) as Record<string, unknown>;

type Manifest = {
  markdownStudio: { distribution: string };
  contributes: {
    configuration: { properties: Record<string, { default: unknown }> };
    menus: Record<string, { command: string }[] | undefined>;
  };
};
const versionMenu = (m: Manifest) =>
  (m.contributes.menus["extension/context"] ?? []).some(
    (item) => item.command === "markdownStudio.installVersion",
  );
const updateCheck = (m: Manifest) =>
  m.contributes.configuration.properties["markdownStudio.updates.check"]?.default;

describe("the two builds of the extension", () => {
  it("the GitHub build updates itself and lists its releases", () => {
    const manifest = distributionManifest(source, "github") as Manifest;
    expect(manifest.markdownStudio.distribution).toBe("github");
    expect(updateCheck(manifest)).toBe(true);
    expect(versionMenu(manifest)).toBe(true);
  });

  it("the marketplace build leaves updates and versions to VS Code", () => {
    const manifest = distributionManifest(source, "marketplace") as Manifest;
    expect(manifest.markdownStudio.distribution).toBe("marketplace");
    expect(updateCheck(manifest)).toBe(false);
    expect(versionMenu(manifest)).toBe(false);
  });

  it("leaves the source manifest and the identity alone", () => {
    const manifest = distributionManifest(source, "marketplace");
    expect(versionMenu(source as unknown as Manifest)).toBe(true);
    expect(manifest.publisher).toBe(source.publisher);
    expect(manifest.name).toBe(source.name);
  });
});
