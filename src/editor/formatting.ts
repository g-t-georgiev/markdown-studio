import { EditorSelection, type Extension } from "@codemirror/state";
import { EditorView, type KeyBinding } from "@codemirror/view";

/** Characters that wrap a non-empty selection instead of replacing it. */
const WRAP_PAIRS: Record<string, string> = {
  "*": "*",
  _: "_",
  "`": "`",
  "~": "~",
  "=": "=",
  '"': '"',
  "(": ")",
  "[": "]",
  "<": ">",
};

/** Wrap (or unwrap, if already wrapped) every selection range with `before`/`after`. */
export function toggleWrap(view: EditorView, before: string, after = before): boolean {
  const { state } = view;
  const tr = state.changeByRange((range) => {
    const outerFrom = range.from - before.length;
    const outerTo = range.to + after.length;
    const isWrapped =
      outerFrom >= 0 &&
      outerTo <= state.doc.length &&
      state.sliceDoc(outerFrom, range.from) === before &&
      state.sliceDoc(range.to, outerTo) === after;

    if (isWrapped) {
      return {
        changes: [
          { from: outerFrom, to: range.from, insert: "" },
          { from: range.to, to: outerTo, insert: "" },
        ],
        range: EditorSelection.range(outerFrom, range.to - before.length),
      };
    }
    return {
      changes: [
        { from: range.from, insert: before },
        { from: range.to, insert: after },
      ],
      range: EditorSelection.range(range.from + before.length, range.to + before.length),
    };
  });
  view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: "input.format" }));
  return true;
}

/** Typing a wrap character with text selected wraps the selection (VS Code-style). */
const wrapOnType = EditorView.inputHandler.of((view, _from, _to, text) => {
  const close = WRAP_PAIRS[text];
  if (!close) return false;
  const ranges = view.state.selection.ranges;
  if (ranges.every((r) => r.empty)) return false;
  return toggleWrap(view, text, close);
});

function insertLink(view: EditorView): boolean {
  const { state } = view;
  const tr = state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    const insert = `[${text}](url)`;
    const urlStart = range.from + text.length + 3;
    return {
      changes: { from: range.from, to: range.to, insert },
      range: EditorSelection.range(urlStart, urlStart + 3),
    };
  });
  view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: "input.format" }));
  return true;
}

/** Pasting a URL over selected text produces `[text](url)`. */
const smartPasteLink = EditorView.domEventHandlers({
  paste(event, view) {
    const text = event.clipboardData?.getData("text/plain")?.trim();
    if (!text || !/^https?:\/\/\S+$/i.test(text)) return false;
    const ranges = view.state.selection.ranges;
    if (ranges.every((r) => r.empty)) return false;
    event.preventDefault();
    view.dispatch(
      view.state.changeByRange((range) => {
        if (range.empty) {
          return {
            changes: { from: range.from, insert: text },
            range: EditorSelection.cursor(range.from + text.length),
          };
        }
        const label = view.state.sliceDoc(range.from, range.to);
        const insert = `[${label}](${text})`;
        return {
          changes: { from: range.from, to: range.to, insert },
          range: EditorSelection.cursor(range.from + insert.length),
        };
      }),
      { userEvent: "input.paste" },
    );
    return true;
  },
});

export const formattingKeymap: KeyBinding[] = [
  { key: "Mod-b", run: (v) => toggleWrap(v, "**") },
  { key: "Mod-i", run: (v) => toggleWrap(v, "*") },
  { key: "Mod-Shift-x", run: (v) => toggleWrap(v, "~~") },
  { key: "Mod-`", run: (v) => toggleWrap(v, "`") },
  { key: "Mod-k", run: insertLink },
];

export const formatting: Extension = [wrapOnType, smartPasteLink];
