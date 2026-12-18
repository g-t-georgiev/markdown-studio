/**
 * Builds the GitHub Pages site: one web-app build per active branch, plus a landing page.
 *
 *   _site/index.html                  landing page (pages/index.html), which reads branches.json
 *   _site/branches.json               every branch with its latest commit and its build
 *   _site/branch/<slug>/              that branch's build of the web app (`feat/x` -> `feat-x`)
 *   _site/branch/<slug>/build.json    what that build was made from
 *
 * Every active branch (origin/*) is checked out into its own worktree, installed and built
 * with a relative base, so the site always matches the repository: deleted branches drop
 * out, and nothing is committed to git. A branch whose build fails is listed without a build
 * and with the failure.
 *
 * The paths stay the ones the old gh-pages branch served: each build is an installable PWA
 * whose scope (and so its service worker's cache names) is its folder.
 *
 * Builds are cached by commit in PAGES_CACHE_DIR (`<sha>/site/` plus `<sha>/build.json`): a
 * branch whose commit and toolchain match a cached build reuses it instead of building again
 * (see `cacheKey`). Only successful builds are stored, and entries for commits no branch
 * points at any more are pruned after every run.
 *
 * Run from the repository root with all branches fetched:  bun run pages:build
 * Environment: SITE_DIR (default _site), MAX_BRANCHES (default 30),
 *              PAGES_CACHE_DIR (default .pages-cache; PAGES_CACHE=0 builds everything),
 *              GITHUB_REPOSITORY (owner/name, for the landing page's links),
 *              PAGES_LOCAL=1 to preview locally: lists local branches and builds the
 *              checked-out branch from the working tree, uncommitted changes included.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = process.cwd();
const SITE = path.resolve(ROOT, process.env.SITE_DIR ?? "_site");
const WORK = path.resolve(ROOT, ".pages-work");
const MAX_BRANCHES = Number(process.env.MAX_BRANCHES ?? 30);
const REPOSITORY = process.env.GITHUB_REPOSITORY ?? repositoryFromRemote();
const LOCAL = process.env.PAGES_LOCAL === "1";
const CACHE =
  process.env.PAGES_CACHE === "0"
    ? null
    : path.resolve(ROOT, process.env.PAGES_CACHE_DIR ?? ".pages-cache");

/** Refs under origin/ that are not branches to preview. */
const NOT_BRANCHES = new Set(["HEAD", "origin", "gh-pages"]);

/** The long-lived branches, listed first in this order. */
export const LONG_LIVED_BRANCHES = ["main", "dev"] as const;

/** The site is deployed from main, the release branch; its build must succeed. */
const RELEASE_BRANCH = "main";

/** What `branch/<slug>/build.json` says, and the landing page reads from branches.json. */
export interface BuildInfo {
  branch: string;
  sha: string;
  /** The Actions run that built it (empty outside Actions). */
  run: string;
  builtAt: string;
}

/** One entry of branches.json (the format the landing page reads). */
export interface Branch {
  name: string;
  sha: string;
  date: string;
  author: string;
  subject: string;
  /** Where the build is served, relative to the site root. */
  path: string;
  /** The build on the site, or null when the branch failed to build. */
  build: BuildInfo | null;
  /** The end of the build's output when it failed. */
  error?: string;
  /** How the build got onto the site this run. */
  source?: "built" | "cached";
}

export interface BranchesJson {
  repo: string;
  generatedAt: string;
  branches: Branch[];
}

/**
 * What a branch build depends on besides the files of its commit. The web build takes its
 * version from package.json, not from tags, so the commit fixes it; a new Bun can still
 * produce different output. Bump `format` when the stored layout or the build recipe in
 * this script changes.
 */
export interface CacheKey {
  format: number;
  sha: string;
  /** The Bun version that ran the build. */
  bun: string;
}

export const CACHE_FORMAT = 1;

export function cacheKey(sha: string, bun: string): CacheKey {
  return { format: CACHE_FORMAT, sha, bun };
}

/** Whether a stored build (its build.json, or null when missing or unreadable) matches. */
export function isCacheHit(stored: unknown, wanted: CacheKey): boolean {
  if (!stored || typeof stored !== "object") return false;
  const s = stored as Partial<CacheKey>;
  return s.format === wanted.format && s.sha === wanted.sha && s.bun === wanted.bun;
}

/**
 * Whether a branch may use the cache at all. The working tree of a local preview has no
 * commit that describes it (uncommitted changes are built too), so it is always built and
 * never stored.
 */
export function usesCache(options: { inPlace: boolean; cacheEnabled: boolean }): boolean {
  return options.cacheEnabled && !options.inPlace;
}

