import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSettingsPayload } from "../../../src/shared/infra/vscode";
import type { CurrentThemeSnapshotMessage } from "../../../src/shared/infra/vscodeBridge";
import { defaultTheme } from "../../../src/shared/model/models";

type MockWindow = {
  acquireVsCodeApi?: () => { postMessage: (message: unknown) => void };
  addEventListener?: (type: string, handler: EventListenerOrEventListenerObject) => void;
  removeEventListener?: (type: string, handler: EventListenerOrEventListenerObject) => void;
};

const getWindowTarget = () => globalThis as typeof globalThis & { window?: MockWindow };

afterEach(() => {
  vi.resetModules();
  const target = getWindowTarget();
  delete target.window;
});

describe("vscode bridge", () => {
  it("returns false when VS Code API is unavailable", async () => {
    const target = getWindowTarget();
    target.window = {};

    const bridge = await import("../../../src/shared/infra/vscodeBridge");

    expect(bridge.isRunningInVsCodeWebview()).toBe(false);
    bridge.postRevertThemeToVsCode();
  });

  it("posts expected message types when VS Code API exists", async () => {
    const postMessage = vi.fn();
    const target = getWindowTarget();
    target.window = {
      acquireVsCodeApi: () => ({ postMessage }),
    };

    const bridge = await import("../../../src/shared/infra/vscodeBridge");

    bridge.postApplyThemeToVsCode(buildSettingsPayload(defaultTheme));
    bridge.postRevertThemeToVsCode();
    bridge.postRequestCurrentThemeSnapshotToVsCode();

    expect(postMessage).toHaveBeenNthCalledWith(1, {
      type: "apply-theme",
      payload: buildSettingsPayload(defaultTheme),
    });
    expect(postMessage).toHaveBeenNthCalledWith(2, { type: "revert-theme" });
    expect(postMessage).toHaveBeenNthCalledWith(3, { type: "request-current-theme-snapshot" });
  });

  it("recovers when VS Code API appears after initial unavailable state", async () => {
    const target = getWindowTarget();
    target.window = {};

    const bridge = await import("../../../src/shared/infra/vscodeBridge");
    expect(bridge.isRunningInVsCodeWebview()).toBe(false);

    const postMessage = vi.fn();
    target.window.acquireVsCodeApi = () => ({ postMessage });

    expect(bridge.isRunningInVsCodeWebview()).toBe(true);
    bridge.postRevertThemeToVsCode();
    expect(postMessage).toHaveBeenCalledWith({ type: "revert-theme" });
  });

  it("retries API acquisition after temporary acquire failure", async () => {
    const postMessage = vi.fn();
    const acquire = vi
      .fn<() => { postMessage: (message: unknown) => void }>()
      .mockImplementationOnce(() => {
        throw new Error("not ready");
      })
      .mockImplementation(() => ({ postMessage }));

    const target = getWindowTarget();
    target.window = { acquireVsCodeApi: acquire };

    const bridge = await import("../../../src/shared/infra/vscodeBridge");

    expect(bridge.isRunningInVsCodeWebview()).toBe(false);
    expect(bridge.isRunningInVsCodeWebview()).toBe(true);
    bridge.postRevertThemeToVsCode();
    expect(postMessage).toHaveBeenCalledWith({ type: "revert-theme" });
    expect(acquire).toHaveBeenCalledTimes(2);
  });

  it("ignores malformed VS Code API objects without postMessage", async () => {
    const target = getWindowTarget();
    const acquire = vi.fn(
      () => ({ invalid: true }) as unknown as { postMessage: (message: unknown) => void },
    );
    target.window = {
      acquireVsCodeApi: acquire,
    };

    const bridge = await import("../../../src/shared/infra/vscodeBridge");

    expect(bridge.isRunningInVsCodeWebview()).toBe(false);
    bridge.postApplyThemeToVsCode(buildSettingsPayload(defaultTheme));
    bridge.postRevertThemeToVsCode();
    bridge.postRequestCurrentThemeSnapshotToVsCode();
    expect(acquire).toHaveBeenCalledTimes(4);
  });

  it("subscribes to incoming current-theme snapshot messages", async () => {
    const listeners = new Map<string, EventListener>();
    const addEventListener = vi.fn((type: string, handler: EventListenerOrEventListenerObject) => {
      listeners.set(type, handler as EventListener);
    });
    const removeEventListener = vi.fn((type: string) => {
      listeners.delete(type);
    });
    const target = getWindowTarget();
    target.window = {
      addEventListener,
      removeEventListener,
    } as unknown as MockWindow;

    const bridge = await import("../../../src/shared/infra/vscodeBridge");
    const handler = vi.fn<(message: CurrentThemeSnapshotMessage) => void>();
    const unsubscribe = bridge.subscribeToVsCodeBridgeMessages(handler);

    expect(addEventListener).toHaveBeenCalledWith("message", expect.any(Function));
    const registered = listeners.get("message") as EventListener;
    registered(
      new MessageEvent("message", {
        data: {
          type: "current-theme-snapshot",
          payload: { name: "Current Theme Snapshot" },
        },
      }),
    );

    expect(handler).toHaveBeenCalledWith({
      type: "current-theme-snapshot",
      payload: { name: "Current Theme Snapshot" },
    });

    unsubscribe();
    expect(removeEventListener).toHaveBeenCalledWith("message", registered);
  });

  it("normalizes and filters malformed bridge snapshot messages", async () => {
    const listeners = new Map<string, EventListener>();
    const target = getWindowTarget();
    target.window = {
      addEventListener: (type, handler) => {
        listeners.set(type, handler as EventListener);
      },
      removeEventListener: (type) => {
        listeners.delete(type);
      },
    };

    const bridge = await import("../../../src/shared/infra/vscodeBridge");
    const handler = vi.fn<(message: CurrentThemeSnapshotMessage) => void>();
    bridge.subscribeToVsCodeBridgeMessages(handler);

    const registered = listeners.get("message") as EventListener;
    registered(new MessageEvent("message", { data: { type: "ignored" } }));
    registered(new MessageEvent("message", { data: { type: "current-theme-snapshot" } }));
    registered(
      new MessageEvent("message", {
        data: { type: "current-theme-snapshot-error", error: 42 },
      }),
    );

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({
      type: "current-theme-snapshot-error",
      error: undefined,
    });
  });

  it("returns a noop unsubscribe when message listener APIs are unavailable", async () => {
    const target = getWindowTarget();
    target.window = {};

    const bridge = await import("../../../src/shared/infra/vscodeBridge");
    const unsubscribe = bridge.subscribeToVsCodeBridgeMessages(vi.fn());

    expect(unsubscribe).toBeTypeOf("function");
    expect(() => unsubscribe()).not.toThrow();
  });
});
