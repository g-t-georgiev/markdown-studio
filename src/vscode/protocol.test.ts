import { describe, expect, it } from "vite-plus/test";
import { isNewer } from "./protocol.ts";

describe("document messages", () => {
  it("applies only versions newer than the last one", () => {
    expect(isNewer({ version: 1 }, -1)).toBe(true);
    expect(isNewer({ version: 3 }, 2)).toBe(true);
    expect(isNewer({ version: 2 }, 2)).toBe(false);
    expect(isNewer({ version: 1 }, 2)).toBe(false);
  });
});
