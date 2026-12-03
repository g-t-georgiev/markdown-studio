import { closest, type LinkIssue } from "../links/validate.ts";
import type { Heading } from "../preview/rehypeHeadings.ts";
import { slugify } from "../preview/remarkInline.ts";
import type { OutLink } from "./indexer.ts";
import {
  basename,
  hrefFor,
  isMarkdown,
  MARKDOWN_FILE,
  relativePath,
  resolveHref,
  resolveWiki,
} from "./paths.ts";

export interface WorkspaceContext {
  /** The open document's workspace path. */
  path: string;
  /** The open document's text (the offsets in the links refer to it). */
  source: string;
  files: string[];
  folders: string[];
  /** Headings of another file, or undefined if it is not indexed yet (then it is not checked). */
  headingsOf: (path: string) => Heading[] | undefined;
  /** Create a missing note (the fix for a wiki link to nothing). */
  create?: (path: string) => void;
}

/**
 * Check the open document's links to other files: missing files, anchors that match no
 * heading in the target, and wiki links that resolve to nothing or to several files.
 */
export function checkWorkspaceLinks(links: OutLink[], ctx: WorkspaceContext): LinkIssue[] {
  const lower = new Map(ctx.files.map((f) => [f.toLowerCase(), f]));
  const folders = new Set(ctx.folders.map((f) => f.toLowerCase()));
  const issues: LinkIssue[] = [];

  for (const link of links) {
    if (link.kind === "wiki") {
      issues.push(...checkWiki(link, ctx));
      continue;
    }
    const resolved = resolveHref(ctx.path, link.target);
    if (!resolved) continue;
    const key = resolved.path.toLowerCase();
    const file = lower.get(key);
    if (!file) {
      if (folders.has(key) || !resolved.path) continue;
      const issue: LinkIssue = {
        from: link.from,
        to: link.to,
        severity: "error",
        message: `No file "${resolved.path}" in this folder`,
      };
      const written = link.target.split("#")[0];
      const candidates = ctx.files
        .filter((f) => (link.image ? !isMarkdown(f) : true) && f !== ctx.path)
        .map((f) => hrefFor(relativePath(ctx.path, f)));
      const suggestion = closest(written, candidates);
      if (suggestion && link.pathFrom !== undefined && link.pathTo !== undefined) {
        issue.fix = {
          label: `Change to ${suggestion}`,
          changes: [{ from: link.pathFrom, to: link.pathTo, insert: suggestion }],
        };
      }
      issues.push(issue);
      continue;
    }
    if (!resolved.anchor || !isMarkdown(file)) continue;
    const headings = ctx.headingsOf(file);
    // `#anchor` alone is checked by the single-document validation.
    if (!headings || !link.target.split("#")[0]) continue;
    if (headings.some((h) => h.id === resolved.anchor)) continue;
    const suggestion = closest(
      resolved.anchor,
      headings.map((h) => h.id),
    );
    const issue: LinkIssue = {
      from: link.from,
      to: link.to,
      severity: "error",
      message: `No heading "#${resolved.anchor}" in ${basename(file)}`,
    };
    if (suggestion && link.pathTo !== undefined) {
      // The anchor follows the path and its `#`.
      const anchorFrom = link.pathTo + 1;
      const written = link.target.slice(link.target.indexOf("#") + 1);
      issue.fix = {
        label: `Change to #${suggestion}`,
        changes: [{ from: anchorFrom, to: anchorFrom + written.length, insert: suggestion }],
      };
    }
    issues.push(issue);
  }
  return issues;
}

function checkWiki(link: OutLink, ctx: WorkspaceContext): LinkIssue[] {
  const { path, candidates } = resolveWiki(link.target, ctx.files, ctx.path);
  // Where the target is written: right after `[[` (or `![[`).
  const targetFrom = link.from + (link.image ? 3 : 2);
  if (!path) {
    if (link.image) {
      return [
        {
          from: link.from,
          to: link.to,
          severity: "error",
          message: `No file "${link.target}" in this folder`,
        },
      ];
    }
    const hasExt = /\.[a-z0-9]+$/i.test(basename(link.target));
    const folder = ctx.path.includes("/") ? ctx.path.slice(0, ctx.path.lastIndexOf("/") + 1) : "";
    const create = `${folder}${hasExt ? link.target : `${link.target}.md`}`;
    return [
      {
        from: link.from,
        to: link.to,
        severity: "warning",
        message: `No note named "${link.target}" yet`,
        ...(ctx.create
          ? { fix: { label: `Create ${create}`, changes: [], run: () => ctx.create!(create) } }
          : {}),
      },
    ];
  }
  const issues: LinkIssue[] = [];
  if (candidates.length > 1) {
    const written = ctx.source.slice(targetFrom, targetFrom + link.target.length) === link.target;
    const full = path.replace(MARKDOWN_FILE, "");
    issues.push({
      from: link.from,
      to: link.to,
      severity: "warning",
      message: `"${link.target}" matches ${candidates.length} files; this link opens ${path}`,
      ...(written
        ? {
            fix: {
              label: `Use the full path (${full})`,
              changes: [{ from: targetFrom, to: targetFrom + link.target.length, insert: full }],
            },
          }
        : {}),
    });
  }
  if (link.anchor && isMarkdown(path) && path !== ctx.path) {
    const headings = ctx.headingsOf(path);
    if (
      headings &&
      !headings.some((h) => h.id === link.anchor || slugify(h.text) === link.anchor)
    ) {
      issues.push({
        from: link.from,
        to: link.to,
        severity: "error",
        message: `No heading "${link.anchor}" in ${basename(path)}`,
      });
    }
  }
  return issues;
}
