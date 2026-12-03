/**
 * Small modal dialogs (`<dialog>`), for choices `confirm()` cannot express (Save / Don't
 * save / Cancel) and for text input with a preview of what will change.
 */

export interface DialogButton<T> {
  label: string;
  value: T;
  primary?: boolean;
}

export interface DialogOptions<T> {
  title: string;
  /** Plain text, or nodes for richer content (lists of changes). */
  body?: string | Node[];
  buttons: DialogButton<T>[];
  /** A text field: its value is passed to `validate` and returned with the choice. */
  input?: {
    value: string;
    label: string;
    /** Select this part of the value initially (e.g. the name without its extension). */
    select?: [number, number];
    /** A message when the value cannot be used, or null. */
    validate?: (value: string) => string | null;
  };
}

export interface DialogResult<T> {
  value: T;
  text: string;
}

/** Show a modal dialog. Resolves to the chosen button (and the input's text), or null on Escape. */
export function showDialog<T>(opts: DialogOptions<T>): Promise<DialogResult<T> | null> {
  const dialog = document.createElement("dialog");
  dialog.className = "app-dialog";
  const form = document.createElement("form");
  form.method = "dialog";
  const title = document.createElement("h2");
  title.textContent = opts.title;
  form.append(title);

  if (opts.body !== undefined) {
    const body = document.createElement("div");
    body.className = "app-dialog-body";
    if (typeof opts.body === "string") body.textContent = opts.body;
    else body.append(...opts.body);
    form.append(body);
  }

  let input: HTMLInputElement | null = null;
  const error = document.createElement("p");
  error.className = "app-dialog-error";
  error.hidden = true;
  if (opts.input) {
    const label = document.createElement("label");
    label.textContent = opts.input.label;
    input = document.createElement("input");
    input.type = "text";
    input.value = opts.input.value;
    input.spellcheck = false;
    label.append(input);
    form.append(label, error);
  }

  const buttons = document.createElement("div");
  buttons.className = "app-dialog-buttons";
  opts.buttons.forEach((b, i) => {
    const button = document.createElement("button");
    button.type = "submit";
    button.value = String(i);
    button.textContent = b.label;
    if (b.primary) button.className = "primary";
    buttons.append(button);
  });
  form.append(buttons);
  dialog.append(form);
  document.body.append(dialog);

  const check = (): boolean => {
    const message = input && opts.input?.validate ? opts.input.validate(input.value) : null;
    error.textContent = message ?? "";
    error.hidden = !message;
    return !message;
  };
  input?.addEventListener("input", check);

  return new Promise((resolve) => {
    let chosen: number | null = null;
    form.addEventListener("submit", (e) => {
      const submitter = (e as SubmitEvent).submitter as HTMLButtonElement | null;
      // Enter in the text field submits with the primary button.
      const index = submitter
        ? Number(submitter.value)
        : Math.max(
            0,
            opts.buttons.findIndex((b) => b.primary),
          );
      if (opts.buttons[index]?.primary && !check()) {
        e.preventDefault();
        return;
      }
      chosen = index;
    });
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(
        chosen === null ? null : { value: opts.buttons[chosen].value, text: input?.value ?? "" },
      );
    });
    dialog.showModal();
    if (input) {
      input.focus();
      const [from, to] = opts.input?.select ?? [0, input.value.length];
      input.setSelectionRange(from, to);
    } else buttons.querySelector<HTMLButtonElement>(".primary")?.focus();
  });
}

/** "Save changes to X?": resolves to what the user chose, "cancel" on Escape. */
export async function askToSave(name: string): Promise<"save" | "discard" | "cancel"> {
  const result = await showDialog({
    title: `Save changes to ${name}?`,
    body: "Your changes will be lost if you don't save them.",
    buttons: [
      { label: "Save", value: "save" as const, primary: true },
      { label: "Don't save", value: "discard" as const },
      { label: "Cancel", value: "cancel" as const },
    ],
  });
  return result?.value ?? "cancel";
}

/** Ask for a name or path. Resolves to the text, or null if cancelled. */
export async function askText(
  title: string,
  label: string,
  value: string,
  opts: {
    action?: string;
    select?: [number, number];
    validate?: (v: string) => string | null;
  } = {},
): Promise<string | null> {
  const result = await showDialog({
    title,
    input: { value, label, select: opts.select, validate: opts.validate },
    buttons: [
      { label: opts.action ?? "OK", value: true, primary: true },
      { label: "Cancel", value: false },
    ],
  });
  return result?.value ? result.text.trim() : null;
}
