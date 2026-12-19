import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  computeIpHash,
  createLikeHandler,
  extractClientIp,
  isAllowedOrigin,
  isValidUuid,
  normalizeClientIp,
  resolveLikeIpSecret,
  type LikeApiRequest,
  type LikeApiResponse,
} from "../../../api/like";

const VALID_THEME_ID = "4f7f15d4-52d8-4e62-8f38-fb6f16d38a21";

const makeResponse = () => {
  const headers: Record<string, string> = {};
  let body = "";
  const res: LikeApiResponse = {
    statusCode: 0,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    end(chunk = "") {
      body += chunk;
    },
  };
  return {
    res,
    headers,
    json: () => JSON.parse(body) as Record<string, unknown>,
    raw: () => body,
  };
};

const baseEnv = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-secret-key",
  HUEFY_LIKE_IP_SALT: "custom-ip-salt",
};

describe("api/like helpers", () => {
  it("validates UUIDs strictly", () => {
    expect(isValidUuid(VALID_THEME_ID)).toBe(true);
    expect(isValidUuid("not-a-uuid")).toBe(false);
    expect(isValidUuid("")).toBe(false);
    expect(isValidUuid(123)).toBe(false);
  });

  it("normalizes IPv4, ::ffff: mapped IPv4, ports, and IPv6 addresses", () => {
    expect(normalizeClientIp("  203.0.113.10  ")).toBe("203.0.113.10");
    expect(normalizeClientIp("::ffff:203.0.113.10")).toBe("203.0.113.10");
    expect(normalizeClientIp("::FFFF:198.51.100.7")).toBe("198.51.100.7");
    expect(normalizeClientIp("203.0.113.10:54321")).toBe("203.0.113.10");
    expect(normalizeClientIp("203.0.113.10, 10.0.0.1")).toBe("203.0.113.10");
    expect(normalizeClientIp("[2001:DB8::1]:443")).toBe("2001:db8::1");
    expect(normalizeClientIp("garbage-ip")).toBeNull();
    expect(normalizeClientIp("")).toBeNull();
  });

  it("extracts client IP in strict priority order", () => {
    expect(
      extractClientIp({
        headers: {
          "x-vercel-forwarded-for": "198.51.100.1, 10.0.0.1",
          "x-real-ip": "198.51.100.2",
          "x-forwarded-for": "198.51.100.3",
        },
        socket: { remoteAddress: "198.51.100.4" },
      }),
    ).toBe("198.51.100.1");

    expect(
      extractClientIp({
        headers: {
          "x-real-ip": "::ffff:198.51.100.2",
          "x-forwarded-for": "198.51.100.3",
        },
        socket: { remoteAddress: "198.51.100.4" },
      }),
    ).toBe("198.51.100.2");

    expect(
      extractClientIp({
        headers: { "x-forwarded-for": "198.51.100.3, 10.0.0.2" },
        socket: { remoteAddress: "198.51.100.4" },
      }),
    ).toBe("198.51.100.3");

    expect(
      extractClientIp({
        headers: {},
        socket: { remoteAddress: "::ffff:198.51.100.4" },
      }),
    ).toBe("198.51.100.4");
  });

  it("computes deterministic keyed HMAC-SHA256 without exposing raw IP and collapses IPv6 /64 prefixes", () => {
    const rawIp = "203.0.113.42";
    const hashA = computeIpHash(rawIp, "secret-1");
    const hashB = computeIpHash(rawIp, "secret-1");
    const hashDifferentSecret = computeIpHash(rawIp, "secret-2");

    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect(hashA).toBe(hashB);
    expect(hashA).not.toBe(hashDifferentSecret);
    expect(hashA).not.toContain(rawIp);

    // IPv6 addresses in the same /64 allocation collapse to the same hash.
    const ipv6A = computeIpHash("2001:db8:abcd:0012::1", "secret-1");
    const ipv6B = computeIpHash("2001:db8:abcd:12:ffff::99", "secret-1");
    const ipv6Other = computeIpHash("2001:db8:abcd:0013::1", "secret-1");
    expect(ipv6A).toBe(ipv6B);
    expect(ipv6A).not.toBe(ipv6Other);
  });

  it("enforces same-origin and allowlisted origins without wildcard vercel.app acceptance", () => {
    expect(isAllowedOrigin(null, {})).toBe(true);
    expect(isAllowedOrigin("https://huefy.tech", {})).toBe(true);
    expect(isAllowedOrigin("https://www.huefy.tech", {})).toBe(true);
    expect(isAllowedOrigin("https://huefy-preview.vercel.app", {})).toBe(false);
    expect(isAllowedOrigin("http://localhost:4173", {})).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:4173", {})).toBe(true);
    expect(isAllowedOrigin("http://[::1]:4173", {})).toBe(true);
    expect(isAllowedOrigin("http://localhost:4173", {}, { VERCEL_ENV: "production" })).toBe(false);
    expect(isAllowedOrigin("http://127.0.0.1:4173", {}, { NODE_ENV: "production" })).toBe(false);
    expect(isAllowedOrigin("http://[::1]:4173", {}, { VERCEL_ENV: "production" })).toBe(false);
    expect(isAllowedOrigin("https://custom.example", { host: "custom.example" })).toBe(true);
    expect(
      isAllowedOrigin("http://custom.example", {
        host: "custom.example",
        "x-forwarded-proto": "https",
      }),
    ).toBe(false);
    expect(
      isAllowedOrigin(
        "https://huefy-git-main.vercel.app",
        {},
        { VERCEL_URL: "huefy-git-main.vercel.app" },
      ),
    ).toBe(true);
    expect(
      isAllowedOrigin(
        "https://huefy-branch.vercel.app",
        {},
        { VERCEL_BRANCH_URL: "https://huefy-branch.vercel.app" },
      ),
    ).toBe(true);
    expect(
      isAllowedOrigin(
        "https://huefy-prod.vercel.app",
        {},
        { VERCEL_PROJECT_PRODUCTION_URL: "huefy-prod.vercel.app" },
      ),
    ).toBe(true);
    expect(
      isAllowedOrigin(
        "http://huefy-prod.vercel.app",
        {},
        { VERCEL_PROJECT_PRODUCTION_URL: "http://huefy-prod.vercel.app" },
      ),
    ).toBe(false);
    expect(
      isAllowedOrigin(
        "https://selfhosted.example",
        {},
        { HUEFY_SITE_URL: "https://selfhosted.example/app" },
      ),
    ).toBe(true);
    expect(
      isAllowedOrigin(
        "https://partner.example",
        {},
        { HUEFY_ALLOWED_ORIGINS: "https://first.example, https://partner.example" },
      ),
    ).toBe(true);
    expect(isAllowedOrigin("https://evil.example", { host: "huefy.tech" })).toBe(false);
    expect(isAllowedOrigin("http://huefy.tech", { host: "other.example" })).toBe(false);
    expect(isAllowedOrigin("not-a-url", {})).toBe(false);
  });

  it("derives a domain-separated fallback HMAC secret when HUEFY_LIKE_IP_SALT is unset", () => {
    expect(
      resolveLikeIpSecret({
        HUEFY_LIKE_IP_SALT: "explicit-salt",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-secret-key",
      }),
    ).toBe("explicit-salt");

    const derived = resolveLikeIpSecret({
      SUPABASE_SERVICE_ROLE_KEY: "service-role-secret-key",
    });
    const expected = createHash("sha256")
      .update("huefy-like-ip-salt-v1:service-role-secret-key")
      .digest("hex");

    expect(derived).toBe(expected);
    expect(derived).not.toBe("service-role-secret-key");
    expect(resolveLikeIpSecret({})).toBe("");
  });
});

