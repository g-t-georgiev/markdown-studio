import { tmpdir } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";
import { compareVersions, EXTENSION_ID } from "../../scripts/versions.ts";
import {
  checkDue,
  distributionOf,
  LATEST_RELEASE_URL,
  noteInstalled,
  parseRelease,
  parseReleases,
  RELEASES_URL,
  shouldOffer,
  versionEntries,
  type Release,
  type UpdateState,
} from "./updateCheck.ts";

const STATE_KEY = "updates";
const ID = `${EXTENSION_ID.publisher}.${EXTENSION_ID.name}`;
const GITHUB_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "markdown-studio-vscode",
};

/** Update checks write here, so a failure the user is not shown still leaves a trace. */
let log: vscode.LogOutputChannel | undefined;

/**
 * Updates and other versions. A GitHub build (the `.vsix` on GitHub Releases) does both
 * itself: once a day it asks GitHub for the latest release and offers to install its `.vsix`
 * over this one (setting `markdownStudio.updates.check`), and **Install Another Version…**
 * lists every release. A marketplace build hands both to VS Code's gallery, which updates
 * the extension itself and lists the published versions.
 */
export function startUpdateChecks(context: vscode.ExtensionContext): void {
  const installed = String(context.extension.packageJSON.version);
  const marketplace = distributionOf(context.extension.packageJSON) === "marketplace";
  log = vscode.window.createOutputChannel("Markdown Studio Updates", { log: true });
  context.subscriptions.push(log);
  const read = () => context.globalState.get<UpdateState>(STATE_KEY) ?? {};
  const write = (state: UpdateState) => context.globalState.update(STATE_KEY, state);
  void write(noteInstalled(read(), installed));

  const run = (manual: boolean) =>
    check(installed, read, write, manual).catch((err: unknown) => {
      log?.warn(`Update check failed: ${describe(err)}`);
      if (manual)
        void vscode.window.showErrorMessage(
          `Markdown Studio could not check for updates: ${describe(err)}`,
        );
    });

  const automatic = () => {
    // Off by default in a marketplace build (scripts/vsix.ts), where VS Code updates it.
    const enabled = vscode.workspace
      .getConfiguration("markdownStudio")
      .get<boolean>("updates.check", true);
    if (enabled && checkDue(read(), Date.now())) void run(false);
  };
  const first = setTimeout(automatic, 15_000); // not during start-up
  const hourly = setInterval(automatic, 60 * 60 * 1000); // VS Code may stay open for days
  context.subscriptions.push(
    new vscode.Disposable(() => {
      clearTimeout(first);
      clearInterval(hourly);
    }),
    vscode.commands.registerCommand("markdownStudio.checkForUpdates", () =>
      marketplace
        ? vscode.commands.executeCommand("workbench.extensions.action.checkForUpdates")
        : run(true),
    ),
    vscode.commands.registerCommand("markdownStudio.installVersion", () =>
      marketplace
        ? vscode.commands.executeCommand("workbench.extensions.action.install.anotherVersion", ID)
        : pickVersion(installed).catch((err: unknown) => {
            log?.warn(`Listing releases failed: ${describe(err)}`);
            void vscode.window.showErrorMessage(
              `Markdown Studio could not list its releases: ${describe(err)}`,
            );
          }),
    ),
  );
}

async function fetchJson(url: string): Promise<{ status: number; json: unknown }> {
  const response = await fetch(url, { headers: GITHUB_HEADERS });
  if (response.status === 404) return { status: 404, json: null }; // none yet, or private
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  return { status: response.status, json: await response.json() };
}

async function latestRelease(): Promise<Release | null> {
  return parseRelease((await fetchJson(LATEST_RELEASE_URL)).json);
}

async function check(
  installed: string,
  read: () => UpdateState,
  write: (state: UpdateState) => Thenable<void>,
  manual: boolean,
): Promise<void> {
  await write({ ...read(), lastCheck: Date.now() });
  const release = await latestRelease();
  // Asked for: any newer version. Automatic: also not skipped, and no rollback undone.
  const offer =
    release &&
    (manual
      ? compareVersions(release.version, installed) > 0
      : shouldOffer(read(), installed, release.version));
  if (!release || !offer) {
    if (manual) {
      const other = await vscode.window.showInformationMessage(
        `Markdown Studio ${installed} is the latest version.`,
        "Other Versions…",
      );
      if (other) await vscode.commands.executeCommand("markdownStudio.installVersion");
    }
    return;
  }

  const choice = await vscode.window.showInformationMessage(
    `Markdown Studio ${release.version} is available (you have ${installed}).`,
    "Update",
    "Release Notes",
    "Skip This Version",
  );
  if (choice === "Release Notes" && release.pageUrl)
    await vscode.env.openExternal(vscode.Uri.parse(release.pageUrl));
  else if (choice === "Skip This Version") {
    const state = read();
    await write({ ...state, skipped: [...(state.skipped ?? []), release.version] });
  } else if (choice === "Update") await install(release, installed);
}

