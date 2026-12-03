import { Prec, RangeSet, StateEffect, StateField, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  GutterMarker,
  gutterLineClass,
  keymap,
  type DecorationSet,
} from "@codemirror/view";

export interface HitRange {
  from: number;
  to: number;
}

interface HitState {
  ranges: HitRange[];
  /** Index of the hit the cursor was last moved to, or -1. */
  current: number;
}

const EMPTY: HitState = { ranges: [], current: -1 };
const setHits = StateEffect.define<HitRange[]>();
const clearHitsEffect = StateEffect.define<null>();
const setCurrent = StateEffect.define<number>();

const hitField = StateField.define<HitState>({
  create: () => EMPTY,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setHits))
        value = { ranges: [...e.value].sort((a, b) => a.from - b.from), current: -1 };
      else if (e.is(clearHitsEffect)) value = EMPTY;
      else if (e.is(setCurrent)) value = { ...value, current: e.value };
    }
    if (tr.docChanged && value.ranges.length) {
      // An edit outside every highlighted range means the user moved on: clear.
      let outside = false;
      tr.changes.iterChangedRanges((fromA, toA) => {
        if (!value.ranges.some((r) => fromA >= r.from && toA <= r.to)) outside = true;
      });
      if (outside) return EMPTY;
      value = {
        ...value,
        ranges: value.ranges.map((r) => ({
          from: tr.changes.mapPos(r.from, -1),
          to: tr.changes.mapPos(r.to, 1),
        })),
      };
    }
    return value;
  },
});

const lineDeco = Decoration.line({ class: "cm-compat-hit-line" });
const markDeco = Decoration.mark({ class: "cm-compat-hit" });
const currentDeco = Decoration.mark({ class: "cm-compat-hit cm-compat-hit-current" });

class HitGutterMarker extends GutterMarker {
  override elementClass = "cm-compat-gutter-hit";
}
const gutterMarker = new HitGutterMarker();

/** Start offsets of every line covered by a hit. */
function hitLineStarts(state: EditorView["state"], ranges: HitRange[]): number[] {
  const starts = new Set<number>();
  for (const r of ranges) {
    for (let pos = r.from; pos <= r.to;) {
      const line = state.doc.lineAt(pos);
      starts.add(line.from);
      pos = line.to + 1;
    }
  }
  return [...starts].sort((a, b) => a - b);
}

const decorations = EditorView.decorations.compute([hitField], (state): DecorationSet => {
  const { ranges, current } = state.field(hitField);
  if (!ranges.length) return Decoration.none;
  const decos = hitLineStarts(state, ranges).map((from) => lineDeco.range(from));
  ranges.forEach((r, i) => {
    if (r.to > r.from) decos.push((i === current ? currentDeco : markDeco).range(r.from, r.to));
  });
  return Decoration.set(decos, true);
});

const gutter = gutterLineClass.compute([hitField], (state) => {
  const { ranges } = state.field(hitField);
  return RangeSet.of(
    hitLineStarts(state, ranges).map((from) => gutterMarker.range(from)),
    true,
  );
});

function select(view: EditorView, index: number): void {
  const { ranges } = view.state.field(hitField);
  const hit = ranges[index];
  view.dispatch({
    selection: { anchor: hit.from },
    effects: [setCurrent.of(index), EditorView.scrollIntoView(hit.from, { y: "center" })],
  });
}

/** Move to the next (dir 1) or previous (dir -1) hit from the cursor, wrapping around. */
export function gotoHit(view: EditorView, dir: 1 | -1): boolean {
  const { ranges } = view.state.field(hitField);
  if (!ranges.length) return false;
  const head = view.state.selection.main.head;
  let index: number;
  if (dir === 1) {
    index = ranges.findIndex((r) => r.from > head);
    if (index === -1) index = 0;
  } else {
    index = ranges.findLastIndex((r) => r.from < head);
    if (index === -1) index = ranges.length - 1;
  }
  select(view, index);
  return true;
}

/** Highlight `ranges` and move the cursor to the first one. */
export function showHits(view: EditorView, ranges: HitRange[]): void {
  view.dispatch({ effects: setHits.of(ranges) });
  if (ranges.length) select(view, 0);
}

export function clearHits(view: EditorView): boolean {
  if (!view.state.field(hitField).ranges.length) return false;
  view.dispatch({ effects: clearHitsEffect.of(null) });
  return true;
}

export const compatHighlight: Extension = [
  hitField,
  decorations,
  gutter,
  Prec.high(
    keymap.of([
      { key: "F8", run: (view) => gotoHit(view, 1) },
      { key: "Shift-F8", run: (view) => gotoHit(view, -1) },
      { key: "Escape", run: clearHits },
    ]),
  ),
];
