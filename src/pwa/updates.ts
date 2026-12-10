/**
 * Updates of the installed web app. A new version's service worker installs in the background
 * (with everything it needs offline) and then waits, so open windows keep the version they
 * started with. Then the user is told, and **Reload** switches over right away instead of on
 * the next launch after every window has closed.
 */

/** The message that tells a waiting worker to take over (see serviceWorker.ts). */
export const SKIP_WAITING = "skip-waiting";

/** How often a long-open window asks for a new version (opening the app always does). */
export const UPDATE_CHECK_MS = 60 * 60 * 1000;

export interface UpdateUi {
  /** A new version is installed and waiting; `reload` switches to it. */
  ready(reload: () => void): void;
  /** Another window switched to a new version; this one still runs the old one. */
  updatedElsewhere(): void;
}

/** The parts of a ServiceWorker this needs (an EventTarget with a state). */
export interface WorkerLike extends EventTarget {
  readonly state: string;
  postMessage(message: unknown): void;
}

/** The parts of a ServiceWorkerRegistration this needs. */
export interface RegistrationLike extends EventTarget {
  readonly installing: WorkerLike | null;
  readonly waiting: WorkerLike | null;
}

/** The parts of navigator.serviceWorker this needs. */
export interface ContainerLike extends EventTarget {
  readonly controller: unknown;
}

/**
 * Tell `ui` when a new version is ready, and reload once it took over at the user's request.
 * A first install (no controller yet) is not an update, so it says nothing.
 */
export function watchForUpdates(
  container: ContainerLike,
  registration: RegistrationLike,
  ui: UpdateUi,
  reload: () => void,
): void {
  let requested = false;
  let offered: WorkerLike | null = null;
  const offer = (worker: WorkerLike) => {
    if (!container.controller || offered === worker) return;
    offered = worker;
    ui.ready(() => {
      requested = true;
      worker.postMessage(SKIP_WAITING);
    });
  };

  // Downloaded during an earlier visit, still waiting.
  if (registration.waiting) offer(registration.waiting);
  registration.addEventListener("updatefound", () => {
    const worker = registration.installing;
    worker?.addEventListener("statechange", () => {
      if (worker.state === "installed") offer(worker);
    });
  });
  container.addEventListener("controllerchange", () => {
    if (requested) reload();
    else ui.updatedElsewhere();
  });
}
