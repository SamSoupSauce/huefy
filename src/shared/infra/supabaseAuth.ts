import { SUPABASE_ANON_KEY, SUPABASE_URL, supabaseConfigured } from "@/shared/infra/supabaseConfig";

// GitHub OAuth via Supabase Auth PKCE — no SDK.
// Every sign-in creates a one-time PKCE verifier + state nonce in sessionStorage.
// Callbacks are accepted ONLY when query `code` and `huefy_auth_state` match an
// unexpired local login transaction; unsolicited `#access_token=` fragments are
// strictly rejected so a crafted link cannot switch the active session.
const TOKEN_KEY = "huefy.sb.access_token";
const HANDLE_KEY = "huefy.handle";
const AUTH_LIKED_THEME_IDS_KEY = "huefy.liked.auth.theme_ids";
const PKCE_TX_KEY = "huefy.sb.pkce.tx.v1";
const AUTH_STATE_PARAM = "huefy_auth_state";
const PKCE_TX_TTL_MS = 10 * 60 * 1000;
const AUTH_FETCH_TIMEOUT_MS = 10_000;
const AUTH_CHANGE_EVENT = "huefy:auth-changed";

const notifyAuthChange = () => {
  if (
    typeof window !== "undefined" &&
    typeof window.dispatchEvent === "function" &&
    typeof Event === "function"
  ) {
    window.dispatchEvent(new Event(AUTH_CHANGE_EVENT));
  }
};

type PkceLoginTransaction = {
  state: string;
  codeVerifier: string;
  createdAt: number;
};

let verifiedLocalAuthCallback = false;

const getLocal = (k: string) => {
  try {
    return window.localStorage.getItem(k);
  } catch {
    return null;
  }
};

const setLocal = (k: string, v: string) => {
  try {
    window.localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
};

const getSession = (k: string) => {
  try {
    return window.sessionStorage?.getItem(k) ?? null;
  } catch {
    return null;
  }
};

const setSession = (k: string, v: string) => {
  try {
    window.sessionStorage?.setItem(k, v);
  } catch {
    /* ignore */
  }
};

const removeSession = (k: string) => {
  try {
    window.sessionStorage?.removeItem(k);
  } catch {
    /* ignore */
  }
};

const bytesToBase64Url = (bytes: Uint8Array): string => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const createRandomBase64Url = (byteLength: number): string => {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    throw new Error("Secure random generator unavailable for OAuth PKCE");
  }
  return bytesToBase64Url(bytes);
};

const sha256Base64Url = async (input: string): Promise<string> => {
  if (typeof crypto === "undefined" || !crypto.subtle?.digest) {
    throw new Error("WebCrypto SHA-256 unavailable for OAuth PKCE");
  }
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return bytesToBase64Url(new Uint8Array(digest));
};

const readPendingPkceTransaction = (): PkceLoginTransaction | null => {
  const raw = getSession(PKCE_TX_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PkceLoginTransaction>;
    if (
      typeof parsed.state !== "string" ||
      parsed.state.length < 16 ||
      typeof parsed.codeVerifier !== "string" ||
      parsed.codeVerifier.length < 32 ||
      typeof parsed.createdAt !== "number" ||
      !Number.isFinite(parsed.createdAt)
    ) {
      return null;
    }
    return {
      state: parsed.state,
      codeVerifier: parsed.codeVerifier,
      createdAt: parsed.createdAt,
    };
  } catch {
    return null;
  }
};

const stripAuthParamsFromUrl = () => {
  try {
    const url = new URL(
      `${window.location.pathname ?? "/"}${window.location.search ?? ""}${window.location.hash ?? ""}`,
      "https://huefy.local",
    );
    url.searchParams.delete("code");
    url.searchParams.delete(AUTH_STATE_PARAM);
    url.searchParams.delete("error");
    url.searchParams.delete("error_description");
    url.hash = "";
    const cleanedSearch = url.searchParams.toString();
    const cleanedUrl = `${url.pathname}${cleanedSearch ? `?${cleanedSearch}` : ""}`;
    window.history?.replaceState?.(null, "", cleanedUrl);
  } catch {
    /* ignore */
  }
};

export const getAccessToken = () => getLocal(TOKEN_KEY);
export const isSignedIn = () => supabaseConfigured && Boolean(getLocal(TOKEN_KEY));

/**
 * Returns true once if this page load completed a locally-initiated PKCE login
 * callback, so pending publish intent cannot be triggered by an unsolicited session.
 */
