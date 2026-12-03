import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vite-plus/test";
import { renderDocument } from "../preview/pipeline.ts";
import {
  columnAt,
  deleteColumn,
  deleteRow,
  displayWidth,
  formatTable,
  insertColumn,
  insertRow,
  parseTable,
  setAlign,
  splitRow,
  type Table,
} from "./table.ts";
import { tableAt } from "./tableAssist.ts";

const parse = (text: string) => parseTable(text.split("\n"))!;
const fmt = (t: Table) => formatTable(t).text;

describe("parsing", () => {
  it("splits cells, honouring escapes and code spans", () => {
    expect(splitRow("| a | b \\| c | `x | y` |").cells).toEqual(["a", "b \\| c", "`x | y`"]);
    expect(splitRow("a | b").cells).toEqual(["a", "b"]);
  });

  it("reads alignment and pads ragged rows", () => {
    const t = parse("a | b | c\n:-- | :-: | --:\n1\n1 | 2 | 3 | 4");
    expect(t.align).toEqual(["left", "center", "right", null]);
    // The extra cell widens the table instead of being thrown away.
    expect(t.rows).toEqual([
      ["a", "b", "c", ""],
      ["1", "", "", ""],
      ["1", "2", "3", "4"],
    ]);
  });

  it("rejects text without a delimiter row", () => {
    expect(parseTable(["| a |", "| b |"])).toBeNull();
  });

  it("keeps a quote prefix", () => {
    expect(parse("> | a |\n> | - |\n> | 1 |").prefix).toBe("> ");
  });
});

describe("formatting", () => {
  it("pads columns and writes the alignment", () => {
    expect(fmt(parse("Name|Qty|Note\n:-|-:|:-:\nApple|10|ok\nKiwi|2|fine"))).toBe(
      [
        "| Name  | Qty | Note |",
        "| :---- | --: | :--: |",
        "| Apple |  10 |  ok  |",
        "| Kiwi  |   2 | fine |",
      ].join("\n"),
    );
  });

  it("counts wide characters twice", () => {
    expect(displayWidth("日本")).toBe(4);
    expect(displayWidth("🚀a")).toBe(3);
    expect(fmt(parse("| 日本 | x |\n|-|-|\n| a | b |")).split("\n")[2]).toBe("| a    | b   |");
  });

  it("reports where each cell's text is", () => {
    const f = formatTable(parse("| a | bb |\n|-|-|\n|  | c |"));
    expect(f.text.slice(f.cellStart[0][1], f.cellEnd[0][1])).toBe("bb");
    expect(f.text.slice(f.cellStart[1][1], f.cellEnd[1][1])).toBe("c");
    expect(f.cellStart[1][0]).toBe(f.cellEnd[1][0]); // empty cell: a caret position
  });

  it("is stable and still renders as the same table", () => {
    const source = "a|b\n-|-\n`x|y`|**z**";
    const once = fmt(parse(source));
    expect(fmt(parse(once))).toBe(once);
    const cells = (md: string) => renderDocument(md).html.replace(/ data-line="\d+"/g, "");
    expect(cells(once)).toBe(cells(source));
  });

  it("keeps the prefix on every line", () => {
    expect(fmt(parse("> a | b\n> - | -\n> 1 | 2"))).toBe(
      "> | a   | b   |\n> | --- | --- |\n> | 1   | 2   |",
    );
  });
});

describe("editing", () => {
  const t = parse("| a | b |\n|---|---|\n| 1 | 2 |");

  it("inserts and deletes rows (never the header)", () => {
    expect(insertRow(t, 2).rows).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["", ""],
    ]);
    expect(insertRow(t, 0).rows[1]).toEqual(["", ""]);
    expect(deleteRow(t, 1).rows).toEqual([["a", "b"]]);
    expect(deleteRow(t, 0)).toBe(t);
  });

  it("inserts and deletes columns with their alignment", () => {
    const wider = insertColumn(setAlign(t, 1, "right"), 1);
    expect(wider.rows[0]).toEqual(["a", "", "b"]);
    expect(wider.align).toEqual([null, null, "right"]);
    expect(deleteColumn(wider, 0).rows[1]).toEqual(["", "2"]);
    expect(deleteColumn(parse("| a |\n|---|"), 0).align).toHaveLength(1);
  });

  it("finds the column under the cursor", () => {
    const line = "| one | two | three |";
    expect(columnAt(line, 2, "")).toBe(0);
    expect(columnAt(line, line.indexOf("two"), "")).toBe(1);
    expect(columnAt(line, line.length, "")).toBe(2);
    expect(columnAt("> a | b", 7, "> ")).toBe(1);
  });
});

describe("tableAt", () => {
  const doc = "Intro\n\n| a | bb |\n|---|---|\n| 1 | 22 |\n\nAfter";
  const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] });
  const at = (needle: string, delta = 0) => tableAt(state, doc.indexOf(needle) + delta);

  it("finds the cell and the caret offset in it", () => {
    expect(at("bb", 1)).toMatchObject({ row: 0, col: 1, offset: 1 });
    expect(at("22")).toMatchObject({ row: 1, col: 1, offset: 0 });
    expect(at("|---", 2)).toMatchObject({ row: 0, offset: 0 });
  });

  it("is null outside a table", () => {
    expect(at("Intro")).toBeNull();
    expect(at("After")).toBeNull();
  });

  it("spans the whole table", () => {
    const t = at("1 ")!;
    expect(doc.slice(t.from, t.to)).toBe("| a | bb |\n|---|---|\n| 1 | 22 |");
  });
});
