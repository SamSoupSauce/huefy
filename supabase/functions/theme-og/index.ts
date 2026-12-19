type DenoRuntime = {
  env: {
    get(name: string): string | undefined;
  };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

import {
  createThemeOgModel,
  isPostgresUuidText,
  renderThemeOgSvg,
  type ThemeOgRow,
} from "./core.ts";

const deno = (globalThis as unknown as { Deno: DenoRuntime }).Deno;

const SUPABASE_URL = deno.env.get("SUPABASE_URL")?.trim();
const SUPABASE_ANON_KEY =
  deno.env.get("SUPABASE_ANON_KEY")?.trim() ??
  deno.env.get("SUPABASE_PUBLISHABLE_KEY")?.trim();
const HUEFY_SITE_URL = deno.env.get("HUEFY_SITE_URL");
const HUEFY_OG_FUNCTION_URL = deno.env.get("HUEFY_OG_FUNCTION_URL");

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
};

const textResponse = (body: string, status: number, contentType: string) =>
  new Response(body, {
    status,
    headers: {
      ...CORS_HEADERS,
      "cache-control": status === 200 ? "public, max-age=300, s-maxage=900" : "no-store",
      "content-type": contentType,
      ...(contentType.startsWith("image/") ? { "content-disposition": "inline" } : {}),
    },
  });

const jsonResponse = (body: unknown, status = 200) =>
  textResponse(JSON.stringify(body, null, 2), status, "application/json; charset=utf-8");

const fetchThemeRow = async (id: string): Promise<ThemeOgRow | null> => {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error("SUPABASE_URL and SUPABASE_ANON_KEY are required");
  }

  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/theme_detail`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ theme: id }),
  });

  if (!response.ok) {
    throw new Error(`Supabase theme_detail failed: ${response.status}`);
  }

  const rows = (await response.json()) as ThemeOgRow[];
  return rows[0] ?? null;
};

export const handleThemeOgRequest = async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== "GET") {
    return textResponse("Method not allowed", 405, "text/plain; charset=utf-8");
  }

  const url = new URL(request.url);
  const id = url.searchParams.get("id") ?? "";
  if (!isPostgresUuidText(id)) {
    return textResponse("Missing or invalid theme id", 400, "text/plain; charset=utf-8");
  }

  try {
    const row = await fetchThemeRow(id);
    if (!row) {
      return textResponse("Theme not found", 404, "text/plain; charset=utf-8");
    }

    const model = createThemeOgModel(row, {
      requestUrl: request.url,
      siteUrl: HUEFY_SITE_URL,
      functionUrl: HUEFY_OG_FUNCTION_URL,
    });

    if (url.searchParams.get("image") === "1") {
      return textResponse(renderThemeOgSvg(model), 200, "image/svg+xml; charset=utf-8");
    }

    return jsonResponse({
      id: model.id,
      title: model.title,
      description: model.description,
      url: model.url,
      imageUrl: model.imageUrl,
      hue: model.hue,
      mood: model.mood,
      likes: model.likes,
      installs: model.installs,
      palette: model.palette,
    });
  } catch (error) {
    console.error(error);
    return textResponse("Theme OG render failed", 502, "text/plain; charset=utf-8");
  }
};

deno.serve(handleThemeOgRequest);
