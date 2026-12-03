import type { FeatureHit, FeatureId } from "./features.ts";
import { PLATFORMS, supportFor, type Platform, type PlatformId, type Support } from "./rules.ts";

export interface Issue {
  feature: FeatureId;
  support: Exclude<Support, { level: "yes" }>;
  hits: FeatureHit[];
}

export type Level = "full" | "partial" | "broken";

export interface PlatformReport {
  platform: Platform;
  level: Level;
  issues: Issue[];
}

/** stripped > raw > plain > partial. */
function severity(s: Issue["support"]): number {
  if (s.level === "partial") return 0;
  return { plain: 1, raw: 2, stripped: 3 }[s.fallback];
}

function evaluatePlatform(platform: Platform, hits: FeatureHit[]): PlatformReport {
  // One issue per feature and outcome: e.g. VitePress containers split by kind.
  const issues = new Map<string, Issue>();
  for (const hit of hits) {
    const support = supportFor(platform.id, hit.feature, hit.detail);
    if (support.level === "yes") continue;
    const key = `${hit.feature}\u0000${support.level}\u0000${support.note}`;
    const issue = issues.get(key);
    if (issue) issue.hits.push(hit);
    else issues.set(key, { feature: hit.feature, support, hits: [hit] });
  }
  const list = [...issues.values()].sort(
    (a, b) => severity(b.support) - severity(a.support) || b.hits.length - a.hits.length,
  );
  const level: Level = list.some((i) => i.support.level === "no")
    ? "broken"
    : list.length
      ? "partial"
      : "full";
  return { platform, level, issues: list };
}

export function evaluate(hits: FeatureHit[], platforms: Platform[] = PLATFORMS): PlatformReport[] {
  return platforms.map((p) => evaluatePlatform(p, hits));
}

export interface Summary {
  /** Platforms that render the document fully. */
  full: number;
  total: number;
  /** Driven by the target platforms: green if all full, red if any broken, else yellow. */
  status: "ok" | "warn" | "error";
}

export function summarize(reports: PlatformReport[], targets: PlatformId[]): Summary {
  const full = reports.filter((r) => r.level === "full").length;
  const targeted = reports.filter((r) => targets.includes(r.platform.id));
  const pool = targeted.length ? targeted : reports;
  const status = pool.some((r) => r.level === "broken")
    ? "error"
    : pool.some((r) => r.level === "partial")
      ? "warn"
      : "ok";
  return { full, total: reports.length, status };
}
