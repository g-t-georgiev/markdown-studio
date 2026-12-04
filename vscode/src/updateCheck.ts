import { compareVersions, parseVersion } from "../../scripts/versions.ts";

/** Where releases are published (the release workflow attaches the .vsix). */
export const LATEST_RELEASE_URL =
  "https://api.github.com/repos/g-t-georgiev/markdown-studio/releases/latest";

/** Once a day at most. */
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface Release {
  version: string;
  /** The .vsix to install. */
  vsixUrl: string;
  /** The release page, for its notes. */
  pageUrl: string;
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
    draft?: unknown;
    prerelease?: unknown;
    assets?: { name?: unknown; browser_download_url?: unknown }[];
  };
  if (!release || typeof release.tag_name !== "string" || release.draft || release.prerelease)
    return null;
  const version = release.tag_name.replace(/^v/, "");
  if (!parseVersion(version)) return null;
  const asset = release.assets?.find((a) => typeof a.name === "string" && a.name.endsWith(".vsix"));
  if (typeof asset?.browser_download_url !== "string") return null;
  return {
    version,
    vsixUrl: asset.browser_download_url,
    pageUrl: typeof release.html_url === "string" ? release.html_url : "",
  };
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
