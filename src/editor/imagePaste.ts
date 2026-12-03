import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  altText,
  embedImage,
  imageFileName,
  imageMarkdown,
  isGenericName,
} from "../files/images.ts";

export interface ImageHost {
  /**
   * Save the image beside the document. Resolves to the saved file's name, null if the user
   * cancelled, or undefined if it cannot be saved (the image is then embedded instead).
   */
  save(image: File, suggestedName: string): Promise<string | null | undefined>;
  /** Show a saved image in the preview for this session (the preview cannot read the folder). */
  remember(path: string, image: File): void;
  /** Report a failure to the user. */
  onError(err: unknown): void;
}

/** Above this size, ask before embedding the image in the document as base64. */
const EMBED_WARN_BYTES = 1024 * 1024;

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Could not read the image"));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the image"));
    reader.readAsDataURL(file);
  });
}

export function imageFiles(list: FileList | null | undefined): File[] {
  return [...(list ?? [])].filter((f) => f.type.startsWith("image/"));
}

/** Insert `files` at `pos` (or the selection): saved beside the document, else embedded. */
export async function insertImages(
  view: EditorView,
  files: File[],
  host: ImageHost,
  pos?: number,
): Promise<void> {
  for (const file of files) {
    try {
      const name = isGenericName(file.name) ? imageFileName(file.type) : file.name;
      const alt = altText(file.name);
      const saved = await host.save(file, name);
      if (saved === null) continue; // cancelled
      const sel = view.state.selection.main;
      const from = pos === undefined ? sel.from : Math.min(pos, view.state.doc.length);
      const to = pos === undefined ? sel.to : from;
      if (saved !== undefined) {
        host.remember(saved, file);
        const insert = imageMarkdown(alt, saved);
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor: from + insert.length },
          scrollIntoView: true,
          userEvent: "input.paste",
        });
      } else {
        if (
          file.size > EMBED_WARN_BYTES &&
          !confirm(
            `This image is ${(file.size / 1024 / 1024).toFixed(1)} MB. Without a saved document to ` +
              "put it beside, it is embedded in the text. Embed it anyway?",
          )
        )
          continue;
        const source = view.state.doc.toString();
        const { changes, cursor } = embedImage(source, from, to, alt, await readAsDataUrl(file));
        view.dispatch({
          changes,
          selection: { anchor: cursor },
          scrollIntoView: true,
          userEvent: "input.paste",
        });
      }
      if (pos !== undefined) pos = view.state.selection.main.head;
    } catch (err) {
      host.onError(err);
    }
  }
}

/** Paste or drop image files into the editor. */
export function imagePaste(host: ImageHost): Extension {
  return EditorView.domEventHandlers({
    paste(event, view) {
      const files = imageFiles(event.clipboardData?.files);
      if (!files.length) return false;
      event.preventDefault();
      void insertImages(view, files, host);
      return true;
    },
    drop(event, view) {
      const files = imageFiles(event.dataTransfer?.files);
      if (!files.length) return false;
      event.preventDefault();
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? undefined;
      void insertImages(view, files, host, pos);
      return true;
    },
  });
}
