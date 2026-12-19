// A failed Vite modulepreload can stay in WebKit's memory cache after a
// document reload (WebKit bug 270357). Keep the normal preload waterfall
// fast, and retry only the failed requests from the specific route loader.
const PRELOAD_LINK = 'link[rel="modulepreload"]';
const REVALIDATE_LIMIT = 8;
const REVALIDATE_TIMEOUT_MS = 1600;

type ResourceStatus = Pick<PerformanceEntry, "name"> & {
  responseStatus?: number;
  decodedBodySize?: number;
};

export function failedModulePreloads(
  hrefs: readonly string[],
  timings: readonly ResourceStatus[],
  assets: URL,
) {
  if (!["https:", "http:"].includes(assets.protocol)) return [];
  const byUrl = new Map<string, ResourceStatus>();
  const successful = new Set<string>();
  for (const timing of timings) {
    const status = timing.responseStatus;
    if (
      (status !== undefined && status >= 200 && status < 400) ||
      (status === undefined && (timing.decodedBodySize ?? 0) > 0)
    )
      successful.add(timing.name);
    byUrl.set(timing.name, timing);
  }
  const failed: string[] = [];
  const empty: string[] = [];
  for (const href of new Set(hrefs)) {
    let url: URL;
    try {
      url = new URL(href, assets);
    } catch {
      continue;
    }
    if (
      url.origin !== assets.origin ||
      !url.pathname.startsWith(assets.pathname) ||
      !/^[a-zA-Z0-9_-]+\.js$/.test(url.pathname.slice(assets.pathname.length)) ||
      url.search ||
      url.hash ||
      successful.has(url.href)
    )
      continue;
    const timing = byUrl.get(url.href);
    if (!timing) continue; // Untimed (including still in flight) is not evidence of failure.
    const status = timing.responseStatus;
    if (status !== undefined && status >= 400) failed.push(url.href);
    else if ((status === undefined || status === 0) && timing.decodedBodySize === 0)
      empty.push(url.href);
  }
  return [...failed, ...empty].slice(0, REVALIDATE_LIMIT);
}

class PreloadFailure extends Error {
  readonly assets: readonly string[];
  constructor(cause: unknown, assets: readonly string[]) {
    super("A Huefy route could not load its preloaded assets", { cause });
    this.assets = assets;
  }
}

export function withPreloadRecovery<Module>(load: () => Promise<Module>) {
  return () => {
    if (import.meta.env.BASE_URL === "./" || typeof document === "undefined") return load();
    const previous = new Set(document.querySelectorAll<HTMLLinkElement>(PRELOAD_LINK));

    // Vite inserts its preload links synchronously when the loader is called.
    // Only this call's links qualify, not earlier views or other requests.
    const loading = load();
    const hrefs = Array.from(document.querySelectorAll<HTMLLinkElement>(PRELOAD_LINK))
      .filter((link) => !previous.has(link))
      .map((link) => link.href);
    return loading.catch((cause: unknown) => {
      const root = new URL("assets/", new URL(import.meta.env.BASE_URL, window.location.href));
      const failed =
        root.origin === window.location.origin
          ? failedModulePreloads(hrefs, performance.getEntriesByType("resource"), root)
          : [];
      if (failed.length) throw new PreloadFailure(cause, failed);
      throw cause;
    });
  };
}

export async function revalidatePreloadedAssets(error: Error | undefined) {
  if (!(error instanceof PreloadFailure)) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REVALIDATE_TIMEOUT_MS);
  try {
    await Promise.allSettled(
      error.assets.map(async (url) => {
        const response = await fetch(url, {
          cache: "reload",
          mode: "same-origin",
          redirect: "error",
          signal: controller.signal,
        });
        if (response.ok) await response.arrayBuffer();
      }),
    );
  } finally {
    clearTimeout(timer);
  }
}
