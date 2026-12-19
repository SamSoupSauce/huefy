import { describe, expect, it, vi } from "vitest";
import { createMonacoThemeRefreshScheduler } from "../../../src/features/editor/monacoThemeScheduler";

describe("Monaco theme refresh scheduler", () => {
  it("coalesces rapid theme refreshes into the next frame", () => {
    vi.useFakeTimers();
    const frameCallbacks = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    const calls: string[] = [];
    const scheduler = createMonacoThemeRefreshScheduler({
      requestFrame: (callback) => {
        frameId += 1;
        frameCallbacks.set(frameId, callback);
        return frameId;
      },
      cancelFrame: (id) => {
        frameCallbacks.delete(id);
      },
      setTimer: (callback, delay) => globalThis.setTimeout(callback, delay),
      clearTimer: (id) => globalThis.clearTimeout(id),
    });

    scheduler.schedule(() => calls.push("first"));
    scheduler.schedule(() => calls.push("second"));
    scheduler.schedule(() => calls.push("latest"));

    expect(calls).toEqual([]);
    expect(frameCallbacks.size).toBe(1);
    frameCallbacks.get(frameId)?.(performance.now());

    expect(calls).toEqual(["latest"]);
    vi.useRealTimers();
  });

  it("flushes pending theme refreshes immediately", () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    const scheduler = createMonacoThemeRefreshScheduler({
      requestFrame: () => 1,
      cancelFrame: () => {},
      setTimer: (callback, delay) => globalThis.setTimeout(callback, delay),
      clearTimer: (id) => globalThis.clearTimeout(id),
    });

    scheduler.schedule(() => calls.push("latest"));
    scheduler.flush();
    vi.runAllTimers();

    expect(calls).toEqual(["latest"]);
    vi.useRealTimers();
  });
});