export const consumeVerifiedAuthCallback = (): boolean => {
  const matched = verifiedLocalAuthCallback;
  verifiedLocalAuthCallback = false;
  return matched;
};

/** Send the user to GitHub via Supabase's PKCE authorize endpoint bound to a local transaction. */
export async function signInWithGitHub(redirectTo: string = window.location.href): Promise<void> {
  if (!supabaseConfigured || !SUPABASE_URL) {
    throw new Error("Supabase is not configured");
  }
  const codeVerifier = createRandomBase64Url(32);
  const state = createRandomBase64Url(24);
  const codeChallenge = await sha256Base64Url(codeVerifier);

  const tx: PkceLoginTransaction = {
    state,
    codeVerifier,
    createdAt: Date.now(),
  };
  setSession(PKCE_TX_KEY, JSON.stringify(tx));

  const callbackUrl = new URL(redirectTo, window.location.href);
  callbackUrl.hash = "";
  callbackUrl.searchParams.set(AUTH_STATE_PARAM, state);

  const authorizeUrl =
    `${SUPABASE_URL}/auth/v1/authorize?provider=github` +
    `&redirect_to=${encodeURIComponent(callbackUrl.toString())}` +
    `&code_challenge=${encodeURIComponent(codeChallenge)}` +
    `&code_challenge_method=s256`;

  window.location.assign(authorizeUrl);
}

export function signOut() {
  verifiedLocalAuthCallback = false;
  removeSession(PKCE_TX_KEY);
  try {
    window.localStorage.removeItem(TOKEN_KEY);
    window.localStorage.removeItem(HANDLE_KEY);
    window.localStorage.removeItem(AUTH_LIKED_THEME_IDS_KEY);
  } catch {
    /* ignore */
  }
  notifyAuthChange();
}

/**
 * On load, reject any unsolicited `#access_token=` fragment and exchange a PKCE
 * `code` ONLY when paired with a matching unexpired local login transaction.
 */
export async function consumeAuthRedirect(): Promise<boolean> {
  verifiedLocalAuthCallback = false;
  if (!supabaseConfigured || !SUPABASE_URL || typeof window === "undefined") {
    return false;
  }

  const rawHash = window.location.hash ?? "";
  if (rawHash.includes("access_token=") || rawHash.includes("refresh_token=")) {
    // Never accept implicit-grant URL fragments; strip them without altering session state.
    stripAuthParamsFromUrl();
    return false;
  }

  const search = window.location.search ?? "";
  if (!search) return false;
  const params = new URLSearchParams(search);
  const authCode = params.get("code")?.trim();
  const returnedState = params.get(AUTH_STATE_PARAM)?.trim();
  if (!authCode) {
    if (returnedState) {
      removeSession(PKCE_TX_KEY);
      stripAuthParamsFromUrl();
    }
    return false;
  }

  const tx = readPendingPkceTransaction();
  // One-time transaction: always consume immediately before network exchange.
  removeSession(PKCE_TX_KEY);
  stripAuthParamsFromUrl();

  if (
    !tx ||
    !returnedState ||
    tx.state !== returnedState ||
    Date.now() - tx.createdAt > PKCE_TX_TTL_MS
  ) {
    return false;
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), AUTH_FETCH_TIMEOUT_MS) : null;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=pkce`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY ?? "",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        auth_code: authCode,
        code_verifier: tx.codeVerifier,
      }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) return false;
    const payload = (await res.json()) as { access_token?: unknown };
    const token = typeof payload.access_token === "string" ? payload.access_token.trim() : "";
    if (!token) return false;

    setLocal(TOKEN_KEY, token);
    verifiedLocalAuthCallback = true;
    notifyAuthChange();
    return true;
  } catch {
    return false;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/** Fetch the signed-in user's GitHub handle; caches it for publishing. */
export async function fetchHandle(): Promise<string | null> {
  const token = getLocal(TOKEN_KEY);
  if (!token || !supabaseConfigured || !SUPABASE_URL) return null;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), AUTH_FETCH_TIMEOUT_MS) : null;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_ANON_KEY ?? "", Authorization: `Bearer ${token}` },
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) {
      if (res.status === 401) signOut();
      return null;
    }
    const user = (await res.json()) as {
      user_metadata?: { user_name?: string; preferred_username?: string };
    };
    const handle = user.user_metadata?.user_name || user.user_metadata?.preferred_username || null;
    if (handle) setLocal(HANDLE_KEY, handle);
    return handle;
  } catch {
    return null;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}
