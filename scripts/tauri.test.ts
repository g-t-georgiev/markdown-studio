// The desktop app's identity (the tauri module). Its identifier names the installers, the file
// associations and the app's data folder: a new one installs a second app instead of updating
// the first. It is derived from the extension's identity in template/project.json, which never
// changes either.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { readJson, type Project } from "./versions.ts";

const project = readJson<Project>(new URL("../template/project.json", import.meta.url));
const config = JSON.parse(
  readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8"),
) as { identifier: string; version: string };

describe("the desktop app", () => {
  it("keeps its identifier, so new builds update the installed app", () => {
    expect(config.identifier).toBe(`io.github.${project.publisher}.${project.name}`);
  });

  it("takes the product version from package.json", () => {
    expect(config.version).toBe("../package.json");
  });
});
