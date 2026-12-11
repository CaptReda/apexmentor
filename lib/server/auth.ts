import "server-only";
import { timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { db, supabaseConfigured } from "./db";

// Accounts: Supabase Auth (email + password), proxied through these API routes
// so the browser never needs Supabase keys. Every data route resolves the
// caller from `Authorization: Bearer <access token>` and scopes all queries to
// that user id.
//
// Without Supabase (local development only) there are no accounts; the old
// optional APEX_ACCESS_KEY gate protects the Gemini routes instead.

export interface AuthedUser {
  id: string;
  email: string;
}

export function accountsEnabled(): boolean {
  return supabaseConfigured();
}

/** Sign-up requires this code when set. Falls back to APEX_ACCESS_KEY so existing deployments stay closed. */
export function inviteCode(): string | null {
  return process.env.APEX_INVITE_CODE || process.env.APEX_ACCESS_KEY || null;
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** A fresh client for auth calls, so a signed-in session never leaks into the shared service client. */
export function authClient(): SupabaseClient {
  return createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function bearer(req: Request): string {
  const h = req.headers.get("authorization") ?? "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}

export async function userFromRequest(req: Request): Promise<AuthedUser | null> {
  if (!accountsEnabled()) {
    const key = process.env.APEX_ACCESS_KEY;
    if (key && !safeEqual(req.headers.get("x-apex-key") ?? "", key)) return null;
    return { id: "local", email: "" };
  }
  const token = bearer(req);
  if (!token) return null;
  // getClaims verifies the JWT signature locally (asymmetric keys) or via the Auth server.
  // A malformed token throws instead of returning an error: treat both as signed out.
  try {
    const { data, error } = await db().auth.getClaims(token);
    const sub = data?.claims?.sub;
    if (error || typeof sub !== "string" || !sub) return null;
    return { id: sub, email: typeof data?.claims?.email === "string" ? data.claims.email : "" };
  } catch {
    return null;
  }
}

/** Resolves the signed-in user, or a 401 Response. */
export async function requireUser(req: Request): Promise<AuthedUser | Response> {
  const user = await userFromRequest(req);
  return user ?? Response.json({ error: "Sign in required" }, { status: 401 });
}

export function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`);
}
