import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scrubSentryUrl } from "../../../src/instrument";

describe("Sentry instrumentation", () => {
  it("does not block the first React render on Sentry", () => {
    const source = readFileSync("src/main.tsx", "utf8");

    expect(source).toContain('import { scheduleSentryInitialization } from "@/instrument";');
    expect(source).not.toContain("await initializeSentry()");
    expect(source).not.toContain("sentryRootOptions");
    expect(source.indexOf("createRoot(")).toBeLessThan(
      source.indexOf("scheduleSentryInitialization()"),
    );
  });

  it("keeps browser monitoring gated by public env with Session Replay disabled and PII scrubbed", () => {
    const source = readFileSync("src/instrument.ts", "utf8");

    expect(source).toContain("VITE_SENTRY_DSN");
    expect(source).toContain('import("@sentry/react")');
    expect(source).toContain("requestIdleCallback");
    expect(source).toContain("setTimeout");
    // v0.1 ships error capture only: no browser tracing.
    expect(source).not.toContain("browserTracingIntegration(");
    expect(source).toContain("delete event.user");
    expect(source).toContain("beforeSend");
    expect(source).toContain("beforeSendTransaction");
    expect(source).toContain("scrubSentryUrl");
    expect(source).not.toContain("replayIntegration");
    expect(source).not.toContain("replaysSessionSampleRate");
    expect(source).not.toContain("replaysOnErrorSampleRate");
  });

  it("scrubs OAuth codes and share recipe query parameters from Sentry URLs", () => {
    expect(scrubSentryUrl("https://huefy.tech/studio?code=secret&huefy_auth_state=abc#hash")).toBe(
      "https://huefy.tech/studio",
    );
    expect(scrubSentryUrl("/studio?recipe=eyJzY2hlbWEiOjF9")).toBe("/studio");
    expect(scrubSentryUrl(undefined)).toBeUndefined();
  });

  it("uploads source maps only when Vercel has Sentry build env", () => {
    const source = readFileSync("vite.config.ts", "utf8");

    expect(source).toContain("SENTRY_AUTH_TOKEN");
    expect(source).toContain("SENTRY_ORG");
    expect(source).toContain("SENTRY_PROJECT");
    expect(source).toContain("sentryVitePlugin");
    expect(source).toContain("filesToDeleteAfterUpload");
    expect(source).toContain('sourcemap: sentryUploadEnabled ? "hidden" : false');
  });
});
