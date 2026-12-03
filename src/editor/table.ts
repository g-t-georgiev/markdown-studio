/** Pure GFM table model: parse, format and edit rows and columns. No editor dependencies. */

export type Align = "left" | "center" | "right" | null;

export interface Table {
  /** Header first, then body rows. The delimiter row is not stored. */
  rows: string[][];
  align: Align[];
  /** What precedes every line (indentation, `> ` in a quote). */
  prefix: string;
}

export interface FormattedTable {
  text: string;
  /** Offset (in `text`) where the content of cell [row][col] starts; row 0 is the header. */
  cellStart: number[][];
  /** Offset where the content of cell [row][col] ends. */
  cellEnd: number[][];
}

const DELIMITER_CELL = /^:?-+:?$/;

/** Split a row into cell texts at pipes that are not escaped and not in code spans. */
export function splitRow(line: string): { cells: string[]; pipes: number[] } {
  const pipes: number[] = [];
  let code = 0; // length of the open code span's backtick run, or 0
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "`") {
      let run = 1;
      while (line[i + run] === "`") run++;
      if (!code) code = run;
      else if (code === run) code = 0;
      i += run - 1;
      continue;
    }
    if (ch === "|" && !code) pipes.push(i);
  }
  const trimmed = line.trim();
  const lead = trimmed.startsWith("|");
  const trail = trimmed.length > 1 && trimmed.endsWith("|") && !trimmed.endsWith("\\|");
  const bounds = [-1, ...pipes, line.length];
  const cells: string[] = [];
  for (let k = 0; k + 1 < bounds.length; k++) cells.push(line.slice(bounds[k] + 1, bounds[k + 1]));
  if (lead) cells.shift();
  if (trail) cells.pop();
  return { cells: cells.map((c) => c.trim()), pipes };
}

export function isDelimiterRow(line: string): boolean {
  const { cells } = splitRow(line);
  return cells.length > 0 && cells.every((c) => DELIMITER_CELL.test(c));
}

const PREFIX = /^[ \t>]*/;

/**
 * Parse table lines (header, delimiter, body). Returns null if line 2 is not a delimiter row.
 * Rows with more cells than the header widen the table: GFM would drop the extra cells, and
 * formatting must never delete what the user typed.
 */
export function parseTable(lines: string[]): Table | null {
  if (lines.length < 2) return null;
  const prefix = PREFIX.exec(lines[0])![0];
  const strip = (l: string) =>
    l.startsWith(prefix) ? l.slice(prefix.length) : l.replace(PREFIX, "");
  const body = lines.map(strip);
  if (!isDelimiterRow(body[1])) return null;
  const align = splitRow(body[1]).cells.map((c): Align => {
    const left = c.startsWith(":");
    const right = c.endsWith(":");
    return left && right ? "center" : right ? "right" : left ? "left" : null;
  });
  const rows = [body[0], ...body.slice(2)].map((l) => splitRow(l).cells);
  const cols = Math.max(align.length, ...rows.map((r) => r.length));
  return {
    rows: rows.map((r) => [...r, ...Array<string>(cols - r.length).fill("")].slice(0, cols)),
    align: [...align, ...Array<Align>(cols - align.length).fill(null)].slice(0, cols),
    prefix,
  };
}

/** Columns a string occupies in a monospace font: wide CJK and emoji count as two. */
export function displayWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    if (/\p{Mn}|\p{Me}|‍|️/u.test(ch)) continue;
    width += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|\p{Extended_Pictographic}/u.test(ch) ? 2 : 1;
  }
  return width;
}

function pad(text: string, width: number, align: Align): string {
  const gap = Math.max(0, width - displayWidth(text));
  if (align === "right") return " ".repeat(gap) + text;
  if (align === "center") {
    const left = Math.floor(gap / 2);
    return " ".repeat(left) + text + " ".repeat(gap - left);
  }
  return text + " ".repeat(gap);
}

function delimiter(width: number, align: Align): string {
  if (align === "center") return `:${"-".repeat(width - 2)}:`;
  if (align === "right") return `${"-".repeat(width - 1)}:`;
  if (align === "left") return `:${"-".repeat(width - 1)}`;
  return "-".repeat(width);
}

/** Pad and align every column; also report where each cell's text sits. */
export function formatTable(table: Table): FormattedTable {
  const widths = table.align.map((_, c) =>
    Math.max(3, ...table.rows.map((r) => displayWidth(r[c] ?? ""))),
  );
  const lines: string[] = [];
  const cellStart: number[][] = [];
  const cellEnd: number[][] = [];
  let offset = 0;
  const pushRow = (cells: string[], aligns: Align[], record: boolean) => {
    let line = `${table.prefix}|`;
    const starts: number[] = [];
    const ends: number[] = [];
    cells.forEach((cell, c) => {
      const padded = pad(cell, widths[c], aligns[c]);
      const lead = padded.length - padded.trimStart().length;
      line += " ";
      starts.push(offset + line.length + (cell ? lead : 0));
      ends.push(offset + line.length + (cell ? lead + cell.length : 0));
      line += `${padded} |`;
    });
    if (record) {
      cellStart.push(starts);
      cellEnd.push(ends);
    }
    lines.push(line);
    offset += line.length + 1;
  };
  pushRow(table.rows[0], table.align, true);
  pushRow(
    widths.map((w, c) => delimiter(w, table.align[c])),
    widths.map(() => null),
    false,
  );
  for (const row of table.rows.slice(1)) pushRow(row, table.align, true);
  return { text: lines.join("\n"), cellStart, cellEnd };
}

const emptyRow = (cols: number) => Array<string>(cols).fill("");

/** Insert an empty body row at `index` (1 = first body row). */
export function insertRow(table: Table, index: number): Table {
  const rows = [...table.rows];
  rows.splice(Math.max(1, index), 0, emptyRow(table.align.length));
  return { ...table, rows };
}

/** Remove a body row; the header stays. */
export function deleteRow(table: Table, index: number): Table {
  if (index < 1 || table.rows.length <= 1) return table;
  return { ...table, rows: table.rows.filter((_, i) => i !== index) };
}

export function insertColumn(table: Table, index: number): Table {
  return {
    ...table,
    rows: table.rows.map((r) => [...r.slice(0, index), "", ...r.slice(index)]),
    align: [...table.align.slice(0, index), null, ...table.align.slice(index)],
  };
}

export function deleteColumn(table: Table, index: number): Table {
  if (table.align.length <= 1) return table;
  return {
    ...table,
    rows: table.rows.map((r) => r.filter((_, i) => i !== index)),
    align: table.align.filter((_, i) => i !== index),
  };
}

export function setAlign(table: Table, index: number, align: Align): Table {
  return { ...table, align: table.align.map((a, i) => (i === index ? align : a)) };
}

/**
 * Which cell a column offset in a raw table line falls in (0-based), counting the pipes
 * before it. `lineText` is the full line, prefix included.
 */
export function columnAt(lineText: string, column: number, prefix: string): number {
  const body = lineText.slice(prefix.length);
  const { pipes, cells } = splitRow(body);
  const at = column - prefix.length;
  const leading = body.trimStart().startsWith("|") ? 1 : 0;
  const index = pipes.filter((p) => p < at).length - leading;
  return Math.max(0, Math.min(index, cells.length - 1));
}
