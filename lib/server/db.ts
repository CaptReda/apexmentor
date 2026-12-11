import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { StateDiff } from "../sync";
import { COLLECTIONS, TABLE_NAME, type AppState, type CollectionKey, type Settings } from "../types";

// Single-tenant persistence: the server talks to Supabase with the service-role
// key; Row Level Security is enabled with no policies, so the anon key can't
// read anything. The browser never sees Supabase credentials.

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

function rowOut(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) out[toSnake(k)] = v === undefined ? null : v;
  return out;
}

function rowIn<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === "inserted_at") continue;
    out[toCamel(k)] = v;
  }
  return out as T;
}

const ORDER: Partial<Record<CollectionKey, { column: string; ascending: boolean; limit?: number }>> = {
  activity: { column: "at", ascending: false, limit: 600 },
  calls: { column: "started_at", ascending: false, limit: 40 },
  snapshots: { column: "date", ascending: true, limit: 5000 },
};

/** Returns null when the database is empty (first run). */
export async function loadState(): Promise<AppState | null> {
  const sb = db();
  const { data: settingsRow, error: sErr } = await sb.from(TABLE_NAME.settings).select("*").eq("id", "me").maybeSingle();
  if (sErr) throw new Error(`settings: ${sErr.message}`);
  if (!settingsRow) return null;

  const entries = await Promise.all(
    COLLECTIONS.map(async (key) => {
      let q = sb.from(TABLE_NAME[key]).select("*");
      const o = ORDER[key];
      if (o) q = q.order(o.column, { ascending: o.ascending }).limit(o.limit ?? 1000);
      else q = q.limit(5000);
      const { data, error } = await q;
      if (error) throw new Error(`${key}: ${error.message}`);
      return [key, (data ?? []).map((r) => rowIn(r as Record<string, unknown>))] as const;
    }),
  );
  const state = Object.fromEntries(entries) as unknown as Omit<AppState, "settings" | "version">;
  return { version: 1, settings: rowIn<Settings>(settingsRow as Record<string, unknown>), ...state };
}

export async function applyDiff(diff: StateDiff): Promise<void> {
  const sb = db();
  if (diff.settings) {
    const { error } = await sb.from(TABLE_NAME.settings).upsert(rowOut(diff.settings as unknown as Record<string, unknown>));
    if (error) throw new Error(`settings: ${error.message}`);
  }
  for (const key of Object.keys(diff.upserts) as CollectionKey[]) {
    const rows = diff.upserts[key]!.map((r) => rowOut(r as unknown as Record<string, unknown>));
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await sb.from(TABLE_NAME[key]).upsert(rows.slice(i, i + 500));
      if (error) throw new Error(`${key}: ${error.message}`);
    }
  }
  for (const key of Object.keys(diff.deletes) as CollectionKey[]) {
    const ids = diff.deletes[key]!;
    if (!ids.length) continue;
    const { error } = await sb.from(TABLE_NAME[key]).delete().in("id", ids);
    if (error) throw new Error(`${key} delete: ${error.message}`);
  }
}

export async function savePushSubscription(sub: { endpoint: string; keys: unknown }): Promise<void> {
  const { error } = await db()
    .from("push_subscriptions")
    .upsert({ endpoint: sub.endpoint, keys: sub.keys, created_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

export async function deletePushSubscription(endpoint: string): Promise<void> {
  await db().from("push_subscriptions").delete().eq("endpoint", endpoint);
}

export async function listPushSubscriptions(): Promise<{ endpoint: string; keys: { p256dh: string; auth: string } }[]> {
  const { data, error } = await db().from("push_subscriptions").select("endpoint, keys");
  if (error) throw new Error(error.message);
  return (data ?? []) as { endpoint: string; keys: { p256dh: string; auth: string } }[];
}
