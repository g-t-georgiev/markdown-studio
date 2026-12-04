import {
  checkedPath,
  WorkspaceError,
  type FileStat,
  type WorkspaceHost,
  type WorkspaceListing,
} from "../workspace/host.ts";
import type { FsRequest, ToExtension, ToWebview } from "./protocol.ts";

type FsAnswer = Extract<ToWebview, { type: "fs" }>;

const TYPES: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
};

/** The MIME type for a file name (an `<img>` needs it for SVG), or "". */
export function mimeType(path: string): string {
  return TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? "";
}

/**
 * The workspace folder, reached through the extension (`workspace.fs` there). Each call is a
 * message with an id; `answer` settles it when the extension replies.
 */
export class VsCodeHost implements WorkspaceHost {
  readonly name: string;
  private readonly post: (message: ToExtension) => void;
  private next = 0;
  private readonly waiting = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (err: Error) => void }
  >();

  constructor(name: string, post: (message: ToExtension) => void) {
    this.name = name;
    this.post = post;
  }

  /** An `fs` message from the extension. */
  answer(message: FsAnswer): void {
    const job = this.waiting.get(message.id);
    if (!job) return;
    this.waiting.delete(message.id);
    if (message.ok) job.resolve(message.value);
    else
      job.reject(
        message.code
          ? new WorkspaceError(message.code, message.message)
          : new Error(message.message),
      );
  }

  private call<T>(request: FsRequest): Promise<T> {
    const id = ++this.next;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.post({ type: "fs", id, request });
    });
  }

  list(): Promise<WorkspaceListing> {
    return this.call({ op: "list" });
  }

  read(path: string): Promise<string> {
    return this.call({ op: "read", path: checkedPath(path) });
  }

  async readBlob(path: string): Promise<Blob> {
    const bytes = await this.call<Uint8Array>({ op: "readBlob", path: checkedPath(path) });
    return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeType(path) });
  }

  async write(path: string, content: string | Blob): Promise<void> {
    const data =
      typeof content === "string" ? content : new Uint8Array(await content.arrayBuffer());
    await this.call({ op: "write", path: checkedPath(path), content: data });
  }

  stat(path: string): Promise<FileStat | null> {
    return this.call({ op: "stat", path: checkedPath(path) });
  }

  async remove(path: string, options?: { onlyIfEmpty?: boolean }): Promise<void> {
    await this.call({ op: "remove", path: checkedPath(path), onlyIfEmpty: options?.onlyIfEmpty });
  }

  async createFolder(path: string): Promise<void> {
    await this.call({ op: "createFolder", path: checkedPath(path) });
  }
}
