const envValue = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

export const normalizeSupabaseUrl = (value: unknown): string | undefined => {
  const raw = envValue(value);
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return undefined;
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      return undefined;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return undefined;
  }
};

export interface SupabaseEnvLike {
  MODE?: string;
  VITE_SUPABASE_URL?: unknown;
  VITE_SUPABASE_ANON_KEY?: unknown;
  VITE_ENABLE_GITHUB_AUTH?: unknown;
}

export const resolveSupabaseConfig = (env: SupabaseEnvLike) => {
  const testMode = env.MODE === "test";
  const url = testMode ? "https://supabase.test" : normalizeSupabaseUrl(env.VITE_SUPABASE_URL);
  const anonKey = testMode ? "test-anon-key" : envValue(env.VITE_SUPABASE_ANON_KEY);

  return {
    url,
    anonKey,
    configured: Boolean(url && anonKey),
  };
};

const resolved = resolveSupabaseConfig({
  MODE: import.meta.env.MODE,
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
});

export const SUPABASE_URL = resolved.url;

export const SUPABASE_ANON_KEY = resolved.anonKey;

export const supabaseConfigured = resolved.configured;

/**
 * Reversible v1/v2 switch for GitHub OAuth.
 * Disabled by default in v1 (zero-account anonymous publishing).
 * Set VITE_ENABLE_GITHUB_AUTH=1 to re-enable GitHub OAuth in v2.
 */
export const isGithubAuthEnabled = (): boolean =>
  envValue(import.meta.env.VITE_ENABLE_GITHUB_AUTH) === "1";
