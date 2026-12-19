import { createHash } from "node:crypto";
import {
  computeScopedIpHash,
  extractClientIp,
  hasExplicitIpSalt,
  isAllowedOrigin,
  isJsonContentType,
  isValidUuid,
  parseRequestBody,
  readHeader,
  resolveIpHashSecret,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from "./_lib/requestGuard.js";

export type DeleteThemeHandlerDeps = {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
};

const DELETE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

let warnedMissingIpSalt = false;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const extractDeleteStatus = (data: unknown): string | null => {
  if (typeof data === "string") return data;
  if (Array.isArray(data)) {
    const first = data[0];
    if (typeof first === "string") return first;
    if (isPlainObject(first)) {
      if (typeof first.status === "string") return first.status;
      if (typeof first.delete_theme_anon === "string") return first.delete_theme_anon;
    }
    return null;
  }
  if (isPlainObject(data) && typeof data.status === "string") {
    return data.status;
  }
  return null;
};

export const createDeleteThemeHandler = ({
  env = process.env,
  fetchImpl = fetch,
}: DeleteThemeHandlerDeps = {}) => {
  return async function handleDeleteTheme(req: ApiRequest, res: ApiResponse): Promise<void> {
    if ((req.method ?? "").toUpperCase() !== "POST") {
      res.setHeader("Allow", "POST");
      sendJson(res, 405, { error: "method_not_allowed" });
      return;
    }

    const originHeader = readHeader(req.headers, "origin");
    if (!isAllowedOrigin(originHeader, req.headers, env, { requireOrigin: true })) {
      sendJson(res, 403, { error: "forbidden_origin" });
      return;
    }

    if (!isJsonContentType(req.headers)) {
      sendJson(res, 415, { error: "unsupported_media_type" });
      return;
    }

    let payload: unknown;
    try {
      payload = await parseRequestBody(req);
    } catch {
      sendJson(res, 400, { error: "invalid_payload" });
      return;
    }

    if (!isPlainObject(payload)) {
      sendJson(res, 400, { error: "invalid_payload" });
      return;
    }

    if (
      !isValidUuid(payload.themeId) ||
      typeof payload.deleteToken !== "string" ||
      !DELETE_TOKEN_RE.test(payload.deleteToken)
    ) {
      sendJson(res, 400, { error: "invalid_payload" });
      return;
    }

    const themeId = payload.themeId.trim();
    const deleteToken = payload.deleteToken;

    const normalizedIp = extractClientIp(req);
    if (!normalizedIp) {
      sendJson(res, 400, { error: "missing_client_ip" });
      return;
    }

    const supabaseUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "")
      .trim()
      .replace(/\/+$/, "");
    const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
    const hmacSecret = resolveIpHashSecret(env);

    if (!supabaseUrl || !serviceRoleKey || !hmacSecret) {
      sendJson(res, 503, { error: "service_unavailable" });
      return;
    }

    if (!hasExplicitIpSalt(env) && !warnedMissingIpSalt && process.env.NODE_ENV !== "test") {
      warnedMissingIpSalt = true;
      console.warn(
        "[api/theme-delete] HUEFY_IP_SALT / HUEFY_LIKE_IP_SALT is unset; using a domain-separated key derived from SUPABASE_SERVICE_ROLE_KEY.",
      );
    }

    const ipHash = computeScopedIpHash("delete:v1", normalizedIp, hmacSecret);
    const providedHash = createHash("sha256").update(deleteToken).digest("hex");

    let upstream: Response;
    try {
      upstream = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/delete_theme_anon`, {
        method: "POST",
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          target_theme_id: themeId,
          provided_hash: providedHash,
          p_ip_hash: ipHash,
        }),
      });
    } catch {
      sendJson(res, 503, { error: "upstream_unavailable" });
      return;
    }

    if (!upstream.ok) {
      let errPayload: { code?: unknown; message?: unknown } | null = null;
      try {
        errPayload = (await upstream.json()) as { code?: unknown; message?: unknown };
      } catch {
        errPayload = null;
      }

      if (
        upstream.status === 429 ||
        errPayload?.code === "42901" ||
        (typeof errPayload?.message === "string" && /rate limit exceeded/i.test(errPayload.message))
      ) {
        sendJson(res, 429, { error: "rate_limited" });
        return;
      }

      sendJson(res, 502, { error: "upstream_error" });
      return;
    }

    let data: unknown;
    try {
      data = await upstream.json();
    } catch {
      sendJson(res, 502, { error: "invalid_upstream_response" });
      return;
    }

    const status = extractDeleteStatus(data);
    if (status === "deleted") {
      sendJson(res, 200, { deleted: true });
      return;
    }
    if (status === "not_found") {
      sendJson(res, 404, { error: "not_found" });
      return;
    }
    if (status === "forbidden") {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }

    sendJson(res, 502, { error: "invalid_upstream_response" });
  };
};

const defaultHandler = createDeleteThemeHandler();

export default defaultHandler;
