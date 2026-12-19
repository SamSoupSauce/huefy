import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createSentryInitOptions,
  scrubSentryBreadcrumb,
  scrubSentryEvent,
  scrubSentryString,
  scrubSentryUrl,
} from "../../../src/instrument";

const DELETE_TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";
const THEME_ID = "4f7f15d4-52d8-4e62-8f38-fb6f16d38a21";
const HANDLE = "alice.dev";
const RECIPE = "eyJzY2hlbWEiOjEsImh1ZSI6MTYyLCJtb29kIjoic2FmZSJ9";
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEifQ.c2lnbmF0dXJlLXZhbHVl";
const EMAIL = "alice@example.com";

/** Every secret that must never appear anywhere in a serialized Sentry payload. */
const LEAKS = [
  DELETE_TOKEN,
  THEME_ID,
  HANDLE,
  RECIPE,
  JWT,
  EMAIL,
  "recipe=",
  "code=oauth-secret",
  "huefy_auth_state",
  "#section",
  "/Users/alice",
  "/home/bob",
  "C:\\\\Users\\\\carol",
  "session=abc",
  "My Secret Theme Title",
  "203.0.113.7",
];

const expectNoLeaks = (payload: unknown) => {
  const serialized = JSON.stringify(payload);
  for (const leak of LEAKS) {
    expect(serialized, `leaked ${leak}`).not.toContain(leak);
  }
};

describe("Sentry.init privacy options", () => {
  it("opts out of SDK v11 dataCollection defaults and scrubs breadcrumbs before buffering", () => {
    const source = readFileSync("src/instrument.ts", "utf8");
    expect(source).toContain("dataCollection: {");
    for (const option of [
      "userInfo: false",
      "cookies: false",
      "httpHeaders: false",
      "httpBodies: []",
      "urlQueryParams: false",
      "stackFrameVariables: false",
    ]) {
      expect(source).toContain(option);
    }
    expect(source).toContain("beforeBreadcrumb(breadcrumb)");
    expect(source).toContain("return scrubSentryBreadcrumb(breadcrumb)");
  });

  it("ships error capture only: browser tracing is off and spans/transactions are killed", () => {
    const source = readFileSync("src/instrument.ts", "utf8");
    for (const tracingOption of [
      "browserTracingIntegration",
      "tracesSampleRate",
      "tracesSampler",
      "tracePropagationTargets",
      "VITE_SENTRY_TRACES_SAMPLE_RATE",
    ]) {
      expect(source).not.toContain(`${tracingOption}:`);
      expect(source).not.toContain(`${tracingOption}(`);
    }
    const options = createSentryInitOptions();
    expect(options.integrations).toBeUndefined();
    expect(options.tracesSampleRate).toBeUndefined();
    expect(options.tracesSampler).toBeUndefined();
    expect(options.tracePropagationTargets).toBeUndefined();
    expect(options.ignoreSpans?.length).toBeGreaterThan(0);
    // `beforeSendTransaction` only runs with `traceLifecycle: "static"`; it must drop everything.
    expect(options.beforeSendTransaction?.({ type: "transaction" } as never, {})).toBeNull();
  });

  it("scrubs streamed span names and typed OTel attributes in beforeSendSpan", () => {
    const span = createSentryInitOptions().beforeSendSpan?.({
      trace_id: "0123456789abcdef0123456789abcdef",
      span_id: "0123456789abcdef",
      name: `GET /profile/${HANDLE}?recipe=${RECIPE}`,
      start_timestamp: 1,
      status: "ok",
      is_segment: true,
      attributes: {
        "url.full": {
          type: "string",
          value: `https://huefy.tech/theme/${THEME_ID}?recipe=${RECIPE}#section`,
        },
        "url.path": `/profile/${HANDLE}`,
        "http.route": `/theme/${THEME_ID}`,
        "url.query": `recipe=${RECIPE}`,
        "url.fragment": "section",
        "http.request.header.referer": [`https://huefy.tech/profile/${HANDLE}`],
        "sentry.op": "http.client",
      },
    });
    expect(span?.name).toBe("GET /profile/:handle");
    expect(span?.attributes).toEqual({
      "url.full": { type: "string", value: "https://huefy.tech/theme/:id" },
      "url.path": "/profile/:handle",
      "http.route": "/theme/:id",
      "sentry.op": "http.client",
    });
    expectNoLeaks(span);
  });
});

