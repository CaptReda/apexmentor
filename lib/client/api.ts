"use client";

// Client API helper. With accounts on, every request carries the signed-in
// user's Supabase access token; it's refreshed automatically shortly before it
// expires (or once after a 401). Sessions live in localStorage on this device.

const SESSION_KEY = "apex:session";
const LEGACY_KEY_STORAGE = "apex:access-key"; // local-only mode (no Supabase)

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // unix seconds
  user: AuthUser;
}

export function getSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null") as AuthSession | null;
    return s?.accessToken && s.refreshToken && s.user?.id ? s : null;
  } catch {
    return null;
  }
}

export function setSession(s: AuthSession | null) {
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else localStorage.removeItem(SESSION_KEY);
}

export function getAccessKey(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(LEGACY_KEY_STORAGE) ?? "";
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function readError(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: string };
    return j.error ?? res.statusText;
  } catch {
    return res.statusText;
  }
}

let refreshing: Promise<AuthSession | null> | null = null;

/** Exchanges the refresh token for a new session (single-flight). Null = signed out. */
export function refreshSession(): Promise<AuthSession | null> {
  const cur = getSession();
  if (!cur) return Promise.resolve(null);
  refreshing ??= (async () => {
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "refresh", refreshToken: cur.refreshToken }),
        cache: "no-store",
      });
      if (res.status === 401) {
        setSession(null);
        window.dispatchEvent(new Event("apex:signed-out"));
        return null;
      }
      if (!res.ok) return cur; // offline or server hiccup: keep the old session
      const next = (await res.json()) as AuthSession;
      setSession(next);
      return next;
    } catch {
      return cur;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function token(): Promise<string> {
  let s = getSession();
  if (s && s.expiresAt * 1000 - Date.now() < 90_000) s = await refreshSession();
  return s?.accessToken ?? "";
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const send = async () => {
    const headers = new Headers(init.headers);
    const t = await token();
    if (t) headers.set("authorization", `Bearer ${t}`);
    const key = getAccessKey();
    if (key) headers.set("x-apex-key", key);
    let body = init.body;
    if (init.json !== undefined) {
      headers.set("content-type", "application/json");
      body = JSON.stringify(init.json);
    }
    return fetch(path, { ...init, headers, body, cache: "no-store" });
  };
  let res = await send();
  if (res.status === 401 && getSession() && (await refreshSession())) res = await send();
  if (!res.ok) throw new ApiError(res.status, await readError(res));
  return (await res.json()) as T;
}

/** Sign up or sign in; stores the session on success. */
export async function authenticate(
  action: "signup" | "login",
  fields: { email: string; password: string; name?: string; invite?: string },
): Promise<AuthSession> {
  const res = await fetch("/api/auth", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, ...fields }),
    cache: "no-store",
  });
  if (!res.ok) throw new ApiError(res.status, await readError(res));
  const s = (await res.json()) as AuthSession;
  setSession(s);
  return s;
}

export interface Health {
  accounts: boolean;
  inviteRequired: boolean;
  authorized: boolean;
  user: { id: string; email: string } | null;
  supabase: boolean;
  gemini: boolean;
  push: boolean;
  vapidPublicKey: string | null;
  model: string;
}
