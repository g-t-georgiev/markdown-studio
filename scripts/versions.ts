/**
 * Product versions and the extension's identity. Pure, so the rules are unit tested; the
 * release and packaging scripts call these.
 */

/** The extension's identity in VS Code. Changing it makes a new extension, not an update. */
export const EXTENSION_ID = { publisher: "g-t-georgiev", name: "markdown-studio" } as const;
/**
 * The desktop app's identifier (tauri.conf.json): installers, file associations, its data
 * folder and the updater key on it, so changing it would install a second app.
 */
export const DESKTOP_ID = "io.github.g-t-georgiev.markdown-studio";

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/** `x.y.z` with plain numbers: what VS Code, the Marketplace and Open VSX accept. */
export function parseVersion(version: string): [number, number, number] | null {
  const m = SEMVER.exec(version.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Negative if a < b, 0 if equal, positive if a > b. Throws on an invalid version. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) throw new Error(`Not a version: ${pa ? b : a}`);
  return pa[0] - pb[0] || pa[1] - pb[1] || pa[2] - pb[2];
}

/** The highest `vX.Y.Z` tag, ignoring anything else. */
export function latestTag(tags: string[]): string | null {
  let best: string | null = null;
  for (const tag of tags) {
    const version = tag.trim().replace(/^v/, "");
    if (!tag.trim().startsWith("v") || !parseVersion(version)) continue;
    if (!best || compareVersions(version, best) > 0) best = version;
  }
  return best;
}

/** Why `next` cannot be the next release after `current` and the last tag, or null if it can. */
export function nextVersionProblem(
  next: string,
  current: string,
  lastTag: string | null,
): string | null {
  if (!parseVersion(next)) return `"${next}" is not a version like 1.2.3`;
  if (compareVersions(next, current) <= 0)
    return `${next} is not higher than the current version ${current}`;
  if (lastTag && compareVersions(next, lastTag) <= 0)
    return `${next} is not higher than the last release v${lastTag}`;
  return null;
}

/**
 * Why tag `tag` cannot be released from a package at `version`, given the tags before it, or
 * null if it can. Each release must carry the package version and be higher than the last.
 */
export function releaseTagProblem(
  tag: string,
  version: string,
  earlierTags: string[],
): string | null {
  if (tag !== `v${version}`) return `Tag ${tag} does not match package.json version ${version}`;
  const previous = latestTag(earlierTags.filter((t) => t !== tag));
  if (previous && compareVersions(version, previous) <= 0)
    return `${version} is not higher than the previous release v${previous}`;
  return null;
}

/** The largest version part VS Code and the stores accept (a signed 32-bit integer). */
const MAX_PART = 2 ** 31 - 1;

/**
 * The version of a pre-release built from dev: `<major>.<minor>.<1000 + run>` of the last
 * release. Higher than any patch release of that minor (patches stay below 1000), lower than
 * the next minor, and different on every run of the workflow. Never committed.
 */
export function prereleaseVersion(lastRelease: string, runNumber: number): string {
  const parts = parseVersion(lastRelease);
  if (!parts) throw new Error(`Not a version: ${lastRelease}`);
  if (!Number.isSafeInteger(runNumber) || runNumber < 1)
    throw new Error(`Not a run number: ${runNumber}`);
  if (parts[2] >= 1000) throw new Error(`${lastRelease} is a pre-release version, not a release`);
  const patch = 1000 + runNumber;
  if (patch > MAX_PART) throw new Error(`Run number ${runNumber} makes too large a version`);
  return `${parts[0]}.${parts[1]}.${patch}`;
}

/**
 * Where a build of the extension goes. `github`: the `.vsix` on GitHub Releases, which checks
 * GitHub for updates and lists its releases itself. `marketplace`: the Visual Studio
 * Marketplace and Open VSX, where VS Code's gallery does both.
 */
export type Distribution = "github" | "marketplace";

/** The command that lists GitHub releases from the extension's gear menu (GitHub builds only). */
const VERSION_COMMAND = "markdownStudio.installVersion";

/** The manifest to package: the template with the product version, identity checked. */
export function extensionManifest(
  template: Record<string, unknown>,
  version: string,
  distribution: Distribution = "github",
): Record<string, unknown> {
  if (template.publisher !== EXTENSION_ID.publisher || template.name !== EXTENSION_ID.name)
    throw new Error(
      `The extension must stay ${EXTENSION_ID.publisher}.${EXTENSION_ID.name}; ` +
        `found ${String(template.publisher)}.${String(template.name)}`,
    );
  if (!parseVersion(version)) throw new Error(`Not a version: ${version}`);
  const manifest = structuredClone({ ...template, version }) as Record<string, any>;
  delete manifest["//"];
  manifest.markdownStudio = { distribution };
  if (distribution === "marketplace") {
    // VS Code updates a gallery install itself, and its gear menu has Install Specific Version.
    const check = manifest.contributes?.configuration?.properties?.["markdownStudio.updates.check"];
    if (check) check.default = false;
    const menus = manifest.contributes?.menus;
    if (Array.isArray(menus?.["extension/context"])) {
      menus["extension/context"] = menus["extension/context"].filter(
        (item: { command?: string }) => item.command !== VERSION_COMMAND,
      );
      if (!menus["extension/context"].length) delete menus["extension/context"];
    }
  }
  return manifest;
}

/** The packed file's name: the marketplace build is told apart, so a release never offers it. */
export function vsixName(version: string, distribution: Distribution = "github"): string {
  return `markdown-studio-${version}${distribution === "marketplace" ? "-marketplace" : ""}.vsix`;
}
