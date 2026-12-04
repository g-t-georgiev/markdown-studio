/** The desktop window: its title, and closing it with unsaved changes. Desktop app only. */
const windowApi = () => import("@tauri-apps/api/window");

/** Show `title` in the window's title bar (and the taskbar). */
export async function setWindowTitle(title: string): Promise<void> {
  await (await windowApi()).getCurrentWindow().setTitle(title);
}

/**
 * Ask `canClose` before the window closes (its close button, Alt+F4, quitting). The window
 * stays open unless it resolves true.
 */
export async function guardWindowClose(canClose: () => Promise<boolean>): Promise<void> {
  const win = (await windowApi()).getCurrentWindow();
  await win.onCloseRequested(async (event) => {
    if (!(await canClose())) event.preventDefault();
  });
}
