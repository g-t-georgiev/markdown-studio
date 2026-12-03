import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { EditorState, Prec, Transaction, type Extension } from "@codemirror/state";
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { formatting, formattingKeymap } from "./formatting.ts";
import { extendedSyntaxHighlight, markdownExtensions } from "./syntaxExtensions.ts";

/** Markdown-aware highlighting driven by CSS variables so it follows the app theme. */
const markdownHighlight = HighlightStyle.define([
  { tag: t.heading1, fontSize: "1.45em", fontWeight: "700", color: "var(--md-heading)" },
  { tag: t.heading2, fontSize: "1.3em", fontWeight: "700", color: "var(--md-heading)" },
  { tag: t.heading3, fontSize: "1.15em", fontWeight: "650", color: "var(--md-heading)" },
  { tag: [t.heading4, t.heading5, t.heading6], fontWeight: "650", color: "var(--md-heading)" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: [t.link, t.url], color: "var(--md-link)" },
  { tag: t.monospace, fontFamily: "var(--font-mono)", color: "var(--md-code)" },
  { tag: t.quote, color: "var(--md-quote)", fontStyle: "italic" },
  { tag: [t.processingInstruction, t.contentSeparator, t.labelName], color: "var(--md-mark)" },
  { tag: [t.meta, t.comment], color: "var(--md-muted)" },
  { tag: [t.tagName, t.angleBracket], color: "var(--md-tag)" },
  { tag: t.attributeName, color: "var(--md-attr)" },
  { tag: [t.attributeValue, t.string], color: "var(--md-string)" },
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: "var(--md-keyword)" },
  { tag: [t.number, t.bool, t.atom], color: "var(--md-number)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "var(--md-func)" },
  { tag: [t.typeName, t.className], color: "var(--md-type)" },
]);

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "15px", backgroundColor: "transparent", color: "var(--fg)" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.65" },
  ".cm-content": {
    padding: "48px 0 40vh",
    maxWidth: "880px",
    margin: "0 auto",
    caretColor: "var(--accent)",
  },
  ".cm-line": { padding: "0 24px" },
  ".cm-gutters": { backgroundColor: "transparent", border: "none", color: "var(--md-muted)" },
  ".cm-activeLine": { backgroundColor: "var(--active-line)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--fg)" },
  "&.cm-focused .cm-cursor": { borderLeftColor: "var(--accent)", borderLeftWidth: "2px" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection":
    { backgroundColor: "var(--selection) !important" },
  ".cm-selectionMatch": { backgroundColor: "var(--selection-match)" },
  ".cm-panels": { backgroundColor: "var(--surface)", color: "var(--fg)" },
  ".cm-tooltip": {
    backgroundColor: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "8px",
  },
});

export interface EditorOptions {
  parent: HTMLElement;
  doc: string;
  onChange: (doc: string) => void;
  extraKeys?: Parameters<typeof keymap.of>[0];
  /** Additional extensions, e.g. the compatibility highlights. */
  extensions?: Extension[];
}

export function createEditor({
  parent,
  doc,
  onChange,
  extraKeys = [],
  extensions: extra = [],
}: EditorOptions): EditorView {
  const extensions: Extension = [
    lineNumbers(),
    highlightActiveLineGutter(),
    foldGutter(),
    history(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    autocompletion(),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    EditorView.lineWrapping,
    // markdown() adds Enter-continues-lists/quotes/tasks and Backspace-removes-markup by default.
    markdown({ base: markdownLanguage, codeLanguages: languages, extensions: markdownExtensions }),
    syntaxHighlighting(markdownHighlight),
    syntaxHighlighting(extendedSyntaxHighlight),
    formatting,
    theme,
    Prec.high(keymap.of([...extraKeys, ...formattingKeymap])),
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
      indentWithTab,
    ]),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) onChange(update.state.doc.toString());
    }),
    ...extra,
  ];

  return new EditorView({ parent, state: EditorState.create({ doc, extensions }) });
}

/** Replace the whole document (e.g. after opening a file) without adding an undo step. */
export function setDoc(view: EditorView, doc: string): void {
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: doc },
    selection: { anchor: 0 },
    annotations: Transaction.addToHistory.of(false),
  });
}
