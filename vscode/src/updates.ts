import * as vscode from "vscode";
import { compareVersions } from "../../scripts/versions.ts";
import {
  checkDue,
  LATEST_RELEASE_URL,
  noteInstalled,
  parseRelease,
  shouldOffer,
  type Release,
  type UpdateState,
} from "./updateCheck.ts";

const STATE_KEY = "updates";

/** Update checks write here, so a failure the user is not shown still leaves a trace. */
let log: vscode.LogOutputChannel | undefined;

/**
 * The built-in update check (no marketplace needed): once a day, ask GitHub for the latest
 * release and offer to install its .vsix over this one. Setting `markdownStudio.updates.check`.
 */
export function startUpdateChecks(context: vscode.ExtensionContext): void {
  const installed = String(context.extension.packageJSON.version);
  log = vscode.window.createOutputChannel("Markdown Studio Updates", { log: true });
  context.subscriptions.push(log);
  const read = () => context.globalState.get<UpdateState>(STATE_KEY) ?? {};
  const write = (state: UpdateState) => context.globalState.update(STATE_KEY, state);
  void write(noteInstalled(read(), installed));

  const run = (manual: boolean) =>
    check(context, installed, read, write, manual).catch((err: unknown) => {
      log?.warn(`Update check failed: ${describe(err)}`);
      if (manual)
        void vscode.window.showErrorMessage(
          `Markdown Studio could not check for updates: ${describe(err)}`,
        );
    });

  const automatic = () => {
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
    vscode.commands.registerCommand("markdownStudio.checkForUpdates", () => run(true)),
  );
}

async function latestRelease(): Promise<Release | null> {
  const response = await fetch(LATEST_RELEASE_URL, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "markdown-studio-vscode" },
  });
  if (response.status === 404) return null; // no release yet (or the repository is private)
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  return parseRelease(await response.json());
}

async function check(
  context: vscode.ExtensionContext,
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
    if (manual)
      void vscode.window.showInformationMessage(
        `Markdown Studio ${installed} is the latest version.`,
      );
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
  } else if (choice === "Update") {
    // The user asked for this, so a failure is always shown, even after an automatic check.
    try {
      await install(context, release);
    } catch (err) {
      log?.error(`Installing ${release.version} from ${release.vsixUrl} failed: ${describe(err)}`);
      const next = await vscode.window.showErrorMessage(
        `Markdown Studio could not install ${release.version}: ${describe(err)}`,
        "Download .vsix",
        "Show Log",
      );
      if (next === "Download .vsix")
        await vscode.env.openExternal(vscode.Uri.parse(release.vsixUrl));
      else if (next === "Show Log") log?.show();
    }
  }
}

function describe(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  // fetch() reports network failures as "fetch failed" with the reason in `cause`.
  const cause = err.cause instanceof Error ? ` (${err.cause.message})` : "";
  return err.message + cause;
}

/** Download the release's .vsix and install it over this version, then offer to reload. */
async function install(context: vscode.ExtensionContext, release: Release): Promise<void> {
  const file = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Updating Markdown Studio to ${release.version}…`,
    },
    async () => {
      log?.info(`Downloading ${release.vsixUrl}`);
      const response = await fetch(release.vsixUrl, {
        headers: { "User-Agent": "markdown-studio-vscode" },
      });
      if (!response.ok) throw new Error(`Download failed (${response.status})`);
      const folder = vscode.Uri.joinPath(context.globalStorageUri, "updates");
      await vscode.workspace.fs.createDirectory(folder);
      const target = vscode.Uri.joinPath(folder, `markdown-studio-${release.version}.vsix`);
      await vscode.workspace.fs.writeFile(target, new Uint8Array(await response.arrayBuffer()));
      log?.info(`Installing ${target.fsPath}`);
      await vscode.commands.executeCommand("workbench.extensions.installExtension", target);
      log?.info(`Installed ${release.version}`);
      return target;
    },
  );
  void vscode.workspace.fs.delete(file).then(undefined, () => undefined);
  const reload = await vscode.window.showInformationMessage(
    `Markdown Studio ${release.version} is installed. Reload to use it.`,
    "Reload Window",
  );
  if (reload) await vscode.commands.executeCommand("workbench.action.reloadWindow");
}