/**
 * The cache entries to delete after a run: every entry that is not the commit of a branch on
 * the site, including half-written `.tmp-*` entries left by a cancelled run.
 */
export function staleCacheEntries(
  entries: readonly string[],
  liveShas: Iterable<string>,
): string[] {
  const live = new Set(liveShas);
  return entries.filter((entry) => !live.has(entry));
}

/** A path segment for the branch: `feature/x` -> `feature-x`, as the gh-pages branch had it. */
export function branchSlug(name: string): string {
  return name.replaceAll("/", "-");
}

/** Where a branch's build is served, relative to the site root. */
export function branchPath(name: string): string {
  return `branch/${branchSlug(name)}/`;
}

function branchRank(name: string): number {
  const index = (LONG_LIVED_BRANCHES as readonly string[]).indexOf(name);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

/** The branches to put on the site, from `for-each-ref` lines (fields split by \x1f). */
export function parseBranches(output: string, max = MAX_BRANCHES): Branch[] {
  const branches = output
    .split("\n")
    .filter(Boolean)
    .map((line): Branch => {
      const [ref, sha, date, author, subject] = line.split("\u001f");
      const name = ref.replace(/^origin\//, "");
      return { name, sha, date, author, subject, path: branchPath(name), build: null };
    })
    .filter((b) => !NOT_BRANCHES.has(b.name));
  branches.sort((a, b) => branchRank(a.name) - branchRank(b.name) || b.date.localeCompare(a.date));
  return branches.slice(0, max);
}

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
}

function repositoryFromRemote(): string {
  try {
    const url = git("remote", "get-url", "origin");
    return /github\.com[:/](.+?)(?:\.git)?$/.exec(url)?.[1] ?? "";
  } catch {
    return "";
  }
}

function listBranches(): Branch[] {
  const sep = "\u001f";
  return parseBranches(
    git(
      "for-each-ref",
      `--format=%(refname:short)${sep}%(objectname)${sep}%(committerdate:iso-strict)${sep}%(authorname)${sep}%(subject)`,
      LOCAL ? "refs/heads" : "refs/remotes/origin",
    ),
  );
}

function run(cmd: string, args: string[], cwd: string) {
  execFileSync(cmd, args, {
    cwd,
    stdio: "pipe",
    encoding: "utf8",
    env: process.env,
    maxBuffer: 64 * 1024 * 1024,
  });
}

function currentBranch(): string | null {
  try {
    return git("symbolic-ref", "--short", "HEAD");
  } catch {
    return null;
  }
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** The build's description, written next to it on the site. */
function writeBuildInfo(branch: Branch, info: BuildInfo) {
  fs.writeFileSync(
    path.join(SITE, branch.path, "build.json"),
    JSON.stringify(info, null, 2) + "\n",
  );
}

/** Copies a cached build onto the site when it matches; null when it has to be built. */
function reuseCached(branch: Branch, key: CacheKey): BuildInfo | null {
  if (!CACHE) return null;
  const entry = path.join(CACHE, branch.sha);
  const stored = readJson(path.join(entry, "build.json"));
  if (!isCacheHit(stored, key)) return null;
  if (!fs.existsSync(path.join(entry, "site", "index.html"))) return null;
  fs.cpSync(path.join(entry, "site"), path.join(SITE, branch.path), { recursive: true });
  // The stored entry also records when and by which run it was built.
  const { run = "", builtAt = "" } = stored as Partial<BuildInfo>;
  return { branch: branch.name, sha: branch.sha, run, builtAt };
}

/** Stores a successful build; written aside and renamed, so a cancelled run leaves no half entry. */
function storeCached(branch: Branch, key: CacheKey, info: BuildInfo, dist: string) {
  if (!CACHE) return;
  const entry = path.join(CACHE, branch.sha);
  const tmp = path.join(CACHE, `.tmp-${branch.sha}-${process.pid}`);
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.cpSync(dist, path.join(tmp, "site"), { recursive: true });
    const stored = { ...key, run: info.run, builtAt: info.builtAt };
    fs.writeFileSync(path.join(tmp, "build.json"), JSON.stringify(stored, null, 2));
    fs.rmSync(entry, { recursive: true, force: true });
    fs.renameSync(tmp, entry);
  } catch (error) {
    // A cache that cannot be written only costs a rebuild next time.
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`  (not cached: ${(error as Error).message})`);
  }
}

