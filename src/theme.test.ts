import { describe, expect, it } from "vite-plus/test";
import { pinMedia } from "./theme.ts";

describe("pinMedia", () => {
  it("makes the chosen scheme always match and the other never", () => {
    expect(pinMedia("(prefers-color-scheme: dark)", "dark")).toBe("(min-width: 0px)");
    expect(pinMedia("(prefers-color-scheme: dark)", "light")).toBe("(max-width: -1px)");
    expect(pinMedia("screen and (prefers-color-scheme:light)", "light")).toBe(
      "screen and (min-width: 0px)",
    );
    expect(pinMedia("(max-width: 700px)", "dark")).toBe("(max-width: 700px)");
  });
});
