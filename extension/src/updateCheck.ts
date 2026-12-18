import { compareVersions, parseVersion, type Distribution } from "../../scripts/versions.ts";

/** Where releases are published (the release workflow attaches the .vsix). */
export const LATEST_RELEASE_URL =
  "https://api.github.com/repos/g-t-georgiev/markdown-studio/releases/latest";

/** Every release (newest first; one page is years of releases). */
export const RELEASES_URL =
  "https://api.github.com/repos/g-t-georgiev/markdown-studio/releases?per_page=100";

/** Once a day at most. */
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface Release {
  version: string;
  /** The .vsix to install. */
  vsixUrl: string;
  /** The release page, for its notes. */
  pageUrl: string;
  /** When it was published (ISO 8601), if GitHub says. */
  date?: string;
}

/** Where this build is distributed, as `scripts/distribution.ts` recorded it in the manifest. */
export function distributionOf(manifest: unknown): Distribution {
  const own = (manifest as { markdownStudio?: { distribution?: unknown } } | null)?.markdownStudio;
  return own?.distribution === "marketplace" ? "marketplace" : "github";
}

/** What the update check remembers between checks (global state). */
export interface UpdateState {
  lastCheck?: number;
  /** The highest version ever installed. */
  highestInstalled?: string;
  /** Versions the user chose to skip. */
  skipped?: string[];
}

/** A GitHub release (the API's JSON) as a Release, or null if it has no usable .vsix. */
export function parseRelease(json: unknown): Release | null {
  const release = json as {
    tag_name?: unknown;
    html_url?: unknown;
    published_at?: unknown;
    draft?: unknown;
    prerelease?: unknown;
    assets?: { name?: unknown; browser_download_url?: unknown }[];
  };
  if (!release || typeof release.tag_name !== "string" || release.draft || release.prerelease)
    return null;
  const version = release.tag_name.replace(/^v/, "");
  if (!parseVersion(version)) return null;
  // The GitHub build: a marketplace build attached by mistake would turn the update check off.
  const asset = release.assets?.find(
    (a) =>
      typeof a.name === "string" &&
      a.name.endsWith(".vsix") &&
      !a.name.endsWith("-marketplace.vsix"),
  );
  if (typeof asset?.browser_download_url !== "string") return null;
  return {
    version,
    vsixUrl: asset.browser_download_url,
    pageUrl: typeof release.html_url === "string" ? release.html_url : "",
    ...(typeof release.published_at === "string" ? { date: release.published_at } : {}),
  };
}

/** Every installable release in GitHub's list, newest version first. */
export function parseReleases(json: unknown): Release[] {
  if (!Array.isArray(json)) return [];
  const byVersion = new Map<string, Release>();
  for (const item of json) {
    const release = parseRelease(item);
    if (release && !byVersion.has(release.version)) byVersion.set(release.version, release);
  }
  return [...byVersion.values()].sort((a, b) => compareVersions(b.version, a.version));
}

export interface VersionEntry {
  release: Release;
  /** The version. */
  label: string;
  /** Its date and whether it is the latest or the installed one. */
  description: string;
  installed: boolean;
}

/** The version picker's entries for `releases` (newest first), with `installed` marked. */
export function versionEntries(releases: Release[], installed: string): VersionEntry[] {
  return releases.map((release, i) => {
    const notes = [
      release.date?.slice(0, 10),
      i === 0 ? "latest" : undefined,
      release.version === installed ? "installed" : undefined,
    ].filter(Boolean);
    return {
      release,
      label: release.version,
      description: notes.join(" · "),
      installed: release.version === installed,
    };
  });
}

/** The state after seeing `installed` running (it records the highest version installed). */
export function noteInstalled(state: UpdateState, installed: string): UpdateState {
  const highest = state.highestInstalled;
  return !highest || compareVersions(installed, highest) > 0
    ? { ...state, highestInstalled: installed }
    : state;
}

/**
 * Whether to offer `latest`. Only a version newer than the one installed, newer than any
 * installed before (an older one installed by hand is a deliberate rollback: the versions
 * it went back from are not offered again), and not skipped.
 */
export function shouldOffer(state: UpdateState, installed: string, latest: string): boolean {
  if (!parseVersion(installed) || !parseVersion(latest)) return false;
  if (compareVersions(latest, installed) <= 0) return false;
  if (state.highestInstalled && compareVersions(latest, state.highestInstalled) <= 0) return false;
  return !state.skipped?.includes(latest);
}

/** Whether a check is due. */
export function checkDue(state: UpdateState, now: number): boolean {
  return state.lastCheck === undefined || now - state.lastCheck >= CHECK_INTERVAL_MS;
}
