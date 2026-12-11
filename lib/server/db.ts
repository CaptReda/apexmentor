import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeState } from "../empty";
import type { StateDiff } from "../sync";
import { COLLECTIONS, TABLE_NAME, type AppState, type CollectionKey, type Settings } from "../types";

// Multi-account persistence: the server talks to Supabase with the service-role
// key and scopes EVERY query to the caller's user id (resolved from their
// session in lib/server/auth.ts). Row Level Security is on with no policies, so
// the public keys can read nothing. The browser never sees Supabase credentials.

let client: SupabaseClient | null = null;

export function supabaseConfigured(): boolean {
  return !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function db(): SupabaseClient {
  if (!supabaseConfigured()) throw new Error("Supabase is not configured");
  if (!client) {
    client = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

const toSnake = (k: string) => k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
const toCamel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

function rowOut(obj: Record<string, unknown>, userId: string): Record<string, unknown> {
  const out: Record<string, unknown> = { user_id: userId };
  for (const [k, v] of Object.entries(obj)) out[toSnake(k)] = v === undefined ? null : v;
  return out;
}

function rowIn<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === "inserted_at" || k === "user_id") continue;
    out[toCamel(k)] = v;
  }
  return out as T;
}

const ORDER: Partial<Record<CollectionKey, { column: string; ascending: boolean; limit?: number }>> = {
  activity: { column: "at", ascending: false, limit: 600 },
  calls: { column: "started_at", ascending: false, limit: 40 },
  snapshots: { column: "date", ascending: true, limit: 5000 },
};

/** Returns null for an account that has never saved (first sign-in). */
export async function loadState(userId: string): Promise<AppState | null> {
  const sb = db();
  const { data: settingsRow, error: sErr } = await sb.from(TABLE_NAME.settings).select("*").eq("user_id", userId).eq("id", "me").maybeSingle();
  if (sErr) throw new Error(`settings: ${sErr.message}`);
  if (!settingsRow) return null;

  const entries = await Promise.all(
    COLLECTIONS.map(async (key) => {
      let q = sb.from(TABLE_NAME[key]).select("*").eq("user_id", userId);
      const o = ORDER[key];
      if (o) q = q.order(o.column, { ascending: o.ascending }).limit(o.limit ?? 1000);
      else q = q.limit(5000);
      const { data, error } = await q;
      if (error) throw new Error(`${key}: ${error.message}`);
      return [key, (data ?? []).map((r) => rowIn(r as Record<string, unknown>))] as const;
    }),
  );
  const state = Object.fromEntries(entries) as unknown as Omit<AppState, "settings" | "version">;
  return normalizeState({ version: 1, settings: rowIn<Settings>(settingsRow as Record<string, unknown>), ...state });
}

export async function applyDiff(userId: string, diff: StateDiff): Promise<void> {
  const sb = db();
  if (diff.settings) {
    const { error } = await sb.from(TABLE_NAME.settings).upsert(rowOut(diff.settings as unknown as Record<string, unknown>, userId));
    if (error) throw new Error(`settings: ${error.message}`);
  }
  for (const key of Object.keys(diff.upserts) as CollectionKey[]) {
    const rows = diff.upserts[key]!.map((r) => rowOut(r as unknown as Record<string, unknown>, userId));
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await sb.from(TABLE_NAME[key]).upsert(rows.slice(i, i + 500));
      if (error) throw new Error(`${key}: ${error.message}`);
    }
  }
  for (const key of Object.keys(diff.deletes) as CollectionKey[]) {
    const ids = diff.deletes[key]!;
    if (!ids.length) continue;
    const { error } = await sb.from(TABLE_NAME[key]).delete().eq("user_id", userId).in("id", ids);
    if (error) throw new Error(`${key} delete: ${error.message}`);
  }
}

/** Wipes one account's data (keeps the account itself). */
export async function eraseState(userId: string): Promise<void> {
  const sb = db();
  for (const t of [TABLE_NAME.settings, ...COLLECTIONS.map((k) => TABLE_NAME[k])]) {
    const { error } = await sb.from(t).delete().eq("user_id", userId);
    if (error) throw new Error(`${t}: ${error.message}`);
  }
}

/** Every account that has saved settings (for scheduled briefings and calls). */
export async function listUserIds(): Promise<string[]> {
  const { data, error } = await db().from(TABLE_NAME.settings).select("user_id").limit(10_000);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => (r as { user_id: string }).user_id);
}

export interface PushSub {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export async function savePushSubscription(userId: string, sub: PushSub): Promise<void> {
  const { error } = await db()
    .from("push_subscriptions")
    .upsert({ endpoint: sub.endpoint, keys: sub.keys, user_id: userId, created_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

export async function deletePushSubscription(endpoint: string, userId?: string): Promise<void> {
  let q = db().from("push_subscriptions").delete().eq("endpoint", endpoint);
  if (userId) q = q.eq("user_id", userId);
  await q;
}

export async function listPushSubscriptions(userId: string): Promise<PushSub[]> {
  const { data, error } = await db().from("push_subscriptions").select("endpoint, keys").eq("user_id", userId);
  if (error) throw new Error(error.message);
  return (data ?? []) as PushSub[];
}
