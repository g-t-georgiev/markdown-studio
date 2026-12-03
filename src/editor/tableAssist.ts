import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorSelection, Prec, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap, showTooltip, type Tooltip, type TooltipView } from "@codemirror/view";
import {
  columnAt,
  deleteColumn,
  deleteRow,
  formatTable,
  insertColumn,
  insertRow,
  parseTable,
  setAlign,
  splitRow,
  type Align,
  type Table,
} from "./table.ts";

/** The table around a position, and which cell the position is in. */
interface TableAt {
  from: number;
  to: number;
  table: Table;
  /** Model row: 0 is the header (the delimiter line counts as the header too). */
  row: number;
  col: number;
  /** Caret offset inside the cell's text. */
  offset: number;
}

export function tableAt(state: EditorState, pos: number): TableAt | null {
  // The initial parse is time-limited and may stop short of `pos` on a busy machine.
  let node = (ensureSyntaxTree(state, pos, 50) ?? syntaxTree(state)).resolveInner(pos, -1);
  while (node.name !== "Table" && node.parent) node = node.parent;
  if (node.name !== "Table") return null;
  const first = state.doc.lineAt(node.from);
  const last = state.doc.lineAt(node.to);
  const lines: string[] = [];
  for (let n = first.number; n <= last.number; n++) lines.push(state.doc.line(n).text);
  const table = parseTable(lines);
  if (!table) return null;

  const line = state.doc.lineAt(pos);
  const index = line.number - first.number;
  const row = index <= 1 ? 0 : index - 1;
  const column = pos - line.from;
  const col = columnAt(line.text, column, table.prefix);
  // Caret offset inside the cell's trimmed text, so formatting keeps the caret in place.
  const { pipes } = splitRow(line.text.slice(table.prefix.length));
  const lead = line.text.slice(table.prefix.length).trimStart().startsWith("|") ? 1 : 0;
  const cellOpen = table.prefix.length + (pipes[col + lead - 1] ?? -1) + 1;
  const raw = line.text.slice(cellOpen);
  const contentStart = cellOpen + (raw.length - raw.trimStart().length);
  const offset = index === 1 ? 0 : Math.max(0, column - contentStart);
  return { from: first.from, to: last.to, table, row, col, offset };
}

/** Write `table` back, formatted, with the caret in cell [row][col] (or its text selected). */
function write(
  view: EditorView,
  at: TableAt,
  table: Table,
  row: number,
  col: number,
  mode: "select" | "start" | { offset: number },
): void {
  const f = formatTable(table);
  const r = Math.max(0, Math.min(row, f.cellStart.length - 1));
  const c = Math.max(0, Math.min(col, table.align.length - 1));
  const start = at.from + f.cellStart[r][c];
  const end = at.from + f.cellEnd[r][c];
  const selection =
    mode === "select"
      ? EditorSelection.range(start, end)
      : mode === "start"
        ? EditorSelection.cursor(start)
        : EditorSelection.cursor(Math.min(start + mode.offset, end));
  view.dispatch({
    changes: { from: at.from, to: at.to, insert: f.text },
    selection,
    scrollIntoView: true,
    userEvent: "input.table",
  });
}

function here(view: EditorView): TableAt | null {
  const sel = view.state.selection.main;
  return view.state.selection.ranges.length === 1 ? tableAt(view.state, sel.head) : null;
}

/** Tab: next cell (its text selected); past the last cell, a new row. */
export function nextCell(view: EditorView): boolean {
  const at = here(view);
  if (!at) return false;
  const cols = at.table.align.length;
  if (at.col + 1 < cols) write(view, at, at.table, at.row, at.col + 1, "select");
  else if (at.row + 1 < at.table.rows.length) write(view, at, at.table, at.row + 1, 0, "select");
  else write(view, at, insertRow(at.table, at.table.rows.length), at.row + 1, 0, "start");
  return true;
}

/** Shift+Tab: previous cell. */
export function previousCell(view: EditorView): boolean {
  const at = here(view);
  if (!at) return false;
  const cols = at.table.align.length;
  if (at.col > 0) write(view, at, at.table, at.row, at.col - 1, "select");
  else if (at.row > 0) write(view, at, at.table, at.row - 1, cols - 1, "select");
  else write(view, at, at.table, 0, 0, "select");
  return true;
}

/** Enter: a new row below. On an empty last row, leave the table instead. */
export function newRow(view: EditorView): boolean {
  const at = here(view);
  if (!at) return false;
  const { rows } = at.table;
  const isLast = at.row === rows.length - 1 && at.row > 0;
  if (isLast && rows[at.row].every((c) => !c)) {
    const text = formatTable(deleteRow(at.table, at.row)).text;
    view.dispatch({
      // A blank line: a text line right below a table would continue it as a row.
      changes: { from: at.from, to: at.to, insert: `${text}\n\n` },
      selection: { anchor: at.from + text.length + 2 },
      scrollIntoView: true,
      userEvent: "input.table",
    });
    return true;
  }
  write(view, at, insertRow(at.table, at.row + 1), at.row + 1, 0, "start");
  return true;
}

