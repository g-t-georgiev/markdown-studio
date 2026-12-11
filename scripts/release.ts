/**
 * Release versioning.
 *
 *   bun run release:version 0.7.0   set package.json's version for a release PR
 *   bun scripts/release.ts check v0.7.0   (CI) refuse a tag that does not match or go up
 *   bun scripts/release.ts prerelease 42  (CI) print the pre-release version for run 42
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { latestTag, nextVersionProblem, prereleaseVersion, releaseTagProblem } from "./versions.ts";

const packageUrl = new URL("../package.json", import.meta.url);
const text = readFileSync(packageUrl, "utf8");
const current = (JSON.parse(text) as { version: string }).version;
const tags = execFileSync("git", ["tag", "--list", "v*"], { encoding: "utf8" })
  .split("\n")
  .filter(Boolean);

const [command, value] = process.argv.slice(2);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (command === "set" && value) {
  const problem = nextVersionProblem(value, current, latestTag(tags));
  if (problem) fail(problem);
  // Replace only the version, so the file's formatting stays as it is.
  writeFileSync(packageUrl, text.replace(/("version":\s*")[^"]+(")/, `$1${value}$2`));
  console.log(`Version ${current} → ${value}. Commit it in the release PR, then tag v${value}.`);
} else if (command === "check" && value) {
  const problem = releaseTagProblem(value, current, tags);
  if (problem) fail(problem);
  console.log(`${value} can be released.`);
} else if (command === "prerelease" && value) {
  // Of the last release tag: package.json on dev may already carry an unreleased version.
  console.log(prereleaseVersion(latestTag(tags) ?? current, Number(value)));
} else {
  fail("Usage: bun scripts/release.ts set <x.y.z> | check <vX.Y.Z> | prerelease <run number>");
}
