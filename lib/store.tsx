"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { reduce, type Action, type ActionContext, type Source } from "./actions";
import { api, getSession, setSession, type AuthUser, type Health } from "./client/api";
import { todayISO } from "./dates";
import { createEmptyState, normalizeState } from "./empty";
import { diffState, fullDiff, isEmptyDiff } from "./sync";
import { COLLECTIONS, type AppState, type ISODate } from "./types";

// Offline-first store. The reducer runs on-device; with accounts on, every
// change is diffed and pushed to the signed-in user's rows in Supabase. A copy
// is cached per account on this device so the app opens instantly and works
// offline.

const LOCAL_PREFIX = "apex:state:v1";
const localKey = (userId: string) => `${LOCAL_PREFIX}:${userId}`;

export type SyncStatus = "idle" | "saving" | "error" | "offline";

interface StoreValue {
  state: AppState;
  today: ISODate;
  dispatch: (action: Action, source?: Source) => void;
  /** Merge a state returned by the server (tool route) without breaking diff identity. */
  adoptServerState: (next: AppState) => void;
  health: Health | null;
  user: AuthUser | null;
  sync: { mode: "local" | "cloud"; status: SyncStatus; error?: string; lastSyncedAt?: string };
  /** Deletes every goal, log and setting for this account and starts over. */
  eraseAll: () => Promise<void>;
  signOut: () => void;
  refreshHealth: () => Promise<void>;
}

const StoreCtx = createContext<StoreValue | null>(null);

type Msg = { action: Action; ctx: ActionContext };
function rootReducer(state: AppState | null, msg: Msg): AppState | null {
  if (msg.action.type === "state/replace") return msg.action.state;
  if (!state) return state;
  return reduce(state, msg.action, msg.ctx);
}

/**
 * Keep object identity for records that didn't change, so the reference-based
 * sync diff only uploads genuinely modified rows.
 */
export function reconcile(prev: AppState, next: AppState): AppState {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const out = { ...next } as AppState;
  out.settings = same(prev.settings, next.settings) ? prev.settings : next.settings;
  for (const key of COLLECTIONS) {
    const before = new Map((prev[key] as { id: string }[]).map((r) => [r.id, r]));
    let changed = (prev[key] as unknown[]).length !== (next[key] as unknown[]).length;
    const merged = (next[key] as { id: string }[]).map((r, i) => {
      const old = before.get(r.id);
      if (old && same(old, r)) {
        if ((prev[key] as unknown[])[i] !== old) changed = true;
        return old;
      }
      changed = true;
      return r;
    });
    (out as unknown as Record<string, unknown>)[key] = changed ? merged : prev[key];
  }
  return out;
}

function loadLocal(userId: string): AppState | null {
  try {
    const raw = localStorage.getItem(localKey(userId));
    if (!raw) return null;
    const s = JSON.parse(raw) as AppState;
    if (s?.version !== 1 || !s.settings || !Array.isArray(s.goals)) return null;
    return normalizeState(s);
  } catch {
    return null;
  }
}

type Gate = "booting" | "auth" | "ready";

