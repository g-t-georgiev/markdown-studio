export interface MenuItem {
  label: string;
  run: () => void;
  danger?: boolean;
}

let open: HTMLElement | null = null;

function close(): void {
  open?.remove();
  open = null;
}

/** A small floating menu at `at`; closes on choice, Escape, or a click elsewhere. */
export function showMenu(items: MenuItem[], at: { x: number; y: number }): void {
  close();
  const menu = document.createElement("div");
  menu.className = "context-menu";
  menu.setAttribute("role", "menu");
  for (const item of items) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = item.label;
    b.setAttribute("role", "menuitem");
    if (item.danger) b.classList.add("danger");
    b.addEventListener("click", () => {
      close();
      item.run();
    });
    menu.append(b);
  }
  menu.addEventListener("keydown", (e) => {
    const buttons = [...menu.querySelectorAll<HTMLButtonElement>("button")];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") close();
    else if (e.key === "ArrowDown") buttons[(i + 1) % buttons.length].focus();
    else if (e.key === "ArrowUp") buttons[(i - 1 + buttons.length) % buttons.length].focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  document.body.append(menu);
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(at.x, innerWidth - rect.width - 8)}px`;
  menu.style.top = `${Math.min(at.y, innerHeight - rect.height - 8)}px`;
  open = menu;
  menu.querySelector<HTMLButtonElement>("button")?.focus();
  setTimeout(() =>
    document.addEventListener("pointerdown", function outside(e) {
      if (open && !open.contains(e.target as Node)) close();
      if (!open) document.removeEventListener("pointerdown", outside);
    }),
  );
}
