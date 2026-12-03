import { lintGutter, openLintPanel, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { Prec, type Extension } from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import type { LinkIssue } from "./validate.ts";

/**
 * Diagnostics for `issues`, found in `source`. Fix actions only apply while the document
 * still is `source`; otherwise the next analysis (a moment later) brings fresh ones.
 */
export function linkDiagnostics(issues: LinkIssue[], source: string): Diagnostic[] {
  return issues.map(({ from, to, severity, message, fix }) => ({
    from,
    to,
    severity,
    message,
    source: "Links",
    actions: fix
      ? [
          {
            name: fix.label,
            apply(view: EditorView) {
              if (fix.run) {
                fix.run();
                return;
              }
              if (view.state.doc.toString() !== source) return;
              view.dispatch({
                changes: fix.changes,
                ...(fix.select === undefined ? {} : { selection: { anchor: fix.select } }),
                scrollIntoView: true,
                userEvent: "input.linkFix",
              });
              view.focus();
            },
          },
        ]
      : [],
  }));
}

/** Replace the editor's link diagnostics (only when `source` is still the document). */
export function showLinkIssues(view: EditorView, issues: LinkIssue[], source: string): void {
  if (view.state.doc.toString() !== source) return;
  view.dispatch(setDiagnostics(view.state, linkDiagnostics(issues, source)));
}

/** Gutter markers, plus Ctrl+Shift+M for the list of problems (as in VS Code). */
export const linkLint: Extension = [
  lintGutter(),
  Prec.high(keymap.of([{ key: "Mod-Shift-m", run: openLintPanel }])),
];
