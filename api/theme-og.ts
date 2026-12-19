import {
  extractQueryParam,
  lookupPublicTheme,
  type PublicApiRequest,
  type PublicApiResponse,
  type ThemeLookupDeps,
} from "./_lib/themeLookup.js";
import { renderThemeOgPng } from "./_lib/themeOgPng.js";

export type ThemeOgHandlerDeps = ThemeLookupDeps;

const sendJsonResponse = (
  res: PublicApiResponse,
  status: number,
  payload: Record<string, unknown>,
  headOnly: boolean,
): void => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (headOnly) {
    res.end();
    return;
  }
  res.end(JSON.stringify(payload));
};

export const createThemeOgHandler = ({
  env = process.env,
  fetchImpl = fetch,
  timeoutMs,
}: ThemeOgHandlerDeps = {}) => {
  return async function handleThemeOg(
    req: PublicApiRequest,
    res: PublicApiResponse,
  ): Promise<void> {
    const method = (req.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      res.setHeader("Allow", "GET, HEAD");
      sendJsonResponse(res, 405, { error: "method_not_allowed" }, false);
      return;
    }

    const headOnly = method === "HEAD";
    const id = extractQueryParam(req, "id");
    const lookup = await lookupPublicTheme(id, { env, fetchImpl, timeoutMs });

    if (lookup.status === "invalid" || lookup.status === "not_found") {
      sendJsonResponse(res, 404, { error: "not_found" }, headOnly);
      return;
    }

    if (lookup.status === "upstream_error") {
      sendJsonResponse(res, 503, { error: "upstream_unavailable" }, headOnly);
      return;
    }

    const png = renderThemeOgPng(lookup.theme.palette);
    res.statusCode = 200;
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Content-Length", String(png.byteLength));
    res.setHeader("Content-Disposition", "inline");
    res.setHeader("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=600");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (headOnly) {
      res.end();
      return;
    }
    res.end(png);
  };
};

const defaultHandler = createThemeOgHandler();

export default defaultHandler;