describe("api/like handler", () => {
  it("rejects non-POST methods with 405 and no-store cache headers", async () => {
    const handler = createLikeHandler({ env: baseEnv });
    const out = makeResponse();
    await handler({ method: "GET", headers: {} }, out.res);

    expect(out.res.statusCode).toBe(405);
    expect(out.headers.allow).toBe("POST");
    expect(out.headers["cache-control"]).toBe("no-store");
    expect(out.json()).toEqual({ error: "method_not_allowed" });
  });

  it("rejects foreign Origin with 403", async () => {
    const fetchImpl = vi.fn();
    const handler = createLikeHandler({
      env: baseEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const out = makeResponse();
    await handler(
      {
        method: "POST",
        headers: { origin: "https://attacker.example", host: "huefy.tech" },
        body: { themeId: VALID_THEME_ID, liked: true },
        socket: { remoteAddress: "203.0.113.5" },
      },
      out.res,
    );

    expect(out.res.statusCode).toBe(403);
    expect(out.json()).toEqual({ error: "forbidden_origin" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects missing or non-JSON Content-Type with 415 before body parsing", async () => {
    const fetchImpl = vi.fn();
    const handler = createLikeHandler({
      env: baseEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    for (const headers of [
      { origin: "https://huefy.tech", "x-real-ip": "203.0.113.5" },
      { origin: "https://huefy.tech", "content-type": "text/plain", "x-real-ip": "203.0.113.5" },
      {
        origin: "https://huefy.tech",
        "content-type": "application/x-www-form-urlencoded",
        "x-real-ip": "203.0.113.5",
      },
    ]) {
      const out = makeResponse();
      await handler(
        {
          method: "POST",
          headers,
          body: { themeId: VALID_THEME_ID, liked: true },
        },
        out.res,
      );
      expect(out.res.statusCode).toBe(415);
      expect(out.headers["cache-control"]).toBe("no-store");
      expect(out.json()).toEqual({ error: "unsupported_media_type" });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects malformed payloads and missing client IP with 400", async () => {
    const handler = createLikeHandler({ env: baseEnv });

    for (const badBody of [
      null,
      "not-json",
      { themeId: "bad-id", liked: true },
      { themeId: VALID_THEME_ID, liked: "yes" },
      [],
    ]) {
      const out = makeResponse();
      await handler(
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-real-ip": "203.0.113.5" },
          body: badBody,
        },
        out.res,
      );
      expect(out.res.statusCode).toBe(400);
      expect(out.json()).toEqual({ error: "invalid_payload" });
    }

    const noIpOut = makeResponse();
    await handler(
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": "not-an-ip" },
        body: { themeId: VALID_THEME_ID, liked: true },
      },
      noIpOut.res,
    );
    expect(noIpOut.res.statusCode).toBe(400);
    expect(noIpOut.json()).toEqual({ error: "missing_client_ip" });
  });

  it("returns 503 when server Supabase env vars are missing", async () => {
    const handler = createLikeHandler({ env: {} });
    const out = makeResponse();
    await handler(
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": "203.0.113.5" },
        body: { themeId: VALID_THEME_ID, liked: true },
      },
      out.res,
    );

    expect(out.res.statusCode).toBe(503);
    expect(out.json()).toEqual({ error: "service_unavailable" });
  });

  it("forwards keyed IP HMAC to toggle_theme_like_anon with service_role key and returns 200", async () => {
    const forwarded: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      forwarded.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => [{ is_liked: true, like_count: 14 }],
      } as Response;
    });

    const handler = createLikeHandler({
      env: baseEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const out = makeResponse();
    const rawIp = "203.0.113.99";

    await handler(
      {
        method: "POST",
        headers: {
          origin: "https://huefy.tech",
          "content-type": "application/json; charset=utf-8",
          "x-vercel-forwarded-for": `::ffff:${rawIp}, 10.0.0.1`,
        },
        body: { themeId: VALID_THEME_ID, liked: true },
      },
      out.res,
    );

    expect(out.res.statusCode).toBe(200);
    expect(out.headers["cache-control"]).toBe("no-store");
    expect(out.json()).toEqual({ liked: true, likeCount: 14 });
    expect(out.raw()).not.toContain(rawIp);

    expect(forwarded).toHaveLength(1);
    expect(forwarded[0].url).toBe("https://example.supabase.co/rest/v1/rpc/toggle_theme_like_anon");
    expect((forwarded[0].init.headers as Record<string, string>).Authorization).toBe(
      "Bearer service-role-secret-key",
    );
    const sentBody = JSON.parse(forwarded[0].init.body as string) as Record<string, unknown>;
    expect(sentBody).toEqual({
      target_theme_id: VALID_THEME_ID,
      liked: true,
      ip_hash: computeIpHash(rawIp, baseEnv.HUEFY_LIKE_IP_SALT),
    });
    expect(JSON.stringify(sentBody)).not.toContain(rawIp);
  });

  it("supports streaming JSON bodies when req.body is undefined", async () => {
    const fetchImpl = vi.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => [{ is_liked: false, like_count: 13 }],
        }) as Response,
    );
    const handler = createLikeHandler({
      env: baseEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const out = makeResponse();
    const req: LikeApiRequest = {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": "198.51.100.8" },
      async *[Symbol.asyncIterator]() {
        yield Buffer.from(JSON.stringify({ themeId: VALID_THEME_ID, liked: false }));
      },
    };
    await handler(req, out.res);

    expect(out.res.statusCode).toBe(200);
    expect(out.json()).toEqual({ liked: false, likeCount: 13 });
  });

  it("maps DB 42901 rate limit to HTTP 429 and empty rows to HTTP 404", async () => {
    const rateLimitedHandler = createLikeHandler({
      env: baseEnv,
      fetchImpl: vi.fn(
        async () =>
          ({
            ok: false,
            status: 400,
            json: async () => ({ code: "42901", message: "like rate limit exceeded" }),
          }) as Response,
      ) as unknown as typeof fetch,
    });
    const rlOut = makeResponse();
    await rateLimitedHandler(
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": "203.0.113.5" },
        body: { themeId: VALID_THEME_ID, liked: true },
      },
      rlOut.res,
    );
    expect(rlOut.res.statusCode).toBe(429);
    expect(rlOut.json()).toEqual({ error: "rate_limited" });

    const notFoundHandler = createLikeHandler({
      env: baseEnv,
      fetchImpl: vi.fn(
        async () =>
          ({
            ok: true,
            status: 200,
            json: async () => [],
          }) as Response,
      ) as unknown as typeof fetch,
    });
    const nfOut = makeResponse();
    await notFoundHandler(
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": "203.0.113.5" },
        body: { themeId: VALID_THEME_ID, liked: true },
      },
      nfOut.res,
    );
    expect(nfOut.res.statusCode).toBe(404);
    expect(nfOut.json()).toEqual({ error: "not_found" });
  });
});
