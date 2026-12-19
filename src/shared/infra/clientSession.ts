const CLIENT_SESSION_KEY = "huefy.client.session";

export const getAnonymousClientSessionId = () => {
  if (typeof window === "undefined") return null;
  try {
    const existing = window.localStorage.getItem(CLIENT_SESSION_KEY);
    if (existing) return existing;
    const next =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    window.localStorage.setItem(CLIENT_SESSION_KEY, next);
    return next;
  } catch {
    return null;
  }
};
