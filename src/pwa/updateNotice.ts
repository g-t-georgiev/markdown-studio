import type { UpdateUi } from "./updates.ts";

/**
 * The update notice: a small box in the corner, never in the way of the document. Reload is
 * the only action; closing it leaves the update for the next launch.
 */
export function updateNotice(): UpdateUi {
  let box: HTMLElement | null = null;
  const show = (message: string, reload: () => void) => {
    box?.remove();
    box = document.createElement("div");
    box.className = "update-notice";
    box.setAttribute("role", "status");
    const text = document.createElement("span");
    text.textContent = message;
    const button = document.createElement("button");
    button.className = "primary";
    button.textContent = "Reload";
    // Unsaved changes make the browser ask first (main.ts guards unload), so it may not happen.
    button.addEventListener("click", reload);
    const close = document.createElement("button");
    close.className = "close";
    close.title = "Later";
    close.setAttribute("aria-label", "Later");
    close.textContent = "×";
    close.addEventListener("click", () => {
      box?.remove();
      box = null;
    });
    box.append(text, button, close);
    document.body.append(box);
  };
  return {
    ready: (reload) => show("A new version of Markdown Studio is ready.", reload),
    updatedElsewhere: () =>
      show("Markdown Studio was updated in another window.", () => location.reload()),
  };
}