describe("scrubSentryUrl", () => {
  it("strips query and hash from absolute and relative URLs", () => {
    expect(scrubSentryUrl(`https://huefy.tech/studio?recipe=${RECIPE}#section`)).toBe(
      "https://huefy.tech/studio",
    );
    expect(scrubSentryUrl("/studio?code=oauth-secret&huefy_auth_state=x")).toBe("/studio");
    expect(scrubSentryUrl("studio#section")).toBe("studio");
    expect(scrubSentryUrl(undefined)).toBeUndefined();
  });

  it("drops userinfo from absolute URLs", () => {
    expect(scrubSentryUrl("https://alice:pw@huefy.tech/themes")).toBe("https://huefy.tech/themes");
  });

  it("redacts profile handles and theme ids in paths", () => {
    expect(scrubSentryUrl(`https://huefy.tech/profile/${HANDLE}?tab=likes`)).toBe(
      "https://huefy.tech/profile/:handle",
    );
    expect(scrubSentryUrl(`/theme/${THEME_ID}#top`)).toBe("/theme/:id");
    expect(scrubSentryUrl(`https://huefy.tech/og/theme/${THEME_ID}.png`)).toBe(
      "https://huefy.tech/og/theme/:id",
    );
    expect(scrubSentryUrl("/themes?page=2")).toBe("/themes");
  });

  it("redacts local OS user paths", () => {
    expect(scrubSentryUrl("file:///Users/alice/project/src/main.tsx")).toBe(
      "file:///Users/:user/project/src/main.tsx",
    );
    expect(scrubSentryUrl("/home/bob/app/index.js")).toBe("/home/:user/app/index.js");
    expect(scrubSentryString("at C:\\Users\\carol\\app\\index.js:1:2")).toBe(
      "at C:\\Users\\:user\\app\\index.js:1:2",
    );
  });
});

describe("scrubSentryString", () => {
  it("redacts URLs, tokens, JWTs, emails, and paths inside free text", () => {
    const text = [
      `Failed to fetch https://huefy.tech/studio?recipe=${RECIPE}`,
      `while opening /profile/${HANDLE} and /theme/${THEME_ID}?x=1`,
      `token ${DELETE_TOKEN} Authorization: Bearer ${JWT}`,
      `contact ${EMAIL} in /Users/alice/dev`,
    ].join(" ");
    const scrubbed = scrubSentryString(text);
    expectNoLeaks(scrubbed);
    expect(scrubbed).toContain("https://huefy.tech/studio");
    expect(scrubbed).toContain("/profile/:handle");
    expect(scrubbed).toContain("/theme/:id");
    expect(scrubbed).toContain("[redacted-token]");
    expect(scrubbed).toContain("Bearer [redacted]");
    expect(scrubbed).toContain("[redacted-email]");
  });

  it("leaves ordinary messages readable", () => {
    expect(scrubSentryString("TypeError: Cannot read properties of undefined")).toBe(
      "TypeError: Cannot read properties of undefined",
    );
  });
});

describe("scrubSentryBreadcrumb", () => {
  it("drops ui.input breadcrumbs entirely", () => {
    expect(
      scrubSentryBreadcrumb({
        category: "ui.input",
        message: "input[name=title] My Secret Theme Title",
      }),
    ).toBeNull();
  });

  it("scrubs navigation, fetch, and console breadcrumbs", () => {
    const navigation = scrubSentryBreadcrumb({
      category: "navigation",
      data: {
        from: `/studio?recipe=${RECIPE}`,
        to: `/profile/${HANDLE}#section`,
      },
    });
    expect(navigation?.data).toEqual({ from: "/studio", to: "/profile/:handle" });

    const fetchCrumb = scrubSentryBreadcrumb({
      category: "fetch",
      message: `POST /api/theme-delete?token=${DELETE_TOKEN}`,
      data: {
        method: "POST",
        url: `https://project.supabase.co/rest/v1/themes?id=eq.${THEME_ID}`,
        status_code: 404,
        nested: { href: `https://huefy.tech/theme/${THEME_ID}`, list: [`mail ${EMAIL}`] },
      },
    });
    expectNoLeaks(fetchCrumb);
    expect(fetchCrumb?.data?.url).toBe("https://project.supabase.co/rest/v1/themes");
    expect(fetchCrumb?.data?.status_code).toBe(404);

    const consoleCrumb = scrubSentryBreadcrumb({
      category: "console",
      message: `publish ok ${DELETE_TOKEN}`,
      data: { arguments: ["publish ok", { deleteToken: DELETE_TOKEN, theme: THEME_ID }] },
    });
    expectNoLeaks(consoleCrumb);
  });
});

