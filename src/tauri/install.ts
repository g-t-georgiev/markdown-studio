/**
 * Desktop set-up that has to happen before the rest of the app loads: `main.ts` imports this
 * first, so the file pickers exist when `fileService.ts` and `browserHost.ts` look for them.
 * Outside the desktop app it does nothing; the plugins load only inside it.
 */
import { inTauri } from "../platform.ts";
import { installFileSystemAccess, type NativeDialogs, type NativeFs } from "./fsAccess.ts";

const fsPlugin = () => import("@tauri-apps/plugin-fs");
const dialogPlugin = () => import("@tauri-apps/plugin-dialog");

const tauriFs: NativeFs = {
  async readDir(path) {
    return (await fsPlugin()).readDir(path);
  },
  async readFile(path) {
    return (await fsPlugin()).readFile(path);
  },
  async writeFile(path, data) {
    await (await fsPlugin()).writeFile(path, data);
  },
  async stat(path) {
    const fs = await fsPlugin();
    if (!(await fs.exists(path))) return null;
    const info = await fs.stat(path);
    return { isDirectory: info.isDirectory, size: info.size, mtime: info.mtime?.getTime() ?? 0 };
  },
  async mkdir(path) {
    await (await fsPlugin()).mkdir(path, { recursive: true });
  },
  async remove(path, recursive) {
    await (await fsPlugin()).remove(path, { recursive });
  },
};

const tauriDialogs: NativeDialogs = {
  async openFile({ defaultPath, filters }) {
    const picked = await (await dialogPlugin()).open({ defaultPath, filters, multiple: false });
    return typeof picked === "string" ? picked : null;
  },
  async saveFile({ defaultPath, filters }) {
    return (await dialogPlugin()).save({ defaultPath, filters });
  },
  async openFolder({ defaultPath }) {
    // recursive: the whole folder joins the file system scope, not only its top level.
    const picked = await (
      await dialogPlugin()
    ).open({ defaultPath, directory: true, recursive: true });
    return typeof picked === "string" ? picked : null;
  },
};

if (inTauri) installFileSystemAccess(tauriFs, tauriDialogs);
