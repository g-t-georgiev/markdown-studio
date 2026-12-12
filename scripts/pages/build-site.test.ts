import { describe, expect, it } from "vite-plus/test";
import {
  branchesJson,
  branchPath,
  branchSlug,
  cacheKey,
  CACHE_FORMAT,
  isCacheHit,
  parseBranches,
  staleCacheEntries,
  usesCache,
} from "./build-site.ts";

const line = (ref: string, sha: string, date: string) =>
  [ref, sha, date, "Someone", `subject of ${ref}`].join("\u001f");

describe("pages site build", () => {
  it("keeps the gh-pages branch's paths", () => {
    expect(branchSlug("dev")).toBe("dev");
    expect(branchSlug("feature/compat-analyzer")).toBe("feature-compat-analyzer");
    expect(branchSlug("a/b/c")).toBe("a-b-c");
    expect(branchPath("fix/x")).toBe("branch/fix-x/");
  });

  it("lists main and dev first, then the newest branches, without aliases", () => {
    const branches = parseBranches(
      [
        line("origin/feature/old", "a1", "2026-01-01T00:00:00Z"),
        line("origin/HEAD", "d1", "2026-03-01T00:00:00Z"),
        line("origin/dev", "d1", "2026-03-01T00:00:00Z"),
        line("origin/gh-pages", "g1", "2026-04-01T00:00:00Z"),
        line("origin/fix/new", "b1", "2026-02-01T00:00:00Z"),
        line("origin/main", "m1", "2025-12-01T00:00:00Z"),
      ].join("\n"),
    );
    expect(branches.map((b) => b.name)).toEqual(["main", "dev", "fix/new", "feature/old"]);
    expect(branches[2]).toEqual({
      name: "fix/new",
      sha: "b1",
      date: "2026-02-01T00:00:00Z",
      author: "Someone",
      subject: "subject of origin/fix/new",
      path: "branch/fix-new/",
      build: null,
    });
    const two = line("origin/main", "m1", "x") + "\n" + line("origin/dev", "d1", "x");
    expect(parseBranches(two, 1).map((b) => b.name)).toEqual(["main"]);
  });

  it("matches cached builds by commit, format and Bun version", () => {
    const key = cacheKey("abc", "1.4.4");
    expect(key).toEqual({ format: CACHE_FORMAT, sha: "abc", bun: "1.4.4" });
    // The stored entry also carries run and builtAt, which do not take part.
    expect(isCacheHit({ ...key, run: "1", builtAt: "t" }, key)).toBe(true);
    expect(isCacheHit(cacheKey("abd", "1.4.4"), key)).toBe(false);
    expect(isCacheHit(cacheKey("abc", "1.4.5"), key)).toBe(false);
    expect(isCacheHit({ ...key, format: CACHE_FORMAT + 1 }, key)).toBe(false);
    expect(isCacheHit(null, key)).toBe(false);
    expect(isCacheHit("abc", key)).toBe(false);
  });

  it("never caches a local preview's working tree", () => {
    expect(usesCache({ inPlace: false, cacheEnabled: true })).toBe(true);
    expect(usesCache({ inPlace: true, cacheEnabled: true })).toBe(false);
    expect(usesCache({ inPlace: false, cacheEnabled: false })).toBe(false);
  });

  it("prunes cache entries of commits no branch is at, and half-written ones", () => {
    expect(staleCacheEntries(["a", "b", ".tmp-c-12", "d"], ["a", "d"])).toEqual(["b", ".tmp-c-12"]);
  });

  it("writes branches.json in the landing page's format", () => {
    const build = { branch: "dev", sha: "d1", run: "7", builtAt: "t" };
    const json = branchesJson(
      [
        {
          name: "dev",
          sha: "d1",
          date: "x",
          author: "A",
          subject: "s",
          path: "branch/dev/",
          build,
          source: "cached",
        },
        {
          name: "fix/y",
          sha: "f1",
          date: "x",
          author: "A",
          subject: "s",
          path: "branch/fix-y/",
          build: null,
          error: "boom",
        },
      ],
      "owner/repo",
      "now",
    );
    expect(json).toEqual({
      repo: "owner/repo",
      generatedAt: "now",
      branches: [
        {
          name: "dev",
          sha: "d1",
          date: "x",
          author: "A",
          subject: "s",
          path: "branch/dev/",
          build,
        },
        {
          name: "fix/y",
          sha: "f1",
          date: "x",
          author: "A",
          subject: "s",
          path: "branch/fix-y/",
          build: null,
          error: "boom",
        },
      ],
    });
  });
});
