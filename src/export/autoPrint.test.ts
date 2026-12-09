import { describe, expect, it } from "vite-plus/test";
import { withAutoPrint } from "./autoPrint.ts";

describe("pages printed in the browser", () => {
  it("open the print dialog once loaded", () => {
    expect(withAutoPrint("<body><p>x</p></body>")).toMatch(
      /<p>x<\/p><script>.*print\(\).*<\/script><\/body>/,
    );
    expect(withAutoPrint("<p>x</p>")).toMatch(/^<p>x<\/p><script>/);
  });
});
