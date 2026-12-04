import { ChangeSet } from "@codemirror/state";
import { minimalChange } from "../compat/fixes.ts";

export interface TextEdit {
  from: number;
  to: number;
  insert: string;
}

/** An edit sent to VS Code: `version` is the document version it applies to. */
export interface OutgoingEdit extends TextEdit {
  id: number;
  version: number;
}

/**
 * Keeps the webview's copy of a document in step with VS Code's.
 *
 * - `confirmed` is the text VS Code is known to have, at `version`.
 * - Each edit has an id; VS Code's answer names it, so a late answer cannot affect a newer edit.
 * - Local edits go out one at a time, as the minimal change from `confirmed` to the current
 *   text, tagged with `version`. While one is in flight, further typing waits and goes out
 *   with the next one.
 * - VS Code answers `ack` (applied as sent), `document` (applied, but something else changed
 *   too, or a change from elsewhere), or `reject` (VS Code changed first; the local edits are
 *   sent again on top of the new text).
 * - A change from elsewhere is merged with local edits not yet confirmed, so typing is never
 *   lost and the cursor stays where it was.
 */
export class DocumentSync {
  private confirmed: string;
  private version: number;
  /** The text an edit in flight will produce, or null. */
  private inflight: string | null = null;
  private inflightId = 0;
  private nextId = 1;
  private readonly send: (edit: OutgoingEdit) => void;

  constructor(text: string, version: number, send: (edit: OutgoingEdit) => void) {
    this.confirmed = text;
    this.version = version;
    this.send = send;
  }

  get pending(): boolean {
    return this.inflight !== null;
  }

  /** The text changed locally. */
  changed(current: string): void {
    if (this.inflight !== null) return; // goes out with the next edit
    const change = minimalChange(this.confirmed, current);
    if (!change) return;
    this.inflight = current;
    this.inflightId = this.nextId++;
    this.send({ ...change, id: this.inflightId, version: this.version });
  }

  /** VS Code's version of the document if `text` is exactly what VS Code has, else null. */
  versionOf(text: string): number | null {
    return this.inflight === null && text === this.confirmed ? this.version : null;
  }

  /** Start again from VS Code's text, dropping local edits (VS Code refused one). */
  reset(text: string, version: number): void {
    this.confirmed = text;
    this.version = version;
    this.inflight = null;
  }

  /** VS Code applied edit `id` exactly, giving `version`. */
  ack(id: number, version: number, current: string): void {
    if (this.inflight === null || id !== this.inflightId) return;
    this.confirmed = this.inflight;
    this.version = version;
    this.inflight = null;
    this.changed(current);
  }

  /** VS Code did not apply edit `id` (it changed first; a `document` came before this). */
  reject(id: number, current: string): void {
    if (this.inflight === null || id !== this.inflightId) return;
    this.inflight = null;
    this.changed(current);
  }

  /**
   * VS Code's text at `version`. `applied`: the id of the edit in flight if this text includes
   * it (VS Code applied it and something else changed too). Returns the changes to make to
   * `current`, the local text, so it matches VS Code's plus the local edits not yet confirmed.
   * Call `changed` afterwards to send those local edits again.
   */
  received(text: string, version: number, current: string, applied?: number): TextEdit[] {
    if (version <= this.version) return [];
    const base =
      applied !== undefined && applied === this.inflightId && this.inflight !== null
        ? this.inflight
        : this.confirmed;
    this.confirmed = text;
    this.version = version;
    this.inflight = null;
    const remote = minimalChange(base, text);
    if (!remote) return [];
    const local = minimalChange(base, current);
    const remoteSet = ChangeSet.of([remote], base.length);
    // VS Code's change, expressed on the local text (local insertions at the same spot stay first).
    const onCurrent = local ? remoteSet.map(ChangeSet.of([local], base.length), true) : remoteSet;
    const edits: TextEdit[] = [];
    onCurrent.iterChanges((from, to, _fromB, _toB, inserted) =>
      edits.push({ from, to, insert: inserted.toString() }),
    );
    return edits;
  }
}