describe("scrubSentryEvent", () => {
  const buildEvent = () => ({
    message: `Delete failed for /theme/${THEME_ID}`,
    transaction: `/profile/${HANDLE}`,
    user: { id: "user-1", email: EMAIL, ip_address: "203.0.113.7", username: HANDLE },
    request: {
      url: `https://huefy.tech/studio?recipe=${RECIPE}&code=oauth-secret#section`,
      query_string: `recipe=${RECIPE}`,
      headers: { Authorization: `Bearer ${JWT}`, Referer: `https://huefy.tech/profile/${HANDLE}` },
      cookies: { session: "session=abc" },
      data: { title: "My Secret Theme Title", deleteToken: DELETE_TOKEN },
      env: { REMOTE_ADDR: "203.0.113.7" },
    },
    breadcrumbs: [
      { category: "ui.input", message: "My Secret Theme Title" },
      { category: "navigation", data: { from: "/", to: `/theme/${THEME_ID}?ref=share` } },
      { category: "xhr", data: { url: `/api/og?handle=${HANDLE}&title=x` } },
    ],
    spans: [
      {
        op: "http.client",
        description: `GET https://huefy.tech/profile/${HANDLE}?recipe=${RECIPE}`,
        data: {
          url: `https://huefy.tech/theme/${THEME_ID}?huefy_auth_state=1`,
          "http.url": `https://huefy.tech/studio?recipe=${RECIPE}`,
          "http.query": `?recipe=${RECIPE}`,
          "http.fragment": "#section",
          "navigation.from": `/studio?code=oauth-secret`,
          "navigation.to": `/profile/${HANDLE}`,
        },
      },
    ],
    contexts: {
      trace: {
        trace_id: "0123456789abcdef0123456789abcdef",
        data: { url: `/theme/${THEME_ID}#section` },
      },
      browser: { name: "Chrome", url: `https://huefy.tech/profile/${HANDLE}?x=1` },
      response: { status_code: 500, url: `https://huefy.tech/api/theme-delete?t=${DELETE_TOKEN}` },
    },
    tags: { route: `/profile/${HANDLE}`, url: `https://huefy.tech/studio?recipe=${RECIPE}` },
    extra: { payload: { deleteToken: DELETE_TOKEN, email: EMAIL, note: `owner ${EMAIL}` } },
    exception: {
      values: [
        {
          type: "Error",
          value: `Theme delete failed for ${THEME_ID} with ${DELETE_TOKEN} at /Users/alice/dev`,
          stacktrace: {
            frames: [
              {
                filename: "https://huefy.tech/assets/index-abc123.js?v=1#section",
                abs_path: "file:///Users/alice/huefy/src/main.tsx",
              },
              { filename: "/home/bob/huefy/app.js", abs_path: "C:\\Users\\carol\\huefy\\app.js" },
            ],
          },
        },
      ],
    },
  });

  it("removes user, request credentials, and every sensitive URL/handle/token", () => {
    const event = scrubSentryEvent(buildEvent());

    expect(event).not.toHaveProperty("user");
    expect(event.request).toEqual({ url: "https://huefy.tech/studio" });
    expect(event.transaction).toBe("/profile/:handle");
    expect(event.breadcrumbs).toHaveLength(2);
    expect(event.breadcrumbs.some((crumb) => crumb.category === "ui.input")).toBe(false);
    expect(event.spans[0]?.data).toEqual({
      url: "https://huefy.tech/theme/:id",
      "http.url": "https://huefy.tech/studio",
      "navigation.from": "/studio",
      "navigation.to": "/profile/:handle",
    });
    expect(event.spans[0]?.description).toBe("GET https://huefy.tech/profile/:handle");
    expect(event.contexts.trace.data.url).toBe("/theme/:id");
    expect(event.contexts.trace.trace_id).toBe("0123456789abcdef0123456789abcdef");
    expect(event.contexts.response.status_code).toBe(500);
    expect(event.exception.values[0]?.stacktrace.frames[0]).toEqual({
      filename: "https://huefy.tech/assets/index-abc123.js",
      abs_path: "file:///Users/:user/huefy/src/main.tsx",
    });
    expectNoLeaks(event);
  });

  it("scrubs span payloads and OTel URL keys defensively", () => {
    const transaction = scrubSentryEvent({
      type: "transaction",
      transaction: `/theme/${THEME_ID}`,
      request: { url: `https://huefy.tech/theme/${THEME_ID}?recipe=${RECIPE}` },
      spans: [
        {
          op: "navigation",
          description: `https://huefy.tech/profile/${HANDLE}?recipe=${RECIPE}#section`,
          data: {
            "url.full": `https://huefy.tech/studio?recipe=${RECIPE}`,
            "url.path": `profile/${HANDLE}`,
            "url.query": `recipe=${RECIPE}`,
            "url.fragment": "section",
            "http.route": `/theme/${THEME_ID}`,
            "http.target": `/profile/${HANDLE}?recipe=${RECIPE}`,
          },
        },
      ],
      contexts: { trace: { data: { "url.full": `https://huefy.tech/profile/${HANDLE}#section` } } },
    });
    expect(transaction.transaction).toBe("/theme/:id");
    expect(transaction.request.url).toBe("https://huefy.tech/theme/:id");
    expect(transaction.spans[0]?.data).toEqual({
      "url.full": "https://huefy.tech/studio",
      "url.path": "profile/:handle",
      "http.route": "/theme/:id",
      "http.target": "/profile/:handle",
    });
    expect(transaction.contexts.trace.data["url.full"]).toBe("https://huefy.tech/profile/:handle");
    expectNoLeaks(transaction);
  });
});

