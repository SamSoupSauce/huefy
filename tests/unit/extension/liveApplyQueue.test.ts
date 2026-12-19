import { describe, expect, it } from "vitest";
import {
  createLatestOnlyLiveApplyQueue,
  type LiveApplyDropReason,
} from "../../../extensions/vscode/src/host/liveApplyQueue";
import type { ThemePayload } from "../../../extensions/vscode/src/protocol/stateGuards";

const makePayload = (name: string): ThemePayload => ({
  "workbench.colorCustomizations": { "editor.background": name },
  "editor.tokenColorCustomizations": {},
  "editor.semanticTokenColorCustomizations": {},
  "editor.fontFamily": undefined,
  "editor.fontSize": undefined,
  "editor.lineHeight": undefined,
  "editor.fontLigatures": undefined,
  "terminal.integrated.fontFamily": undefined,
  "terminal.integrated.fontSize": undefined,
  "terminal.integrated.lineHeight": undefined,
});

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe("latest-only live apply queue", () => {
  it("drops stale live payloads while an apply is still running", async () => {
    const first = deferred();
    const second = deferred();
    const applied: ThemePayload[] = [];
    const dropped: Array<{ bg: unknown; reason: LiveApplyDropReason }> = [];
    const queue = createLatestOnlyLiveApplyQueue({
      apply: async (payload) => {
        applied.push(payload);
        await (applied.length === 1 ? first.promise : second.promise);
      },
      onDrop: (payload, reason) => {
        dropped.push({ bg: payload["workbench.colorCustomizations"]["editor.background"], reason });
      },
    });

    queue.enqueue(makePayload("first"));
    queue.enqueue(makePayload("stale"));
    queue.enqueue(makePayload("latest"));

    expect(applied.map((payload) => payload["workbench.colorCustomizations"])).toEqual([
      { "editor.background": "first" },
    ]);

    first.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(applied.map((payload) => payload["workbench.colorCustomizations"])).toEqual([
      { "editor.background": "first" },
      { "editor.background": "latest" },
    ]);

    second.resolve();
    await queue.waitForIdle();
    expect(applied).toHaveLength(2);
    expect(dropped).toEqual([{ bg: "stale", reason: "superseded" }]);
  });

  it("can clear stale pending live payloads before an explicit apply", async () => {
    const first = deferred();
    const applied: ThemePayload[] = [];
    const queue = createLatestOnlyLiveApplyQueue({
      apply: async (payload) => {
        applied.push(payload);
        await first.promise;
      },
    });

    queue.enqueue(makePayload("first"));
    queue.enqueue(makePayload("stale"));
    queue.clearPending();

    first.resolve();
    await queue.waitForIdle();

    expect(applied.map((payload) => payload["workbench.colorCustomizations"])).toEqual([
      { "editor.background": "first" },
    ]);
  });

  it("orders exclusive barriers behind active live writes and ahead of new live updates", async () => {
    const live1 = deferred();
    const barrier1 = deferred();
    const events: string[] = [];

    const queue = createLatestOnlyLiveApplyQueue({
      apply: async (payload) => {
        const name = String(payload["workbench.colorCustomizations"]["editor.background"]);
        events.push(`live-start:${name}`);
        if (name === "live-1") {
          await live1.promise;
        }
        events.push(`live-end:${name}`);
      },
    });

    queue.enqueue(makePayload("live-1"));
    queue.enqueue(makePayload("live-stale-dropped"));

    const exclusivePromise = queue.runExclusive(async () => {
      events.push("barrier-1-start");
      await barrier1.promise;
      events.push("barrier-1-end");
      return "ok";
    });

    // Live update arriving while barrier is pending/running must wait behind all barriers.
    queue.enqueue(makePayload("live-after"));

    const secondBarrier = queue.runExclusive(async () => {
      events.push("barrier-2");
    });

    live1.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toEqual(["live-start:live-1", "live-end:live-1", "barrier-1-start"]);

    barrier1.resolve();
    await expect(exclusivePromise).resolves.toBe("ok");
    await secondBarrier;
    await queue.waitForIdle();

    // live-stale-dropped was cleared by barrier-1; live-after was cleared by barrier-2.
    expect(events).toEqual([
      "live-start:live-1",
      "live-end:live-1",
      "barrier-1-start",
      "barrier-1-end",
      "barrier-2",
    ]);
  });

  it("recovers cleanly after rejected exclusive actions without wedging the queue", async () => {
    const events: string[] = [];
    const queue = createLatestOnlyLiveApplyQueue({
      apply: async (payload) => {
        events.push(
          `live:${String(payload["workbench.colorCustomizations"]["editor.background"])}`,
        );
      },
    });

    await expect(
      queue.runExclusive(async () => {
        events.push("fail");
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    await queue.runExclusive(async () => {
      events.push("after-fail");
    });

    queue.enqueue(makePayload("live-ok"));
    await queue.waitForIdle();

    expect(events).toEqual(["fail", "after-fail", "live:live-ok"]);
  });

  it("drops pending live work on dispose and rejects subsequent exclusive barriers", async () => {
    const first = deferred();
    const applied: string[] = [];
    const dropped: Array<{ bg: unknown; reason: LiveApplyDropReason }> = [];

    const queue = createLatestOnlyLiveApplyQueue({
      apply: async (payload) => {
        const bg = String(payload["workbench.colorCustomizations"]["editor.background"]);
        applied.push(bg);
        if (bg === "in-flight") {
          await first.promise;
        }
      },
      onDrop: (payload, reason) => {
        dropped.push({ bg: payload["workbench.colorCustomizations"]["editor.background"], reason });
      },
    });

    queue.enqueue(makePayload("in-flight"));
    queue.enqueue(makePayload("pending-cancelled"));
    queue.dispose();
    queue.enqueue(makePayload("after-dispose"));

    expect(queue.isDisposed()).toBe(true);
    await expect(queue.runExclusive(async () => "nope")).rejects.toThrow("disposed");

    first.resolve();
    await queue.waitForIdle();

    expect(applied).toEqual(["in-flight"]);
    expect(dropped).toEqual([
      { bg: "pending-cancelled", reason: "disposed" },
      { bg: "after-dispose", reason: "disposed" },
    ]);
  });
});
