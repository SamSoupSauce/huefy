import type { ThemePayload } from "../protocol/stateGuards";

export type LiveApplyDropReason = "superseded" | "cleared" | "disposed";

type LatestOnlyLiveApplyQueueOptions<T> = {
  apply: (payload: T) => Promise<void>;
  onError?: (error: unknown, payload: T) => void;
  onDrop?: (payload: T, reason: LiveApplyDropReason) => void;
};

export const createLatestOnlyLiveApplyQueue = <T = ThemePayload>({
  apply,
  onError,
  onDrop,
}: LatestOnlyLiveApplyQueueOptions<T>) => {
  let pendingPayload: T | null = null;
  const exclusiveQueue: Array<() => Promise<void>> = [];
  let running: Promise<void> | null = null;
  let disposed = false;

  const dropPending = (reason: LiveApplyDropReason) => {
    if (pendingPayload === null) return;
    const dropped = pendingPayload;
    pendingPayload = null;
    onDrop?.(dropped, reason);
  };

  const drain = async () => {
    while (exclusiveQueue.length > 0 || (!disposed && pendingPayload !== null)) {
      if (exclusiveQueue.length > 0) {
        const nextExclusive = exclusiveQueue.shift();
        if (nextExclusive) {
          await nextExclusive();
        }
        continue;
      }

      if (disposed || pendingPayload === null) {
        break;
      }

      const nextPayload = pendingPayload;
      pendingPayload = null;
      try {
        await apply(nextPayload);
      } catch (error) {
        onError?.(error, nextPayload);
      }
    }
  };

  const start = () => {
    if (running) return;
    running = drain().finally(() => {
      running = null;
      if (exclusiveQueue.length > 0 || (!disposed && pendingPayload !== null)) {
        start();
      }
    });
  };

  return {
    enqueue(payload: T) {
      if (disposed) {
        onDrop?.(payload, "disposed");
        return;
      }
      if (pendingPayload !== null) {
        onDrop?.(pendingPayload, "superseded");
      }
      pendingPayload = payload;
      start();
    },

    clearPending() {
      dropPending("cleared");
    },

    runExclusive<R>(action: () => Promise<R>): Promise<R> {
      if (disposed) {
        return Promise.reject(new Error("Huefy: live apply queue disposed"));
      }
      dropPending("cleared");

      return new Promise<R>((resolve, reject) => {
        exclusiveQueue.push(async () => {
          try {
            const result = await action();
            resolve(result);
          } catch (error) {
            reject(error);
          }
        });
        start();
      });
    },

    dispose() {
      disposed = true;
      dropPending("disposed");
    },

    isDisposed() {
      return disposed;
    },

    async waitForIdle() {
      while (running) {
        await running;
      }
    },
  };
};
