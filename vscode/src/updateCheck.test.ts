import { describe, expect, it } from "vite-plus/test";
import {
  CHECK_INTERVAL_MS,
  checkDue,
  noteInstalled,
  parseRelease,
  shouldOffer,
} from "./updateCheck.ts";

const release = {
  tag_name: "v0.8.0",
  html_url: "https://github.com/o/r/releases/tag/v0.8.0",
  assets: [
    { name: "notes.txt", browser_download_url: "https://x/notes.txt" },
    { name: "markdown-studio-0.8.0.vsix", browser_download_url: "https://x/m.vsix" },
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

  it("checks once a day", () => {
    expect(checkDue({}, 5)).toBe(true);
    expect(checkDue({ lastCheck: 0 }, CHECK_INTERVAL_MS - 1)).toBe(false);
    expect(checkDue({ lastCheck: 0 }, CHECK_INTERVAL_MS)).toBe(true);
  });
});