describe("real @sentry/react SDK with an in-memory transport", () => {
  const SDK_HANDLE = "alice.dev";
  const SDK_THEME_ID = "7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f";
  const SDK_RECIPE = "eyJmb28iOiJiYXIifQ";
  const PROFILE_URL = `https://huefy.tech/profile/${SDK_HANDLE}?recipe=${SDK_RECIPE}#hash`;
  const THEME_URL = `https://huefy.tech/theme/${SDK_THEME_ID}`;
  const DSN = "https://publickey@o0.ingest.sentry.io/0";

  /** Strings that must never appear in any raw envelope the SDK serializes. */
  const SDK_LEAKS = [
    SDK_HANDLE,
    SDK_THEME_ID,
    SDK_RECIPE,
    DELETE_TOKEN,
    EMAIL,
    "#hash",
    "recipe=",
    "session=abc",
    "Bearer ",
    "ui.input",
    "My Secret Theme Title",
    "/Users/alice",
    '"user":',
  ];

  type EnvelopeItem = { type: string; payload: Record<string, unknown> };
  type Captured = { raw: string; header: Record<string, unknown>; items: EnvelopeItem[] };

  const parseEnvelope = (raw: string): Captured => {
    const lines = raw.split("\n").filter(Boolean);
    const items: EnvelopeItem[] = [];
    for (let index = 1; index + 1 < lines.length; index += 2) {
      const itemHeader = JSON.parse(lines[index] ?? "{}") as { type: string };
      items.push({ type: itemHeader.type, payload: JSON.parse(lines[index + 1] ?? "{}") });
    }
    return { raw, header: JSON.parse(lines[0] ?? "{}"), items };
  };

  const setLocation = (documentStub: { location?: URL }, href: string) => {
    const url = new URL(href);
    documentStub.location = url;
    vi.stubGlobal("location", url);
  };

  const bootRealSdk = async (overrides: Record<string, unknown> = {}) => {
    const documentStub = Object.assign(new EventTarget(), {
      referrer: PROFILE_URL,
      cookie: "session=abc",
      visibilityState: "visible",
      location: undefined as URL | undefined,
    });
    vi.stubGlobal("document", documentStub);
    // Node has no `window` event target; give the SDK one for page/visibility listeners.
    const windowEvents = new EventTarget();
    vi.stubGlobal("addEventListener", windowEvents.addEventListener.bind(windowEvents));
    vi.stubGlobal("removeEventListener", windowEvents.removeEventListener.bind(windowEvents));
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh) HuefyTest/1.0" });
    vi.stubGlobal("history", {
      length: 1,
      state: null,
      pushState(_state: unknown, _unused: string, url?: string | URL | null) {
        if (url) setLocation(documentStub, String(url));
      },
      replaceState(_state: unknown, _unused: string, url?: string | URL | null) {
        if (url) setLocation(documentStub, String(url));
      },
    });
    setLocation(documentStub, PROFILE_URL);
    // Keep test output quiet while still letting the SDK wrap console for breadcrumbs.
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const Sentry = await import("@sentry/react");
    const envelopes: Captured[] = [];
    Sentry.init({
      ...createSentryInitOptions(),
      dsn: DSN,
      transport: (options) =>
        Sentry.createTransport(options, async (request) => {
          const raw =
            typeof request.body === "string"
              ? request.body
              : new TextDecoder().decode(request.body);
          envelopes.push(parseEnvelope(raw));
          return { statusCode: 200 };
        }),
      ...overrides,
    });
    return { Sentry, envelopes };
  };

  const recordSensitiveActivity = (Sentry: typeof import("@sentry/react")) => {
    Sentry.setUser({ id: "user-1", email: EMAIL, username: SDK_HANDLE, ip_address: "{{auto}}" });
    Sentry.setContext("otel", {
      "url.full": PROFILE_URL,
      "url.path": `/theme/${SDK_THEME_ID}`,
      "url.query": `recipe=${SDK_RECIPE}`,
      "url.fragment": "hash",
      "http.route": `/profile/${SDK_HANDLE}`,
      "http.target": `/theme/${SDK_THEME_ID}?recipe=${SDK_RECIPE}`,
      "http.url": PROFILE_URL,
      "document.location": PROFILE_URL,
    });
    Sentry.addBreadcrumb({
      category: "ui.input",
      message: "input[name=title] My Secret Theme Title",
    });
    Sentry.addBreadcrumb({
      category: "navigation",
      data: {
        from: `/studio?recipe=${SDK_RECIPE}`,
        to: `/profile/${SDK_HANDLE}?recipe=${SDK_RECIPE}#hash`,
      },
    });
    Sentry.addBreadcrumb({
      category: "fetch",
      type: "http",
      data: {
        method: "POST",
        url: `https://huefy.tech/api/theme-delete?token=${DELETE_TOKEN}#hash`,
        status_code: 500,
        "url.full": PROFILE_URL,
        "url.path": `/theme/${SDK_THEME_ID}`,
        "url.query": `recipe=${SDK_RECIPE}`,
        "url.fragment": "hash",
        "http.route": `/profile/${SDK_HANDLE}`,
        "http.request.header.authorization": `Bearer ${JWT}`,
        "http.request.header.cookie": "session=abc",
      },
    });
    // Real console instrumentation (the SDK wraps console.warn).
    console.warn(`publish ok token=${DELETE_TOKEN} at /Users/alice/app`);
  };

  afterEach(async () => {
    const Sentry = await import("@sentry/react");
    await Sentry.close(2000);
    for (const scope of [Sentry.getCurrentScope(), Sentry.getIsolationScope()]) {
      scope.setUser(null);
      scope.setContext("otel", null);
      scope.clearBreadcrumbs();
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("sends zero tracing envelopes and fully scrubbed error envelopes", async () => {
    const { Sentry, envelopes } = await bootRealSdk();
    expect(Sentry.SDK_VERSION).toBe("11.27.0");
    recordSensitiveActivity(Sentry);

    const spanCallbackRan = Sentry.startSpan(
      {
        name: `GET /profile/${SDK_HANDLE}?recipe=${SDK_RECIPE}`,
        op: "http.client",
        attributes: { "url.full": PROFILE_URL, "http.route": `/theme/${SDK_THEME_ID}` },
      },
      () => {
        Sentry.captureException(
          new TypeError(
            `Failed to load ${PROFILE_URL} for /Users/alice/huefy with token ${DELETE_TOKEN}`,
          ),
        );
        return true;
      },
    );
    expect(spanCallbackRan).toBe(true);

    // Drive a real history.pushState transition so Sentry's Breadcrumbs integration records it.
    globalThis.history.pushState({}, "", THEME_URL);
    Sentry.captureException(new Error(`Theme ${SDK_THEME_ID} failed to render`));
    await Sentry.flush(2000);

    const items = envelopes.flatMap((envelope) => envelope.items);
    expect(items.filter((item) => item.type === "transaction" || item.type === "span")).toEqual([]);
    expect(items.filter((item) => item.type === "profile" || item.type === "replay_event")).toEqual(
      [],
    );

    const events = items.filter((item) => item.type === "event").map((item) => item.payload);
    expect(events).toHaveLength(2);
    for (const envelope of envelopes) {
      expect(envelope.header.trace ?? {}).not.toHaveProperty("transaction");
      for (const leak of SDK_LEAKS)
        expect(envelope.raw, `envelope leaked ${leak}`).not.toContain(leak);
    }

    const [profileEvent, themeEvent] = events as Array<{
      request?: { url?: string; headers?: unknown };
      user?: unknown;
      contexts?: { otel?: Record<string, unknown> };
      breadcrumbs?: Array<{ category?: string; data?: Record<string, unknown>; message?: string }>;
      exception?: { values?: Array<{ type?: string; value?: string }> };
    }>;

    // Error monitoring still works: error types and safe route templates survive.
    expect(profileEvent?.exception?.values?.[0]?.type).toBe("TypeError");
    expect(profileEvent?.exception?.values?.[0]?.value).toContain(
      "Failed to load https://huefy.tech/profile/:handle",
    );
    expect(profileEvent?.request).toEqual({ url: "https://huefy.tech/profile/:handle" });
    expect(profileEvent?.contexts?.otel).toEqual({
      "url.full": "https://huefy.tech/profile/:handle",
      "url.path": "/theme/:id",
      "http.route": "/profile/:handle",
      "http.target": "/theme/:id",
      "http.url": "https://huefy.tech/profile/:handle",
      "document.location": "https://huefy.tech/profile/:handle",
    });
    expect(themeEvent?.exception?.values?.[0]?.type).toBe("Error");
    expect(themeEvent?.exception?.values?.[0]?.value).toBe("Theme :id failed to render");
    expect(themeEvent?.request).toEqual({ url: "https://huefy.tech/theme/:id" });

    for (const event of [profileEvent, themeEvent]) {
      expect(event).not.toHaveProperty("user");
      const categories = event?.breadcrumbs?.map((crumb) => crumb.category) ?? [];
      expect(categories).not.toContain("ui.input");
      expect(categories).toEqual(expect.arrayContaining(["navigation", "fetch", "console"]));
    }

    const fetchCrumb = profileEvent?.breadcrumbs?.find((crumb) => crumb.category === "fetch");
    expect(fetchCrumb?.data).toEqual({
      method: "POST",
      url: "https://huefy.tech/api/theme-delete",
      status_code: 500,
      "url.full": "https://huefy.tech/profile/:handle",
      "url.path": "/theme/:id",
      "http.route": "/profile/:handle",
    });
    const navigationCrumbs =
      themeEvent?.breadcrumbs?.filter((crumb) => crumb.category === "navigation") ?? [];
    expect(navigationCrumbs.map((crumb) => crumb.data)).toEqual(
      expect.arrayContaining([
        { from: "/studio", to: "/profile/:handle" },
        { from: "/profile/:handle", to: "/theme/:id" },
      ]),
    );
  });

  it("drops spans even if tracing were switched on by mistake (stream lifecycle)", async () => {
    const { Sentry, envelopes } = await bootRealSdk({ tracesSampleRate: 1 });

    Sentry.startSpan({ name: `navigation /profile/${SDK_HANDLE}`, op: "navigation" }, () => {
      Sentry.startSpan(
        { name: `GET ${PROFILE_URL}`, op: "http.client", attributes: { "url.full": PROFILE_URL } },
        () => {
          // Errors inside an (ignored) span must not inherit its raw name via the
          // envelope header's dynamic sampling context (`trace.transaction`).
          Sentry.captureException(new Error("kill-switch probe"));
        },
      );
    });
    await Sentry.flush(2000);

    const items = envelopes.flatMap((envelope) => envelope.items);
    expect(items.filter((item) => item.type === "transaction" || item.type === "span")).toEqual([]);
    expect(items.filter((item) => item.type === "event")).toHaveLength(1);
    for (const envelope of envelopes) {
      expect(envelope.header.trace ?? {}).not.toHaveProperty("transaction");
      for (const leak of SDK_LEAKS)
        expect(envelope.raw, `envelope leaked ${leak}`).not.toContain(leak);
    }
  });

  it("drops transactions even if static tracing were switched on by mistake", async () => {
    const { Sentry, envelopes } = await bootRealSdk({
      tracesSampleRate: 1,
      traceLifecycle: "static",
    });

    Sentry.startSpan(
      {
        name: `GET /profile/${SDK_HANDLE}?recipe=${SDK_RECIPE}`,
        op: "navigation",
        attributes: { "url.full": PROFILE_URL },
      },
      () => undefined,
    );
    Sentry.captureException(new Error("static kill-switch probe"));
    await Sentry.flush(2000);

    const items = envelopes.flatMap((envelope) => envelope.items);
    expect(items.filter((item) => item.type === "transaction" || item.type === "span")).toEqual([]);
    expect(items.filter((item) => item.type === "event")).toHaveLength(1);
    for (const envelope of envelopes) {
      expect(envelope.header.trace ?? {}).not.toHaveProperty("transaction");
      for (const leak of SDK_LEAKS)
        expect(envelope.raw, `envelope leaked ${leak}`).not.toContain(leak);
    }
  });
});