function pruneCache(branches: Branch[]) {
  if (!CACHE || !fs.existsSync(CACHE)) return;
  const stale = staleCacheEntries(
    fs.readdirSync(CACHE),
    branches.filter((b) => b.build && b.source).map((b) => b.sha),
  );
  for (const entry of stale) fs.rmSync(path.join(CACHE, entry), { recursive: true, force: true });
  if (stale.length) console.log(`Pruned ${stale.length} cached build(s).`);
}

function buildBranch(branch: Branch): Branch {
  // Local preview: the checked-out branch is built as it is on disk.
  const inPlace = LOCAL && branch.name === currentBranch();
  const cached = usesCache({ inPlace, cacheEnabled: CACHE !== null });
  const key = cached ? cacheKey(branch.sha, process.versions.bun ?? "unknown") : null;
  const reused = key && reuseCached(branch, key);
  if (reused) {
    writeBuildInfo(branch, reused);
    console.log(`  reused ${branch.name} (${branch.sha.slice(0, 7)})`);
    return { ...branch, build: reused, source: "cached" };
  }
  const dir = inPlace ? ROOT : path.join(WORK, branchSlug(branch.name));
  if (!inPlace) fs.rmSync(dir, { recursive: true, force: true });
  try {
    if (!inPlace) {
      git("worktree", "add", "--force", "--detach", dir, branch.sha);
      run("bun", ["install", "--frozen-lockfile"], dir);
    }
    // build:web with a relative base, so the build works under any path. `tsc -b` builds the
    // referenced projects first; on a branch with one plain tsconfig it is a plain check.
    run("bun", ["x", "tsc", "-b"], dir);
    run("bun", ["x", "vp", "build", "--base", "./"], dir);
    const dist = path.join(dir, "dist");
    if (!fs.existsSync(path.join(dist, "index.html"))) throw new Error("no dist/index.html");
    fs.cpSync(dist, path.join(SITE, branch.path), { recursive: true });
    const info: BuildInfo = {
      branch: branch.name,
      sha: branch.sha,
      run: process.env.GITHUB_RUN_ID ?? "",
      builtAt: new Date().toISOString(),
    };
    writeBuildInfo(branch, info);
    // Only a build that succeeded reaches this point, so a failure is never cached.
    if (key) storeCached(branch, key, info, dist);
    console.log(
      `  built ${branch.name} (${branch.sha.slice(0, 7)})${inPlace ? " from the working tree" : ""}`,
    );
    return { ...branch, build: info, source: "built" };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; message: string };
    const output = [err.stdout, err.stderr].filter(Boolean).join("\n") || err.message;
    const detail = output.trim().split("\n").slice(-5).join("\n");
    console.log(`  FAILED ${branch.name}\n${detail}`);
    return { ...branch, build: null, error: detail };
  } finally {
    if (!inPlace) {
      try {
        git("worktree", "remove", "--force", dir);
      } catch {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }
}

/** branches.json: the landing page's data, without the per-run `source`. */
export function branchesJson(
  branches: readonly Branch[],
  repo: string,
  generatedAt: string,
): BranchesJson {
  return { repo, generatedAt, branches: branches.map(({ source: _source, ...b }) => b) };
}

function main() {
  fs.rmSync(SITE, { recursive: true, force: true });
  fs.mkdirSync(SITE, { recursive: true });
  fs.mkdirSync(WORK, { recursive: true });

  const branches = listBranches();
  console.log(`Building ${branches.length} branch(es) into ${path.relative(ROOT, SITE)}/`);
  const built = branches.map(buildBranch);
  fs.rmSync(WORK, { recursive: true, force: true });
  pruneCache(built);
  try {
    git("worktree", "prune");
  } catch {
    // Nothing to prune.
  }

  // The landing page comes from the branch this runs on (main in the workflow).
  fs.copyFileSync(path.join(ROOT, "pages", "index.html"), path.join(SITE, "index.html"));
  const generatedAt = new Date().toISOString();
  fs.writeFileSync(
    path.join(SITE, "branches.json"),
    JSON.stringify(branchesJson(built, REPOSITORY, generatedAt), null, 2) + "\n",
  );
  // No .nojekyll: Pages serves the uploaded artifact as it is (Jekyll only runs when a site
  // is published from a branch), and upload-pages-artifact leaves out dotfiles.

  const failed = built.filter((b) => !b.build);
  const reused = built.filter((b) => b.source === "cached");
  console.log(
    `Done: ${built.length - failed.length - reused.length} built, ${reused.length} reused, ${failed.length} failed.`,
  );
  // The release branch must build; other branches may fail without blocking the site.
  if (built.some((b) => b.name === RELEASE_BRANCH && !b.build)) process.exit(1);
}

// Run when executed directly (tests import the helpers above).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