/** Shift+Enter: a line break inside the cell. */
function lineBreak(view: EditorView): boolean {
  if (!here(view)) return false;
  view.dispatch(view.state.replaceSelection("<br>"), { userEvent: "input.table" });
  return true;
}

export function formatTableAtCursor(view: EditorView): boolean {
  const at = here(view);
  if (!at) return false;
  write(view, at, at.table, at.row, at.col, { offset: at.offset });
  return true;
}

type Op = (at: TableAt) => { table: Table; row: number; col: number };

const OPS: { label: string; title: string; op: Op }[] = [
  {
    label: "↑ Row",
    title: "Insert a row above",
    op: (a) => ({
      table: insertRow(a.table, Math.max(1, a.row)),
      row: Math.max(1, a.row),
      col: a.col,
    }),
  },
  {
    label: "↓ Row",
    title: "Insert a row below",
    op: (a) => ({ table: insertRow(a.table, a.row + 1), row: a.row + 1, col: a.col }),
  },
  {
    label: "← Col",
    title: "Insert a column to the left",
    op: (a) => ({ table: insertColumn(a.table, a.col), row: a.row, col: a.col }),
  },
  {
    label: "→ Col",
    title: "Insert a column to the right",
    op: (a) => ({ table: insertColumn(a.table, a.col + 1), row: a.row, col: a.col + 1 }),
  },
  {
    label: "✕ Row",
    title: "Delete this row",
    op: (a) => ({
      table: deleteRow(a.table, a.row),
      row: Math.min(a.row, a.table.rows.length - 2),
      col: a.col,
    }),
  },
  {
    label: "✕ Col",
    title: "Delete this column",
    op: (a) => ({ table: deleteColumn(a.table, a.col), row: a.row, col: Math.max(0, a.col - 1) }),
  },
  ...(["left", "center", "right"] as Align[]).map((align) => ({
    label: align === "left" ? "⇤" : align === "center" ? "↔" : "⇥",
    title: `Align the column ${align === "center" ? "centre" : align}`,
    op: ((a: TableAt) => ({
      table: setAlign(a.table, a.col, a.table.align[a.col] === align ? null : align),
      row: a.row,
      col: a.col,
    })) as Op,
  })),
];

/** Shared so CodeMirror keeps the same toolbar DOM while the caret moves inside a table. */
function createToolbar(view: EditorView): TooltipView {
  const dom = document.createElement("div");
  dom.className = "cm-table-toolbar";
  dom.setAttribute("role", "toolbar");
  dom.setAttribute("aria-label", "Table");
  for (const { label, title, op } of OPS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.title = title;
    button.setAttribute("aria-label", title);
    // Keep the editor focused (and the caret in its cell).
    button.addEventListener("mousedown", (e) => e.preventDefault());
    button.addEventListener("click", () => {
      const at = here(view);
      if (!at) return;
      const next = op(at);
      write(view, at, next.table, next.row, next.col, "start");
    });
    dom.append(button);
  }
  const format = document.createElement("button");
  format.type = "button";
  format.textContent = "Format";
  format.title = "Align the pipes (Alt+Shift+F)";
  format.addEventListener("mousedown", (e) => e.preventDefault());
  format.addEventListener("click", () => formatTableAtCursor(view));
  dom.append(format);
  return { dom };
}

const toolbar = showTooltip.compute(["selection", "doc"], (state): Tooltip | null => {
  const sel = state.selection.main;
  if (state.selection.ranges.length > 1) return null;
  let node = (ensureSyntaxTree(state, sel.head, 50) ?? syntaxTree(state)).resolveInner(
    sel.head,
    -1,
  );
  while (node.name !== "Table" && node.parent) node = node.parent;
  if (node.name !== "Table") return null;
  return { pos: state.doc.lineAt(node.from).from, above: true, create: createToolbar };
});

const theme = EditorView.baseTheme({
  ".cm-tooltip.cm-tooltip-above:has(> .cm-table-toolbar)": { border: "none", background: "none" },
  ".cm-table-toolbar": {
    display: "flex",
    gap: "2px",
    padding: "3px",
    marginBottom: "4px",
    border: "1px solid var(--border)",
    borderRadius: "8px",
    background: "var(--surface)",
    boxShadow: "var(--shadow)",
    fontFamily: "var(--font-ui)",
    fontSize: "12px",
  },
  ".cm-table-toolbar button": {
    padding: "2px 7px",
    border: "none",
    borderRadius: "5px",
    background: "none",
    color: "var(--fg)",
    font: "inherit",
    cursor: "pointer",
  },
  ".cm-table-toolbar button:hover": { background: "var(--selection-match)" },
});

/** Tab/Enter navigation, formatting and the floating toolbar for GFM tables. */
export const tableAssist: Extension = [
  toolbar,
  theme,
  Prec.high(
    keymap.of([
      { key: "Tab", run: nextCell, shift: previousCell },
      { key: "Enter", run: newRow },
      { key: "Shift-Enter", run: lineBreak },
      { key: "Alt-Shift-f", run: formatTableAtCursor },
    ]),
  ),
];
