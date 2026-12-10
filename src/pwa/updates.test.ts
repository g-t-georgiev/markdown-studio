import { describe, expect, it } from "vite-plus/test";
import {
  SKIP_WAITING,
  watchForUpdates,
  type ContainerLike,
  type RegistrationLike,
  type WorkerLike,
} from "./updates.ts";

class FakeWorker extends EventTarget implements WorkerLike {
  state = "installing";
  messages: unknown[] = [];
  postMessage(message: unknown): void {
    this.messages.push(message);
  }
  become(state: string): void {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

class FakeRegistration extends EventTarget implements RegistrationLike {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  find(worker: FakeWorker): void {
    this.installing = worker;
    this.dispatchEvent(new Event("updatefound"));
  }
}

class FakeContainer extends EventTarget implements ContainerLike {
  controller: unknown;
  constructor(controlled: boolean) {
    super();
    this.controller = controlled ? {} : null;
  }
  takeOver(): void {
    this.dispatchEvent(new Event("controllerchange"));
  }
}

function setup(controlled = true) {
  const container = new FakeContainer(controlled);
  const registration = new FakeRegistration();
  const events: string[] = [];
  let reloadNow: (() => void) | null = null;
  const start = () =>
    watchForUpdates(
      container,
      registration,
      {
        ready: (reload) => {
          events.push("ready");
          reloadNow = reload;
        },
        updatedElsewhere: () => events.push("elsewhere"),
      },
      () => events.push("reloaded"),
    );
  return { container, registration, events, start, click: () => reloadNow?.() };
}

describe("app updates", () => {
  it("offers a new version once it is installed, and switches on Reload", () => {
    const { container, registration, events, start, click } = setup();
    start();
    const worker = new FakeWorker();
    registration.find(worker);
    expect(events).toEqual([]); // still downloading
    worker.become("installed");
    expect(events).toEqual(["ready"]);
    click();
    expect(worker.messages).toEqual([SKIP_WAITING]);
    container.takeOver();
    expect(events).toEqual(["ready", "reloaded"]);
  });

  it("offers a version that was already waiting from an earlier visit", () => {
    const { registration, events, start } = setup();
    registration.waiting = new FakeWorker();
    start();
    expect(events).toEqual(["ready"]);
  });

  it("says nothing on the first install", () => {
    const { registration, events, start } = setup(false);
    start();
    const worker = new FakeWorker();
    registration.find(worker);
    worker.become("installed");
    expect(events).toEqual([]);
  });

  it("tells a window that another one switched, without reloading it", () => {
    const { container, events, start } = setup();
    start();
    container.takeOver();
    expect(events).toEqual(["elsewhere"]);
  });
});
