import { describe, expect, it } from "vite-plus/test";
import { lineColumn, toLf } from "./protocol.ts";

describe("line endings", () => {
  it("turns CRLF and CR into LF", () => {
    expect(toLf("a\r\nb\rc\n")).toBe("a\nb\nc\n");
  });

  it("finds the line and column of an offset", () => {
    const text = "ab\ncd\n\nef";
    expect(lineColumn(text, 0)).toEqual({ line: 0, character: 0 });
    expect(lineColumn(text, 2)).toEqual({ line: 0, character: 2 }); // before the break
    expect(lineColumn(text, 3)).toEqual({ line: 1, character: 0 });
    expect(lineColumn(text, 6)).toEqual({ line: 2, character: 0 });
    expect(lineColumn(text, 9)).toEqual({ line: 3, character: 2 });
  });
});
