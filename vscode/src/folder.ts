import * as vscode from "vscode";
import type { FsErrorCode, FsRequest, ToWebview } from "../../src/vscode/protocol.ts";
import { checkedPath, listFolder, WorkspaceError } from "../../src/workspace/host.ts";

/** The folder a document's webview can reach: its workspace folder, or else its own folder. */
export interface Folder {
  root: vscode.Uri;
  name: string;
  /** The document's path inside it. */
  path: string;
}

export function folderOf(document: vscode.TextDocument): Folder | null {
  const uri = document.uri;
  if (uri.scheme === "untitled") return null;
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(uri);
  const root = workspaceFolder?.uri ?? vscode.Uri.joinPath(uri, "..");
  const rootPath = driveLower(root.path);
  const base = rootPath.endsWith("/") ? rootPath : `${rootPath}/`;
  const path = driveLower(uri.path);
  if (!path.startsWith(base)) return null;
  return {
    root,
    name: workspaceFolder?.name ?? rootPath.slice(rootPath.lastIndexOf("/") + 1),
    path: path.slice(base.length),
  };
}

/**
 * A Windows path with its drive letter in lower case. A document's URI and its workspace
 * folder's can differ there (`/C:/…` and `/c:/…`), which would leave the document folderless.
 */
function driveLower(path: string): string {
  return path.replace(/^\/([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}:`);
}

export function uriOf(folder: Folder, path: string): vscode.Uri {
  return vscode.Uri.joinPath(folder.root, ...checkedPath(path).split("/"));
}

/** The open document for `uri`, if VS Code has one (its text may be unsaved). */
function openDocument(uri: vscode.Uri): vscode.TextDocument | undefined {
  const key = uri.toString();
  return vscode.workspace.textDocuments.find((d) => d.uri.toString() === key);
}

function errorCode(err: unknown): FsErrorCode | undefined {
  if (err instanceof WorkspaceError) return err.code;
  if (err instanceof vscode.FileSystemError) {
    if (err.code === "FileNotFound" || err.code === "EntryNotFound") return "not-found";
    if (err.code === "FileExists" || err.code === "EntryExists") return "exists";
  }
  return undefined;
}

async function stat(folder: Folder, path: string) {
  const uri = uriOf(folder, path);
  try {
    const info = await vscode.workspace.fs.stat(uri);
    if (info.type & vscode.FileType.Directory) return null;
    // An open document with unsaved changes: its text is what `read` returns, so the
    // index must see a new "modification" whenever it changes.
    const document = openDocument(uri);
    const modified = document?.isDirty ? info.mtime + document.version / 1000 : info.mtime;
    return { modified, size: info.size };
  } catch (err) {
    if (errorCode(err) === "not-found") return null;
    throw err;
  }
}

async function perform(folder: Folder, request: FsRequest): Promise<unknown> {
  const fs = vscode.workspace.fs;
  switch (request.op) {
    case "list":
      return listFolder(async (path) => {
        const uri = path ? uriOf(folder, path) : folder.root;
        return (await fs.readDirectory(uri)).map(([name, type]) => ({
          name,
          folder: (type & vscode.FileType.Directory) !== 0,
        }));
      });
    case "read": {
      const uri = uriOf(folder, request.path);
      const document = openDocument(uri);
      if (document) return document.getText();
      return new TextDecoder().decode(await fs.readFile(uri));
    }
    case "readBlob":
      // A plain Uint8Array: `readFile` gives a Node Buffer, whose toJSON turns it into
      // `{type: "Buffer", data}` before VS Code can pass it to the webview as bytes.
      return new Uint8Array(await fs.readFile(uriOf(folder, request.path)));
    case "write": {
      const uri = uriOf(folder, request.path);
      const document = openDocument(uri);
      if (document && typeof request.content === "string") {
        // Open in VS Code: edit the document (undoable, saved by the user), as a rename would.
        const edit = new vscode.WorkspaceEdit();
        const end = document.lineAt(document.lineCount - 1).range.end;
        edit.replace(uri, new vscode.Range(new vscode.Position(0, 0), end), request.content);
        if (!(await vscode.workspace.applyEdit(edit)))
          throw new Error(`Could not edit ${request.path}`);
        return null;
      }
      await fs.createDirectory(vscode.Uri.joinPath(uri, ".."));
      const bytes =
        typeof request.content === "string"
          ? new TextEncoder().encode(request.content)
          : request.content;
      await fs.writeFile(uri, bytes);
      return null;
    }
    case "stat":
      return stat(folder, request.path);
    case "remove": {
      const uri = uriOf(folder, request.path);
      if (request.onlyIfEmpty) {
        const info = await fs.stat(uri);
        if (info.type & vscode.FileType.Directory && (await fs.readDirectory(uri)).length)
          throw new WorkspaceError("not-empty", `${request.path} is not empty`);
      }
      try {
        await fs.delete(uri, { recursive: true, useTrash: true });
      } catch (err) {
        if (errorCode(err) === "not-found") throw err;
        await fs.delete(uri, { recursive: true, useTrash: false }); // no trash on this file system
      }
      return null;
    }
    case "createFolder":
      await fs.createDirectory(uriOf(folder, request.path));
      return null;
  }
}

/** Answer an `fs` request from the webview. */
export async function answerFs(
  folder: Folder | null,
  id: number,
  request: FsRequest,
): Promise<Extract<ToWebview, { type: "fs" }>> {
  try {
    if (!folder) throw new Error("This document is not in a folder.");
    return { type: "fs", id, ok: true, value: await perform(folder, request) };
  } catch (err) {
    return {
      type: "fs",
      id,
      ok: false,
      code: errorCode(err),
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
