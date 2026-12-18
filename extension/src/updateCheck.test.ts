import { describe, expect, it } from "vite-plus/test";
import {
  CHECK_INTERVAL_MS,
  checkDue,
  distributionOf,
  noteInstalled,
  parseRelease,
  parseReleases,
  shouldOffer,
  versionEntries,
} from "./updateCheck.ts";

const release = {
  tag_name: "v0.8.0",
  html_url: "https://github.com/o/r/releases/tag/v0.8.0",
  assets: [
    { name: "notes.txt", browser_download_url: "https://x/notes.txt" },
    { name: "markdown-studio-editor-0.8.0.vsix", browser_download_url: "https://x/m.vsix" },
  ],
};

describe("update check", () => {
  it("reads a release and its .vsix", () => {
    expect(parseRelease(release)).toEqual({
      version: "0.8.0",
      vsixUrl: "https://x/m.vsix",
      pageUrl: "https://github.com/o/r/releases/tag/v0.8.0",
    });
    expect(parseRelease({ ...release, assets: [] })).toBeNull();
    expect(parseRelease({ ...release, prerelease: true })).toBeNull();
    expect(parseRelease({ ...release, tag_name: "nightly" })).toBeNull();
    expect(parseRelease(null)).toBeNull();
  });

  it("offers only newer versions that were not skipped", () => {
    const state = noteInstalled({}, "0.7.0");
    expect(shouldOffer(state, "0.7.0", "0.8.0")).toBe(true);
    expect(shouldOffer(state, "0.7.0", "0.7.0")).toBe(false);
    expect(shouldOffer(state, "0.7.0", "0.6.9")).toBe(false);
    expect(shouldOffer({ ...state, skipped: ["0.8.0"] }, "0.7.0", "0.8.0")).toBe(false);
    expect(shouldOffer({ ...state, skipped: ["0.8.0"] }, "0.7.0", "0.8.1")).toBe(true);
  });

  it("respects a rollback: does not offer what the user went back from", () => {
    let state = noteInstalled({}, "0.8.0");
    state = noteInstalled(state, "0.7.0"); // installed an older .vsix by hand
    expect(state.highestInstalled).toBe("0.8.0");
    expect(shouldOffer(state, "0.7.0", "0.8.0")).toBe(false);
    expect(shouldOffer(state, "0.7.0", "0.9.0")).toBe(true);
  });

  it("never takes the marketplace build from a release", () => {
    const both = {
      ...release,
      assets: [
        {
          name: "markdown-studio-editor-0.8.0-marketplace.vsix",
          browser_download_url: "https://x/mp.vsix",
        },
        ...release.assets,
      ],
    };
    expect(parseRelease(both)?.vsixUrl).toBe("https://x/m.vsix");
  });

  it("lists every installable release, newest first", () => {
    const at = (tag: string, date: string) => ({
      ...release,
      tag_name: tag,
      published_at: date,
    });
    const list = parseReleases([
      at("v0.7.2", "2026-12-04T10:00:00Z"),
      at("v0.8.1", "2026-12-09T10:00:00Z"),
      { ...at("v0.9.0", "2026-12-10T10:00:00Z"), draft: true },
      { ...at("v0.6.1", "2026-12-03T10:00:00Z"), assets: [] }, // before .vsix files
      at("v0.8.0", "2026-12-08T10:00:00Z"),
    ]);
    expect(list.map((r) => r.version)).toEqual(["0.8.1", "0.8.0", "0.7.2"]);
    expect(list[0]?.date).toBe("2026-12-09T10:00:00Z");
    expect(parseReleases({ message: "rate limited" })).toEqual([]);
  });

  it("marks the latest and the installed version in the picker", () => {
    const list = parseReleases([
      { ...release, tag_name: "v0.8.1", published_at: "2026-12-09T10:00:00Z" },
      { ...release, tag_name: "v0.7.2" },
    ]);
    const entries = versionEntries(list, "0.7.2");
    expect(entries.map((e) => [e.label, e.description, e.installed])).toEqual([
      ["0.8.1", "2026-12-09 · latest", false],
      ["0.7.2", "installed", true],
    ]);
  });

  it("tells a marketplace build from a GitHub one", () => {
    expect(distributionOf({ markdownStudio: { distribution: "marketplace" } })).toBe("marketplace");
    expect(distributionOf({ markdownStudio: { distribution: "github" } })).toBe("github");
    expect(distributionOf({})).toBe("github"); // builds from before the field
  });

  it("checks once a day", () => {
    expect(checkDue({}, 5)).toBe(true);
    expect(checkDue({ lastCheck: 0 }, CHECK_INTERVAL_MS - 1)).toBe(false);
    expect(checkDue({ lastCheck: 0 }, CHECK_INTERVAL_MS)).toBe(true);
  });
});
