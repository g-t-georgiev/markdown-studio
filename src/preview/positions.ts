import type { Point, Position } from "unist";

/** Maps string offsets to unist points (1-based line and column) with a binary search over line starts. */
export interface Locator {
  point(offset: number): Point;
  position(from: number, to: number): Position;
  /** Offset of the first character of a 1-based line (clamped to the document). */
  lineStart(line: number): number;
  /** Offset just past the last character of a 1-based line, excluding the newline. */
  lineEnd(line: number): number;
  readonly lines: number;
}

export function createLocator(source: string): Locator {
  const starts = [0];
  for (let i = source.indexOf("\n"); i !== -1; i = source.indexOf("\n", i + 1)) starts.push(i + 1);

  const lineOf = (offset: number): number => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };

  const point = (offset: number): Point => {
    const clamped = Math.max(0, Math.min(offset, source.length));
    const line = lineOf(clamped);
    return { line, column: clamped - starts[line - 1] + 1, offset: clamped };
  };

  const lineStart = (line: number) => starts[Math.max(1, Math.min(line, starts.length)) - 1];
  const lineEnd = (line: number) => {
    const l = Math.max(1, Math.min(line, starts.length));
    return l < starts.length ? starts[l] - 1 : source.length;
  };

  return {
    point,
    position: (from, to) => ({ start: point(from), end: point(to) }),
    lineStart,
    lineEnd,
    lines: starts.length,
  };
}

/**
 * Find where `needle` sits inside the source range of a text node. Text values can differ
 * from the source (escapes, entities), so look for the literal and give up if it is absent.
 */
export function locateInNode(
  source: string,
  node: { position?: Position },
  needle: string,
  approxIndex: number,
  after = 0,
): number | null {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) return null;
  const guess = start + approxIndex;
  if (guess >= after && source.startsWith(needle, guess)) return guess;
  const found = source.indexOf(needle, Math.max(start, after));
  return found !== -1 && found + needle.length <= end ? found : null;
}

/** A source range: 1-based lines and string offsets into the original source. */
export interface SourceRange {
  line: number;
  endLine: number;
  from: number;
  to: number;
}

/**
 * Maps positions in the parsed (fence-normalised) text back to the original source.
 * Normalisation keeps line numbers but rewrites `::: kind Title` lines, so on those lines
 * only whole-line ranges are reliable.
 */
export class SourceMap {
  readonly original: Locator;
  readonly parsed: Locator;
  private readonly changedLines = new Set<number>();
  private readonly identical: boolean;

  constructor(original: string, parsed: string) {
    this.original = createLocator(original);
    this.parsed = createLocator(parsed);
    this.identical = original === parsed;
    if (!this.identical) {
      const a = original.split("\n");
      const b = parsed.split("\n");
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) this.changedLines.add(i + 1);
    }
  }

  /** Whole-line range covering lines `start`..`end`. */
  lines(start: number, end: number): SourceRange {
    return {
      line: start,
      endLine: end,
      from: this.original.lineStart(start),
      to: this.original.lineEnd(end),
    };
  }

  range(position: Position): SourceRange {
    const { start, end } = position;
    if (this.identical) {
      return { line: start.line, endLine: end.line, from: start.offset!, to: end.offset! };
    }
    if (this.changedLines.has(start.line) || this.changedLines.has(end.line)) {
      return this.lines(start.line, end.line);
    }
    const at = (line: number, column: number) =>
      Math.min(this.original.lineStart(line) + column - 1, this.original.lineEnd(line));
    return {
      line: start.line,
      endLine: end.line,
      from: at(start.line, start.column),
      to: at(end.line, end.column),
    };
  }

  offsets(from: number, to: number): SourceRange {
    return this.range(this.parsed.position(from, to));
  }
}
