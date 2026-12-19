type VsCodeApi = {
  postMessage: (message: unknown) => void;
  getState?: () => unknown;
  setState?: (state: unknown) => unknown;
};

declare global {
  interface Window {
    acquireVsCodeApi?: () => VsCodeApi;
  }
}

let cachedApi: VsCodeApi | null = null;
let cachedAcquireFn: (() => VsCodeApi) | null = null;

const isPlainRecord = (input: unknown): input is Record<string, unknown> =>
  Boolean(input) && typeof input === "object" && !Array.isArray(input);

const isVsCodeApi = (input: unknown): input is VsCodeApi => {
  if (!input || typeof input !== "object") return false;
  return typeof (input as { postMessage?: unknown }).postMessage === "function";
};

const getAcquireVsCodeApi = () => {
  if (typeof window === "undefined") return null;
  return typeof window.acquireVsCodeApi === "function" ? window.acquireVsCodeApi : null;
};

const getVsCodeBridgeApi = (): VsCodeApi | null => {
  const acquireVsCodeApi = getAcquireVsCodeApi();
  if (!acquireVsCodeApi) {
    cachedApi = null;
    cachedAcquireFn = null;
    return null;
  }

  if (cachedApi && cachedAcquireFn === acquireVsCodeApi) {
    return cachedApi;
  }

  try {
    const api = acquireVsCodeApi();
    if (!isVsCodeApi(api)) {
      cachedApi = null;
      cachedAcquireFn = null;
      return null;
    }
    cachedApi = api;
    cachedAcquireFn = acquireVsCodeApi;
    return api;
  } catch {
    cachedApi = null;
    cachedAcquireFn = null;
    return null;
  }
};

export const isVsCodeBridgeAvailable = () => getVsCodeBridgeApi() !== null;

export const postVsCodeBridgeMessage = (message: unknown): boolean => {
  const api = getVsCodeBridgeApi();
  if (!api) return false;
  try {
    api.postMessage(message);
    return true;
  } catch {
    return false;
  }
};

const getVsCodeWebviewState = (): unknown => {
  const api = getVsCodeBridgeApi();
  if (!api || typeof api.getState !== "function") return undefined;
  try {
    return api.getState();
  } catch {
    return undefined;
  }
};

export const getVsCodeWebviewNamespacedState = <T = unknown>(namespace: string): T | null => {
  if (!namespace) return null;
  const raw = getVsCodeWebviewState();
  if (!isPlainRecord(raw)) return null;
  if (!Object.prototype.hasOwnProperty.call(raw, namespace)) return null;
  const value = raw[namespace];
  return value === undefined ? null : (value as T);
};

export const setVsCodeWebviewNamespacedState = (namespace: string, value: unknown): boolean => {
  if (!namespace) return false;
  const api = getVsCodeBridgeApi();
  if (!api || typeof api.setState !== "function") return false;

  let existing: Record<string, unknown> = {};
  if (typeof api.getState === "function") {
    try {
      const current = api.getState();
      if (isPlainRecord(current)) {
        existing = { ...current };
      }
    } catch {
      existing = {};
    }
  }

  if (value === undefined) {
    delete existing[namespace];
  } else {
    existing[namespace] = value;
  }

  try {
    api.setState(existing);
    return true;
  } catch {
    return false;
  }
};
