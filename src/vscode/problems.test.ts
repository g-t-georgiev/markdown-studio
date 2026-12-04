import { describe, expect, it } from "vite-plus/test";
import { detectFeatures } from "../compat/detect.ts";
import { evaluate } from "../compat/evaluate.ts";
import { compatProblems, linkProblems } from "./problems.ts";

describe("problems for VS Code", () => {
  it("reports each place once for the target platforms, with a fix when there is one", () => {
    const source = "Some ==marked== text.\n";
    const reports = evaluate(detectFeatures(source));
    const [problem] = compatProblems(reports, ["github", "gitlab"], source);
    expect(problem).toMatchObject({ from: 5, to: 15, source: "Compatibility" });
    expect(problem.message).toBe(
      "Highlights (==x==) — GitHub.com, GitLab: Not supported; the syntax shows literally",
    );
    expect(problem.fix?.changes[0]).toMatchObject({ from: 5, to: 15 });
    expect(compatProblems(reports, ["obsidian"], source)).toEqual([]);
  });

  it("keeps link fixes that only change text", () => {
    const problems = linkProblems([
      {
        from: 0,
        to: 4,
        severity: "error",
        message: "No file",
        fix: { label: "Change to a.md", changes: [{ from: 1, to: 3, insert: "a" }] },
      },
      {
        from: 5,
        to: 9,
        severity: "warning",
        message: "Missing",
        fix: { label: "Create", changes: [], run: () => {} },
      },
    ]);
    expect(problems[0].fix).toEqual({
      title: "Change to a.md",
      changes: [{ from: 1, to: 3, insert: "a" }],
    });
    expect(problems[1].fix).toBeUndefined();
  });
});
