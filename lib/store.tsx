"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { reduce, type Action, type ActionContext, type Source } from "./actions";
import { api, ApiError, setAccessKey, type Health } from "./client/api";
import { todayISO } from "./dates";
import { createSeedState } from "./seed";
import { diffState, fullDiff, isEmptyDiff } from "./sync";
import { COLLECTIONS, type AppState, type ISODate } from "./types";

const LOCAL_KEY = "apex:state:v1";

export type SyncStatus = "idle" | "saving" | "error" | "offline";

interface StoreValue {
  state: AppState;
  today: ISODate;
  dispatch: (action: Action, source?: Source) => void;
  /** Merge a state returned by the server (tool route) without breaking diff identity. */
  adoptServerState: (next: AppState) => void;
  health: Health | null;
  sync: { mode: "local" | "cloud"; status: SyncStatus; error?: string; lastSyncedAt?: string };
  resetToSeed: () => void;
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

function loadLocal(): AppState | null {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as AppState;
    if (s?.version !== 1 || !s.settings || !Array.isArray(s.goals)) return null;
    for (const key of COLLECTIONS) if (!Array.isArray(s[key])) (s as unknown as Record<string, unknown>)[key] = [];
    return s;
  } catch {
    return null;
  }
}

export function StoreProvider({ children, fallback, locked: LockedView }: { children: ReactNode; fallback: ReactNode; locked: (p: { onUnlock: (key: string) => Promise<boolean> }) => ReactNode }) {
  const [state, raw] = useReducer(rootReducer, null);
  const [tz, setTz] = useState("UTC");
  const [today, setToday] = useState<ISODate>("");
  const [health, setHealth] = useState<Health | null>(null);
  const [locked, setLocked] = useState(false);
  const [sync, setSync] = useState<StoreValue["sync"]>({ mode: "local", status: "idle" });

  const stateRef = useRef<AppState | null>(null);
  const todayRef = useRef<ISODate>("");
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

  const cloudBoot = useCallback(
    async (local: AppState) => {
      const res = await api<{ state: AppState | null }>("/api/state");
      cloud.current = true;
      if (res.state) {
        replace(res.state);
        lastSynced.current = res.state;
      } else {
        await api("/api/state", { method: "PUT", json: { diff: fullDiff(local) } });
        lastSynced.current = local;
      }
      setSync({ mode: "cloud", status: "idle", lastSyncedAt: new Date().toISOString() });
    },
    [replace],
  );

  const refreshHealth = useCallback(async () => {
    const h = await api<Health>("/api/health");
    setHealth(h);
  }, []);

  // ── Boot
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const t = todayISO(zone);
      setTz(zone);
      setToday(t);
      todayRef.current = t;
      let local = loadLocal();
      if (!local) local = createSeedState(t, zone);
      if (local.settings.timezone !== zone) local = { ...local, settings: { ...local.settings, timezone: zone } };
      replace(local);
      try {
        const h = await api<Health>("/api/health");
        if (cancelled) return;
        setHealth(h);
        if (h.authRequired && !h.authorized) {
          setLocked(true);
          return;
        }
        if (h.supabase) await cloudBoot(local);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) setLocked(true);
        else setSync({ mode: "local", status: "offline", error: (e as Error).message });
      }
      raw({ action: { type: "snapshot/take", date: t }, ctx: { today: t, source: "app" } });
    })();
    return () => {
      cancelled = true;
    };
  }, [cloudBoot, replace]);

  // ── Persist locally (always) + debounce cloud flush
  useEffect(() => {
    if (!state) return;
    const h = setTimeout(() => {
      try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(state));
      } catch {
        /* storage full or private mode — cloud sync still works */
      }
    }, 250);
    const c = setTimeout(() => void flush(), 1200);
    return () => {
      clearTimeout(h);
      clearTimeout(c);
    };
  }, [state, flush]);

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
          const merged = reconcile(cur, res.state);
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

  const onUnlock = useCallback(
    async (key: string) => {
      setAccessKey(key);
      try {
        const h = await api<Health>("/api/health");
        setHealth(h);
        if (!h.authorized) return false;
        setLocked(false);
        if (h.supabase && stateRef.current) await cloudBoot(stateRef.current);
        return true;
      } catch {
        return false;
      }
    },
    [cloudBoot],
  );

  const resetToSeed = useCallback(() => {
    const fresh = createSeedState(todayRef.current, tz);
    replace(fresh);
  }, [replace, tz]);

  const value = useMemo<StoreValue | null>(
    () => (state && today ? { state, today, dispatch, adoptServerState, health, sync, resetToSeed, refreshHealth } : null),
    [state, today, dispatch, adoptServerState, health, sync, resetToSeed, refreshHealth],
  );
  const ready = state !== null && today !== "";

  if (locked) return <LockedView onUnlock={onUnlock} />;
  if (!ready) return <>{fallback}</>;
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(StoreCtx);
  if (!v) throw new Error("useStore must be used inside <StoreProvider>");
  return v;
}