export function StoreProvider({
  children,
  fallback,
  auth: AuthView,
}: {
  children: ReactNode;
  fallback: ReactNode;
  auth: (p: { health: Health | null; onAuthed: () => void }) => ReactNode;
}) {
  const [state, raw] = useReducer(rootReducer, null);
  const [tz, setTz] = useState("UTC");
  const [today, setToday] = useState<ISODate>("");
  const [health, setHealth] = useState<Health | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [gate, setGate] = useState<Gate>("booting");
  const [sync, setSync] = useState<StoreValue["sync"]>({ mode: "local", status: "idle" });

  const stateRef = useRef<AppState | null>(null);
  const todayRef = useRef<ISODate>("");
  const userIdRef = useRef<string>("");
  const lastSynced = useRef<AppState | null>(null);
  const cloud = useRef(false);
  const saving = useRef(false);
  const lastRefresh = useRef(0);
  // Mirror the latest committed values for async callbacks (sync, tools, timers).
  useLayoutEffect(() => {
    stateRef.current = state;
    todayRef.current = today;
  }, [state, today]);

  const dispatch = useCallback((action: Action, source: Source = "app") => {
    raw({ action, ctx: { today: todayRef.current, source } });
  }, []);

  const replace = useCallback((s: AppState) => raw({ action: { type: "state/replace", state: s }, ctx: { today: todayRef.current, source: "app" } }), []);

  const adoptServerState = useCallback(
    (next: AppState) => {
      const cur = stateRef.current;
      replace(cur ? reconcile(cur, next) : next);
    },
    [replace],
  );

  // ── Cloud sync: push the diff since the last acknowledged state.
  // Loops until the server has everything, so edits made mid-save go up too.
  const flush = useCallback(async () => {
    if (!cloud.current || saving.current) return;
    saving.current = true;
    try {
      for (;;) {
        const cur = stateRef.current;
        if (!cur || !lastSynced.current) return;
        const diff = diffState(lastSynced.current, cur);
        if (isEmptyDiff(diff)) return;
        setSync((s) => ({ ...s, status: "saving" }));
        try {
          await api("/api/state", { method: "PUT", json: { diff } });
        } catch (e) {
          setSync({ mode: "cloud", status: navigator.onLine ? "error" : "offline", error: (e as Error).message });
          return;
        }
        lastSynced.current = cur;
        setSync({ mode: "cloud", status: "idle", lastSyncedAt: new Date().toISOString() });
        if (stateRef.current === cur) return;
        await new Promise((r) => setTimeout(r, 300));
      }
    } finally {
      saving.current = false;
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    setHealth(await api<Health>("/api/health"));
  }, []);

  /** Loads the right account's data. Safe to call again after signing in. */
  const boot = useCallback(async () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const t = todayISO(zone);
    setTz(zone);
    setToday(t);
    todayRef.current = t;
    cloud.current = false;
    lastSynced.current = null;
    try {
      localStorage.removeItem(LOCAL_PREFIX); // demo data from before accounts existed
    } catch {
      /* private mode */
    }

    const withZone = (s: AppState) => (s.settings.timezone === zone ? s : { ...s, settings: { ...s.settings, timezone: zone } });
    const start = (s: AppState) => {
      replace(s);
      raw({ action: { type: "snapshot/take", date: t }, ctx: { today: t, source: "app" } });
      setGate("ready");
    };

    let h: Health;
    try {
      h = await api<Health>("/api/health");
      setHealth(h);
    } catch (e) {
      // Offline: open the last account used on this device; sync resumes when back online.
      const session = getSession();
      const cached = session ? loadLocal(session.user.id) : loadLocal("local");
      if (session || cached) {
        userIdRef.current = session?.user.id ?? "local";
        setUser(session?.user ?? null);
        setSync({ mode: "local", status: "offline", error: (e as Error).message });
        start(withZone(cached ?? createEmptyState(t, zone, session?.user.name ?? "")));
        return;
      }
      setGate("auth");
      return;
    }

    if (h.accounts && !h.authorized) {
      setSession(null);
      setUser(null);
      setGate("auth");
      return;
    }

    const session = getSession();
    const uidNow = h.user?.id ?? "local";
    userIdRef.current = uidNow;
    setUser(session?.user ?? null);
    const local = loadLocal(uidNow);

    if (!h.supabase) {
      setSync({ mode: "local", status: "idle" });
      start(withZone(local ?? createEmptyState(t, zone, session?.user.name ?? "")));
      return;
    }

    try {
      const res = await api<{ state: AppState | null }>("/api/state");
      let s: AppState;
      if (res.state) {
        s = withZone(normalizeState(res.state));
        lastSynced.current = res.state;
      } else {
        // First sign-in on a brand-new account: start empty.
        s = createEmptyState(t, zone, session?.user.name ?? "");
        await api("/api/state", { method: "PUT", json: { diff: fullDiff(s) } });
        lastSynced.current = s;
      }
      cloud.current = true;
      setSync({ mode: "cloud", status: "idle", lastSyncedAt: new Date().toISOString() });
      start(s);
    } catch (e) {
      setSync({ mode: "local", status: "offline", error: (e as Error).message });
      start(withZone(local ?? createEmptyState(t, zone, session?.user.name ?? "")));
    }
  }, [replace]);

  // ── Boot
  useEffect(() => {
    queueMicrotask(() => void boot());
  }, [boot]);

  const signOut = useCallback(() => {
    setSession(null);
    setUser(null);
    cloud.current = false;
    lastSynced.current = null;
    userIdRef.current = "";
    setGate("auth");
    void refreshHealth().catch(() => undefined);
  }, [refreshHealth]);

  // A refresh token that the server rejects signs this device out.
  useEffect(() => {
    const onOut = () => signOut();
    window.addEventListener("apex:signed-out", onOut);
    return () => window.removeEventListener("apex:signed-out", onOut);
  }, [signOut]);

  // ── Persist locally (always, per account) + debounce cloud flush
  useEffect(() => {
    if (!state || gate !== "ready" || !userIdRef.current) return;
    const key = localKey(userIdRef.current);
    const h = setTimeout(() => {
      try {
        localStorage.setItem(key, JSON.stringify(state));
      } catch {
        /* storage full or private mode — cloud sync still works */
      }
    }, 250);
    const c = setTimeout(() => void flush(), 1200);
    return () => {
      clearTimeout(h);
      clearTimeout(c);
    };
  }, [state, gate, flush]);

  // ── Midnight rollover + daily snapshot; refresh from cloud when app resumes
  useEffect(() => {
    const tick = () => {
      const t = todayISO(tz);
      if (t !== todayRef.current) {
        setToday(t);
        todayRef.current = t;
        raw({ action: { type: "snapshot/take", date: t }, ctx: { today: t, source: "app" } });
      }
    };
    const iv = setInterval(tick, 30_000);
    const onVis = async () => {
      if (document.visibilityState !== "visible") return;
      tick();
      void flush(); // retry anything a failed or offline save left pending
      if (!cloud.current || saving.current || Date.now() - lastRefresh.current < 60_000) return;
      const cur = stateRef.current;
      if (!cur || !lastSynced.current || !isEmptyDiff(diffState(lastSynced.current, cur))) return;
      lastRefresh.current = Date.now();
      try {
        const res = await api<{ state: AppState | null }>("/api/state");
        if (res.state && stateRef.current === cur) {
          const merged = reconcile(cur, normalizeState(res.state));
          replace(merged);
          lastSynced.current = merged;
        }
      } catch {
        /* stay on local copy */
      }
    };
    const onOnline = () => void flush();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onOnline);
    return () => {
      clearInterval(iv);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", onOnline);
    };
  }, [tz, replace, flush]);

  const eraseAll = useCallback(async () => {
    const cur = stateRef.current;
    const fresh = createEmptyState(todayRef.current, tz, cur?.settings.displayName ?? "");
    if (cloud.current) {
      await api("/api/account", { method: "POST", json: { action: "erase" } });
      await api("/api/state", { method: "PUT", json: { diff: fullDiff(fresh) } });
      lastSynced.current = fresh;
    }
    replace(fresh);
  }, [replace, tz]);

  const onAuthed = useCallback(() => {
    setGate("booting");
    void boot();
  }, [boot]);

  const value = useMemo<StoreValue | null>(
    () => (state && today ? { state, today, dispatch, adoptServerState, health, user, sync, eraseAll, signOut, refreshHealth } : null),
    [state, today, dispatch, adoptServerState, health, user, sync, eraseAll, signOut, refreshHealth],
  );

  if (gate === "auth") return <AuthView health={health} onAuthed={onAuthed} />;
  const ready = gate === "ready" && state !== null && today !== "";
  if (!ready) return <>{fallback}</>;
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(StoreCtx);
  if (!v) throw new Error("useStore must be used inside <StoreProvider>");
  return v;
}
