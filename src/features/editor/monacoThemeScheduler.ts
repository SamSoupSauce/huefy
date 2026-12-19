type TimerId = ReturnType<typeof setTimeout>;

type MonacoThemeRefreshSchedulerOptions = {
  delayMs?: number;
  requestFrame: (callback: FrameRequestCallback) => number;
  cancelFrame: (id: number) => void;
  setTimer: (callback: () => void, delayMs: number) => TimerId;
  clearTimer: (id: TimerId) => void;
};

export const MONACO_THEME_REFRESH_DELAY_MS = 0;

export const createMonacoThemeRefreshScheduler = ({
  delayMs = MONACO_THEME_REFRESH_DELAY_MS,
  requestFrame,
  cancelFrame,
  setTimer,
  clearTimer,
}: MonacoThemeRefreshSchedulerOptions) => {
  let queued: (() => void) | null = null;
  let timerId: TimerId | null = null;
  let frameId: number | null = null;

  const clearScheduledFrame = () => {
    if (frameId === null) return;
    cancelFrame(frameId);
    frameId = null;
  };

  const clearScheduledTimer = () => {
    if (timerId === null) return;
    clearTimer(timerId);
    timerId = null;
  };

  const runQueued = () => {
    const next = queued;
    queued = null;
    next?.();
  };

  const scheduleFrame = () => {
    timerId = null;
    clearScheduledFrame();
    frameId = requestFrame(() => {
      frameId = null;
      runQueued();
    });
  };

  const cancel = () => {
    clearScheduledTimer();
    clearScheduledFrame();
    queued = null;
  };

  return {
    schedule(next: () => void) {
      queued = next;
      if (timerId !== null || frameId !== null) return;
      if (delayMs <= 0) {
        scheduleFrame();
        return;
      }
      timerId = setTimer(scheduleFrame, delayMs);
    },
    flush() {
      clearScheduledTimer();
      clearScheduledFrame();
      runQueued();
    },
    cancel,
    dispose: cancel,
  };
};
