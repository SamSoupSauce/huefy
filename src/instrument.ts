const sentryDsn = import.meta.env.VITE_SENTRY_DSN?.trim() ?? "";
const sentryEnvironment = import.meta.env.VITE_SENTRY_ENVIRONMENT?.trim() || import.meta.env.MODE;
const sentryRelease = import.meta.env.VITE_SENTRY_RELEASE?.trim() || undefined;

const sentryEnabled = Boolean(sentryDsn);

type SentryModule = typeof import("@sentry/react");
type SentryInitOptions = import("@sentry/react").BrowserOptions;
let sentryScheduled = false;

const REDACTED = "[redacted]";
const MAX_SCRUB_DEPTH = 8;

/** Absolute URLs with an explicit `scheme://` (single-letter drive letters excluded). */
const ABSOLUTE_URL_RE = /^[a-z][a-z0-9+.-]+:\/\//i;
const EMBEDDED_URL_RE = /\b[a-z][a-z0-9+.-]+:\/\/[^\s"'<>()`]+/gi;
const PATH_QUERY_RE = /(\/[^\s?#"'<>()`]*)[?#][^\s"'<>()`]*/g;

/**
 * Dynamic path segments that identify a person or a published theme, with or
 * without a leading slash (some span attributes carry relative paths).
 */
const PATH_REDACTIONS: Array<[RegExp, string]> = [
  [/(^|\/)profile\/[^/?#\s"'<>()`]+/g, "$1profile/:handle"],
  [/(^|\/)theme\/[^/?#\s"'<>()`]+/g, "$1theme/:id"],
];

/** Local OS account names leaking through file paths or stack frames. */
const LOCAL_PATH_REDACTIONS: Array<[RegExp, string]> = [
  [/\/Users\/[^/\s"'<>()`]+/g, "/Users/:user"],
  [/\/home\/[^/\s"'<>()`]+/g, "/home/:user"],
  [/\b([A-Za-z]):\\+Users\\+[^\\\s"'<>()`]+/g, "$1:\\Users\\:user"],
];

const SECRET_REDACTIONS: Array<[RegExp, string]> = [
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]"],
  // JWTs and base64url JSON blobs such as share `recipe=` payloads.
  [/\beyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+){0,2}/g, REDACTED],
  // Anonymous delete tokens: exactly 43 base64url characters.
  // (No lookbehind: older Safari would fail to parse this module.)
  [/(^|[^A-Za-z0-9_-])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g, "$1[redacted-token]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[redacted-email]"],
  // Bare theme ids (UUIDs) in messages; Sentry trace/span ids have no dashes.
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, ":id"],
];

const applyRedactions = (value: string, redactions: Array<[RegExp, string]>) =>
  redactions.reduce((acc, [pattern, replacement]) => acc.replace(pattern, replacement), value);

const scrubPath = (path: string) =>
  applyRedactions(applyRedactions(path, PATH_REDACTIONS), LOCAL_PATH_REDACTIONS);

export const scrubSentryUrl = (rawUrl?: string): string | undefined => {
  if (!rawUrl || typeof rawUrl !== "string") return rawUrl;
  const trimmed = rawUrl.trim();
  if (ABSOLUTE_URL_RE.test(trimmed) || trimmed.startsWith("/")) {
    try {
      const parsed = new URL(trimmed, "https://huefy.tech");
      const path = scrubPath(parsed.pathname);
      if (!ABSOLUTE_URL_RE.test(trimmed)) return path;
      // Rebuild from origin parts so query, hash, and userinfo never survive.
      return `${parsed.protocol}//${parsed.host}${path}`;
    } catch {
      /* fall through to the string-only scrub */
    }
  }
  return scrubPath(trimmed.split(/[?#]/, 1)[0] ?? "");
};

/** Scrubs URLs, handles, theme ids, tokens, emails, and local paths inside free text. */
export const scrubSentryString = (value: string): string => {
  if (!value) return value;
  let next = value.replace(EMBEDDED_URL_RE, (match) => scrubSentryUrl(match) ?? "");
  next = next.replace(PATH_QUERY_RE, "$1");
  next = scrubPath(next);
  return applyRedactions(next, SECRET_REDACTIONS);
};

/**
 * Keys whose values are URLs or paths and must lose query/hash even without a
 * leading slash. Includes OpenTelemetry semantic-convention span attributes.
 */
const URL_KEYS = new Set([
  "url",
  "from",
  "to",
  "href",
  "target",
  "location",
  "document.location",
  "referer",
  "referrer",
  "route",
  "http.url",
  "http.target",
  "http.route",
  "url.full",
  "url.path",
  "url.template",
  "navigation.from",
  "navigation.to",
  "filename",
  "abs_path",
]);

/** Header attributes (`http.request.header.referer`, ...) can carry full URLs or credentials. */
const DROP_KEY_PREFIXES = ["http.request.header.", "http.response.header."];

/** Keys dropped outright: they only ever carry query strings or credentials. */
const DROP_KEYS = new Set([
  "query",
  "query_string",
  "http.query",
  "url.query",
  "http.fragment",
  "url.fragment",
  "cookie",
  "cookies",
  "set-cookie",
  "headers",
  "authorization",
  "password",
  "token",
  "deletetoken",
  "delete_token",
  "access_token",
  "refresh_token",
  "email",
  "ip_address",
  "user",
]);

const scrubUrlValue = (value: string) => scrubSentryString(scrubSentryUrl(value) ?? "");

const isUrlKey = (key: string) => URL_KEYS.has(key.toLowerCase());
const isDropKey = (key: string) => {
  const lower = key.toLowerCase();
  return DROP_KEYS.has(lower) || DROP_KEY_PREFIXES.some((prefix) => lower.startsWith(prefix));
};

const scrubValue = (value: unknown, key = "", depth = 0): unknown => {
  if (typeof value === "string") {
    return isUrlKey(key) ? scrubUrlValue(value) : scrubSentryString(value);
  }
  if (!value || typeof value !== "object" || depth >= MAX_SCRUB_DEPTH) return value;
  if (Array.isArray(value)) {
    return value.map((item) => scrubValue(item, key, depth + 1));
  }
  const record = value as Record<string, unknown>;
  for (const childKey of Object.keys(record)) {
    if (isDropKey(childKey)) {
      delete record[childKey];
      continue;
    }
    // Typed span attributes look like `{ "url.full": { type, value } }`:
    // the inner `value` inherits its parent's URL semantics.
    const effectiveKey = childKey === "value" && isUrlKey(key) ? key : childKey;
    record[childKey] = scrubValue(record[childKey], effectiveKey, depth + 1);
  }
  return record;
};

type LooseBreadcrumb = {
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
};

export const scrubSentryBreadcrumb = <T extends object>(breadcrumb: T): T | null => {
  const crumb = breadcrumb as LooseBreadcrumb;
  // Typed input (theme titles, handles) must never leave the browser.
  if (crumb.category === "ui.input") return null;
  if (typeof crumb.message === "string") {
    crumb.message = scrubSentryString(crumb.message);
  }
  if (crumb.data && typeof crumb.data === "object") {
    scrubValue(crumb.data);
  }
  return breadcrumb;
};

type LooseFrame = { filename?: string; abs_path?: string; vars?: unknown };
type LooseEvent = {
  user?: unknown;
  message?: unknown;
  logentry?: { message?: unknown; params?: unknown };
  transaction?: unknown;
  request?: {
    url?: unknown;
    query_string?: unknown;
    headers?: unknown;
    cookies?: unknown;
    data?: unknown;
    env?: unknown;
  };
  breadcrumbs?: unknown;
  spans?: Array<{ description?: unknown; data?: unknown }>;
  contexts?: unknown;
  tags?: unknown;
  extra?: unknown;
  exception?: {
    values?: Array<{ value?: unknown; stacktrace?: { frames?: LooseFrame[] } }>;
  };
};

export const scrubSentryEvent = <T extends object>(input: T): T => {
  const event = input as LooseEvent;
  delete event.user;

  if (event.request && typeof event.request === "object") {
    const request = event.request;
    delete request.query_string;
    delete request.headers;
    delete request.cookies;
    delete request.data;
    delete request.env;
    if (typeof request.url === "string") {
      request.url = scrubUrlValue(request.url);
    }
  }

  if (typeof event.transaction === "string") {
    event.transaction = scrubUrlValue(event.transaction);
  }
  if (typeof event.message === "string") {
    event.message = scrubSentryString(event.message);
  }
  if (event.logentry && typeof event.logentry === "object") {
    scrubValue(event.logentry);
  }

  if (Array.isArray(event.breadcrumbs)) {
    event.breadcrumbs = event.breadcrumbs
      .map((crumb: unknown) =>
        crumb && typeof crumb === "object" ? scrubSentryBreadcrumb(crumb) : crumb,
      )
      .filter((crumb: unknown) => crumb !== null);
  }

  if (Array.isArray(event.spans)) {
    for (const span of event.spans) {
      if (!span || typeof span !== "object") continue;
      if (typeof span.description === "string") {
        span.description = scrubSentryString(span.description);
      }
      if (span.data && typeof span.data === "object") {
        scrubValue(span.data);
      }
    }
  }

  if (event.contexts && typeof event.contexts === "object") scrubValue(event.contexts);
  if (event.tags && typeof event.tags === "object") scrubValue(event.tags);
  if (event.extra && typeof event.extra === "object") scrubValue(event.extra);

  for (const exception of event.exception?.values ?? []) {
    if (!exception || typeof exception !== "object") continue;
    if (typeof exception.value === "string") {
      exception.value = scrubSentryString(exception.value);
    }
    for (const frame of exception.stacktrace?.frames ?? []) {
      if (!frame || typeof frame !== "object") continue;
      if (typeof frame.filename === "string") frame.filename = scrubUrlValue(frame.filename);
      if (typeof frame.abs_path === "string") frame.abs_path = scrubUrlValue(frame.abs_path);
      if (frame.vars && typeof frame.vars === "object") scrubValue(frame.vars);
    }
  }

  return input;
};

/** Matches every non-empty span name, so `ignoreSpans` drops any span that might start. */
const ALL_SPANS = /[\s\S]+/;

/**
 * Sentry options for v0.1: error capture only.
 *
 * Browser tracing is OFF: no `browserTracingIntegration`, no `tracesSampleRate`/
 * `tracesSampler` (so the SDK creates only non-recording spans), and no
 * `tracePropagationTargets` (no `sentry-trace`/`baggage` request headers).
 * `ignoreSpans`, `beforeSendSpan`, and `beforeSendTransaction` are a
 * defense-in-depth kill switch in case anything ever starts a span anyway.
 *
 * Exported so tests can boot the real SDK with an in-memory transport.
 */
export const createSentryInitOptions = (): SentryInitOptions => ({
  dsn: sentryDsn,
  environment: sentryEnvironment,
  release: sentryRelease,
  // SDK v11 removed `sendDefaultPii`; its replacement `dataCollection`
  // defaults every category to ON, so opt out explicitly.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    stackFrameVariables: false,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
  },
  ignoreSpans: [ALL_SPANS],
  beforeBreadcrumb(breadcrumb) {
    return scrubSentryBreadcrumb(breadcrumb);
  },
  beforeSend(event) {
    return scrubSentryEvent(event);
  },
  // Streamed spans cannot be dropped here; scrub them in case one slips past `ignoreSpans`.
  beforeSendSpan(span) {
    span.name = scrubSentryString(span.name);
    scrubValue(span.attributes);
    return span;
  },
  // Only consulted with `traceLifecycle: "static"`; never send transactions in v0.1.
  beforeSendTransaction() {
    return null;
  },
});

const configureSentry = (Sentry: SentryModule) => {
  Sentry.init(createSentryInitOptions());
};

export const scheduleSentryInitialization = () => {
  if (!sentryEnabled || sentryScheduled || typeof window === "undefined") return;
  sentryScheduled = true;

  const loadSentry = () => {
    void import("@sentry/react").then(configureSentry).catch(() => undefined);
  };

  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(loadSentry, { timeout: 3000 });
    return;
  }

  globalThis.setTimeout(loadSentry, 1500);
};
