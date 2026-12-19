import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  consumeAuthRedirect,
  consumeVerifiedAuthCallback,
  fetchHandle,
  getAccessToken,
  isSignedIn,
  signInWithGitHub,
  signOut,
} from "../../../src/shared/infra/supabaseAuth";

const makeMemoryStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  };
};

describe("Supabase auth storage & PKCE transaction binding", () => {
  const localStorage = makeMemoryStorage();
  const sessionStorage = makeMemoryStorage();
  const replaceState = vi.fn();
  const assign = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    replaceState.mockReset();
    assign.mockReset();
    vi.stubGlobal("window", {
      localStorage,
      sessionStorage,
      location: {
        href: "https://huefy.tech/studio?recipe=abc",
        hash: "",
        pathname: "/studio",
        search: "?recipe=abc",
        assign,
      },
      history: { replaceState },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("clears token and cached handle on sign out", () => {
    localStorage.setItem("huefy.sb.access_token", "token");
    localStorage.setItem("huefy.handle", "handle");

    expect(isSignedIn()).toBe(true);
    signOut();

    expect(isSignedIn()).toBe(false);
    expect(getAccessToken()).toBeNull();
    expect(localStorage.getItem("huefy.sb.access_token")).toBeNull();
    expect(localStorage.getItem("huefy.handle")).toBeNull();
  });

  it("rejects unsolicited #access_token URL fragments without altering the active session", async () => {
    localStorage.setItem("huefy.sb.access_token", "legit-session-token");
    vi.stubGlobal("window", {
      localStorage,
      sessionStorage,
      location: {
        href: "https://huefy.tech/studio?recipe=abc#access_token=attacker-token&token_type=bearer",
        hash: "#access_token=attacker-token&token_type=bearer",
        pathname: "/studio",
        search: "?recipe=abc",
        assign,
      },
      history: { replaceState },
    });

    expect(await consumeAuthRedirect()).toBe(false);
    expect(getAccessToken()).toBe("legit-session-token");
    expect(consumeVerifiedAuthCallback()).toBe(false);
    expect(replaceState).toHaveBeenCalledWith(null, "", "/studio?recipe=abc");
  });

  it("exchanges a PKCE code ONLY when paired with a matching one-time local login transaction", async () => {
    await signInWithGitHub("https://huefy.tech/studio?recipe=abc");
    expect(assign).toHaveBeenCalledTimes(1);
    const authorizeUrl = new URL(assign.mock.calls[0][0] as string);
    expect(authorizeUrl.searchParams.get("code_challenge_method")).toBe("s256");
    expect(authorizeUrl.searchParams.get("code_challenge")).toBeTruthy();

    const redirectTo = new URL(authorizeUrl.searchParams.get("redirect_to") ?? "");
    const issuedState = redirectTo.searchParams.get("huefy_auth_state");
    expect(issuedState).toBeTruthy();

    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ access_token: "pkce-verified-jwt" }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    // Mismatched state must be rejected even if a valid code is supplied.
    vi.stubGlobal("window", {
      localStorage,
      sessionStorage,
      location: {
        href: `https://huefy.tech/studio?recipe=abc&code=auth-code-1&huefy_auth_state=wrong-state`,
        hash: "",
        pathname: "/studio",
        search: `?recipe=abc&code=auth-code-1&huefy_auth_state=wrong-state`,
        assign,
      },
      history: { replaceState },
    });
    expect(await consumeAuthRedirect()).toBe(false);
    expect(getAccessToken()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    // Start fresh login transaction and return with the exact matching state.
    await signInWithGitHub("https://huefy.tech/studio?recipe=abc");
    const authorizeUrl2 = new URL(assign.mock.calls[1][0] as string);
    const redirectTo2 = new URL(authorizeUrl2.searchParams.get("redirect_to") ?? "");
    const issuedState2 = redirectTo2.searchParams.get("huefy_auth_state") ?? "";

    vi.stubGlobal("window", {
      localStorage,
      sessionStorage,
      location: {
        href: `https://huefy.tech/studio?recipe=abc&code=auth-code-2&huefy_auth_state=${issuedState2}`,
        hash: "",
        pathname: "/studio",
        search: `?recipe=abc&code=auth-code-2&huefy_auth_state=${issuedState2}`,
        assign,
      },
      history: { replaceState },
    });

    expect(await consumeAuthRedirect()).toBe(true);
    expect(getAccessToken()).toBe("pkce-verified-jwt");
    expect(consumeVerifiedAuthCallback()).toBe(true);
    expect(consumeVerifiedAuthCallback()).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const tokenCall = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(tokenCall[0]).toContain("/auth/v1/token?grant_type=pkce");
    expect(JSON.parse(String(tokenCall[1].body))).toMatchObject({
      auth_code: "auth-code-2",
    });
    expect(replaceState).toHaveBeenLastCalledWith(null, "", "/studio?recipe=abc");

    // Replaying the same callback must fail because the transaction was one-time.
    expect(await consumeAuthRedirect()).toBe(false);
  });

  it("caches GitHub handle from /auth/v1/user and signs out on 401", async () => {
    localStorage.setItem("huefy.sb.access_token", "live-jwt");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ user_metadata: { user_name: "octo-dev" } }),
      })),
    );

    expect(await fetchHandle()).toBe("octo-dev");
    expect(localStorage.getItem("huefy.handle")).toBe("octo-dev");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 401,
        json: async () => ({ message: "JWT expired" }),
      })),
    );

    expect(await fetchHandle()).toBeNull();
    expect(localStorage.getItem("huefy.sb.access_token")).toBeNull();
    expect(localStorage.getItem("huefy.handle")).toBeNull();
  });
});
