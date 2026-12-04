import type { PlatformReport } from "../compat/evaluate.ts";
import { featureLabel } from "../compat/features.ts";
import { canFix, fixHit, type TextChange } from "../compat/fixes.ts";
import type { PlatformId } from "../compat/rules.ts";
import type { LinkIssue } from "../links/validate.ts";

/** A problem for VS Code's Problems panel. Offsets are into the `\n` text (see protocol.ts). */
export interface Problem {
  from: number;
  to: number;
  severity: "error" | "warning" | "info";
  message: string;
  source: "Compatibility" | "Links";
  /** A quick fix that only changes the text. */
  fix?: { title: string; changes: TextChange[] };
}

/**
 * One problem per place that does not render fully on a target platform, naming each such
 * platform. A warning when it breaks somewhere, else information.
 */
export function compatProblems(
  reports: PlatformReport[],
  targets: PlatformId[],
  source: string,
): Problem[] {
  // Per place: its problem, and the platforms behind each note.
  const byHit = new Map<string, { problem: Problem; notes: Map<string, string[]> }>();
  for (const report of reports) {
    if (!targets.includes(report.platform.id)) continue;
    for (const issue of report.issues)
      for (const hit of issue.hits) {
        const key = `${hit.from}:${hit.to}:${hit.feature}`;
        let entry = byHit.get(key);
        if (!entry) {
          const change = canFix(hit.feature) ? fixHit(hit, source) : null;
          entry = {
            problem: {
              from: hit.from,
              to: hit.to,
              severity: "info",
              message: "",
              source: "Compatibility",
              fix: change ? { title: "Rewrite portably", changes: [change] } : undefined,
            },
            notes: new Map(),
          };
          byHit.set(key, entry);
        }
        if (issue.support.level === "no") entry.problem.severity = "warning";
        const names = entry.notes.get(issue.support.note) ?? [];
        if (!names.includes(report.platform.name)) names.push(report.platform.name);
        entry.notes.set(issue.support.note, names);
        const notes = [...entry.notes].map(
          ([note, platforms]) => `${platforms.join(", ")}: ${note}`,
        );
        entry.problem.message = `${featureLabel(hit.feature)} — ${notes.join(". ")}`;
      }
  }
  return [...byHit.values()].map((e) => e.problem).sort((a, b) => a.from - b.from);
}

/** The link checks' issues; fixes that run code (create a file) stay in Markdown Studio. */
export function linkProblems(issues: LinkIssue[]): Problem[] {
  return issues.map(({ from, to, severity, message, fix }) => ({
    from,
    to,
    severity,
    message,
    source: "Links",
    fix:
      fix && !fix.run && fix.changes.length
        ? { title: fix.label, changes: fix.changes }
        : undefined,
  }));
}
