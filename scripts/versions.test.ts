import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import {
  compareVersions,
  DESKTOP_ID,
  EXTENSION_ID,
  extensionManifest,
  latestTag,
  nextVersionProblem,
  releaseTagProblem,
} from "./versions.ts";

describe("versions", () => {
  it("compares numerically", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("0.6.1", "0.7.0")).toBeLessThan(0);
    expect(() => compareVersions("1.0", "1.0.0")).toThrow();
  });

  it("finds the latest release tag", () => {
    expect(latestTag(["v0.4.0", "v0.10.0", "v0.6.1", "nightly", "v1.0.0-rc.1"])).toBe("0.10.0");
    expect(latestTag([])).toBeNull();
  });

  it("only accepts a higher next version", () => {
    expect(nextVersionProblem("0.7.0", "0.6.1", "0.6.1")).toBeNull();
    expect(nextVersionProblem("0.6.1", "0.6.1", "0.6.1")).toMatch(/not higher than the current/);
    expect(nextVersionProblem("0.6.2", "0.6.0", "0.6.5")).toMatch(/last release v0.6.5/);
    expect(nextVersionProblem("0.7", "0.6.1", null)).toMatch(/not a version/);
  });

  it("only releases a tag that matches the package and goes up", () => {
    expect(releaseTagProblem("v0.7.0", "0.7.0", ["v0.6.1", "v0.7.0"])).toBeNull();
    expect(releaseTagProblem("v0.7.0", "0.6.1", ["v0.6.1"])).toMatch(/does not match/);
    expect(releaseTagProblem("v0.6.0", "0.6.0", ["v0.6.1"])).toMatch(/not higher/);
  });
});

describe("the extension manifest", () => {
  const template = JSON.parse(
    readFileSync(new URL("../vscode/package.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>;

  it("keeps the extension's identity, so new builds update the installed one", () => {
    expect(`${String(template.publisher)}.${String(template.name)}`).toBe(
      `${EXTENSION_ID.publisher}.${EXTENSION_ID.name}`,
    );
    expect(() => extensionManifest({ ...template, name: "markdown-studio-2" }, "1.0.0")).toThrow(
      /must stay/,
    );
  });

  it("takes the product version", () => {
    const manifest = extensionManifest(template, "0.7.0");
    expect(manifest.version).toBe("0.7.0");
    expect(manifest).not.toHaveProperty("//");
  });
});

describe("the desktop app", () => {
  const config = JSON.parse(
    readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8"),
  ) as { identifier: string; version: string };

  it("keeps its identifier, so new builds update the installed app", () => {
    expect(config.identifier).toBe(DESKTOP_ID);
  });

  it("takes the product version from package.json", () => {
    expect(config.version).toBe("../package.json");
  });
});