const NOTES_BUTTON: vscode.QuickInputButton = {
  iconPath: new vscode.ThemeIcon("link-external"),
  tooltip: "Release Notes",
};

type VersionItem = vscode.QuickPickItem & { release: Release; installed: boolean };

/** List GitHub's releases (newest first) and install the one picked over this one. */
async function pickVersion(installed: string): Promise<void> {
  const pick = vscode.window.createQuickPick<VersionItem>();
  pick.title = "Install Another Version of Markdown Studio";
  pick.placeholder = `Markdown Studio ${installed} is installed. Pick a version to install.`;
  pick.busy = true;
  pick.show();

  const chosen = new Promise<Release | undefined>((resolve) => {
    pick.onDidAccept(() => {
      const item = pick.selectedItems[0];
      if (item?.installed) {
        pick.placeholder = `${installed} is the version installed. Pick another one.`;
        return;
      }
      resolve(item?.release);
      pick.hide();
    });
    pick.onDidTriggerItemButton(({ item }) => {
      if (item.release.pageUrl)
        void vscode.env.openExternal(vscode.Uri.parse(item.release.pageUrl));
    });
    pick.onDidHide(() => resolve(undefined));
  });

  let release: Release | undefined;
  try {
    const releases = parseReleases((await fetchJson(RELEASES_URL)).json);
    if (!releases.length) {
      void vscode.window.showInformationMessage("Markdown Studio has no releases to install.");
      return;
    }
    pick.items = versionEntries(releases, installed).map((entry) => ({
      label: entry.label,
      description: entry.description,
      release: entry.release,
      installed: entry.installed,
      buttons: entry.release.pageUrl ? [NOTES_BUTTON] : [],
    }));
    pick.busy = false;
    release = await chosen;
  } finally {
    pick.dispose(); // also hides it
  }
  if (release) await install(release, installed);
}

/**
 * Where a release's .vsix is downloaded to be installed: a `file:` URI in the temp folder of
 * the machine the extension runs on. `workbench.extensions.installExtension` reads a .vsix
 * only from `file:` (or `vscode-remote:`, which VS Code makes of a remote host's `file:`);
 * anything else fails with "No Servers". `context.globalStorageUri` is a `vscode-userdata:`
 * URI on the desktop, which is why installing updates failed up to 0.10.1.
 */
export function vsixDownloadUri(version: string): vscode.Uri {
  return vscode.Uri.file(
    join(tmpdir(), "markdown-studio-updates", `markdown-studio-${version}.vsix`),
  );
}

/**
 * Download the release's .vsix and install it over this version, then offer to reload. The
 * user asked for it, so a failure is always shown, with the .vsix to install by hand.
 */
async function install(release: Release, installed: string): Promise<void> {
  const verb = compareVersions(release.version, installed) > 0 ? "Updating" : "Installing";
  let file: vscode.Uri | undefined;
  try {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `${verb} Markdown Studio ${release.version}…`,
      },
      async () => {
        log?.info(`Downloading ${release.vsixUrl}`);
        const response = await fetch(release.vsixUrl, {
          headers: { "User-Agent": GITHUB_HEADERS["User-Agent"] },
        });
        if (!response.ok) throw new Error(`Download failed (${response.status})`);
        file = vsixDownloadUri(release.version);
        await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(file, ".."));
        await vscode.workspace.fs.writeFile(file, new Uint8Array(await response.arrayBuffer()));
        log?.info(`Installing ${file.toString()}`);
        await vscode.commands.executeCommand("workbench.extensions.installExtension", file);
        log?.info(`Installed ${release.version}`);
      },
    );
  } catch (err) {
    log?.error(`Installing ${release.version} from ${release.vsixUrl} failed: ${describe(err)}`);
    const next = await vscode.window.showErrorMessage(
      `Markdown Studio could not install ${release.version}: ${describe(err)}`,
      "Download .vsix",
      "Show Log",
    );
    if (next === "Download .vsix") await vscode.env.openExternal(vscode.Uri.parse(release.vsixUrl));
    else if (next === "Show Log") log?.show();
    return;
  } finally {
    if (file) void vscode.workspace.fs.delete(file).then(undefined, () => undefined);
  }
  const reload = await vscode.window.showInformationMessage(
    `Markdown Studio ${release.version} is installed. Reload to use it.`,
    "Reload Window",
  );
  if (reload) await vscode.commands.executeCommand("workbench.action.reloadWindow");
}

function describe(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  // fetch() reports network failures as "fetch failed" with the reason in `cause`.
  const cause = err.cause instanceof Error ? ` (${err.cause.message})` : "";
  return err.message + cause;
}
