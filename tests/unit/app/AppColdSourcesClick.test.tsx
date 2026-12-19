import { afterEach, describe, expect, it, vi } from "vitest";

const createEventWindow = () => {
  const listeners = new Map<string, Set<(event: Event) => void>>();
  return {
    addEventListener(name: string, fn: (event: Event) => void) {
      const set = listeners.get(name) ?? new Set();
      set.add(fn);
      listeners.set(name, set);
    },
    removeEventListener(name: string, fn: (event: Event) => void) {
      listeners.get(name)?.delete(fn);
    },
    dispatchEvent(event: Event) {
      for (const fn of [...(listeners.get(event.type) ?? [])]) {
        fn(event);
      }
      return true;
    },
  };
};

describe("App cold-first Sources click buffering", () => {
  afterEach(() => {
    vi.doUnmock("react");
    vi.doUnmock("@/app/controller/useAppController");
    vi.doUnmock("@/app/shell/AppShell");
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it("replays a cold-first huefy:open-dock event once when lazy BuilderPanel signals huefy:dock-ready", async () => {
    const win = createEventWindow();
    vi.stubGlobal("window", win);

    const layoutCleanups: Array<() => void> = [];
    vi.doMock("react", async () => {
      const actual = await vi.importActual<typeof import("react")>("react");
      return {
        ...actual,
        useLayoutEffect: (effect: () => void | (() => void)) => {
          const cleanup = effect();
          if (typeof cleanup === "function") layoutCleanups.push(cleanup);
        },
      };
    });
    vi.doMock("@/app/controller/useAppController", () => ({
      useAppController: () => ({}),
    }));
    vi.doMock("@/app/shell/AppShell", () => ({
      AppShell: () => null,
    }));

    const { default: App } = await import("../../../src/app/App");
    App();

    // User clicks "Choose base or sample theme" before lazy BuilderPanel mounts.
    const opener = { tagName: "BUTTON" } as unknown as HTMLElement;
    const coldDetail = { target: "themes", opener, keyboard: true };
    win.dispatchEvent(new CustomEvent("huefy:open-dock", { detail: coldDetail }));

    // Lazy BuilderPanel finishes loading: registers dock listener, then fires huefy:dock-ready.
    const received: unknown[] = [];
    const onOpenDock = (event: Event) => {
      received.push((event as CustomEvent).detail);
    };
    win.addEventListener("huefy:open-dock", onOpenDock);
    win.dispatchEvent(new Event("huefy:dock-ready"));

    expect(received).toEqual([coldDetail]);

    // Subsequent clicks after ready are handled directly once without extra replay.
    const warmDetail = { target: "themes", opener, keyboard: false };
    win.dispatchEvent(new CustomEvent("huefy:open-dock", { detail: warmDetail }));
    expect(received).toEqual([coldDetail, warmDetail]);

    // Unmounting App drops listeners cleanly.
    for (const cleanup of layoutCleanups) cleanup();
    win.removeEventListener("huefy:open-dock", onOpenDock);
  });

  it("does not leak a buffered cold click if App unmounts before BuilderPanel mounts", async () => {
    const win = createEventWindow();
    vi.stubGlobal("window", win);

    const layoutCleanups: Array<() => void> = [];
    vi.doMock("react", async () => {
      const actual = await vi.importActual<typeof import("react")>("react");
      return {
        ...actual,
        useLayoutEffect: (effect: () => void | (() => void)) => {
          const cleanup = effect();
          if (typeof cleanup === "function") layoutCleanups.push(cleanup);
        },
      };
    });
    vi.doMock("@/app/controller/useAppController", () => ({
      useAppController: () => ({}),
    }));
    vi.doMock("@/app/shell/AppShell", () => ({
      AppShell: () => null,
    }));

    const { default: App } = await import("../../../src/app/App");
    App();

    win.dispatchEvent(
      new CustomEvent("huefy:open-dock", { detail: { target: "themes", keyboard: false } }),
    );
    for (const cleanup of layoutCleanups) cleanup();

    const received: unknown[] = [];
    win.addEventListener("huefy:open-dock", (event) =>
      received.push((event as CustomEvent).detail),
    );
    win.dispatchEvent(new Event("huefy:dock-ready"));

    expect(received).toEqual([]);
  });
});
