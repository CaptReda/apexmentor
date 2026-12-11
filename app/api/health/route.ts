import { connection } from "next/server";
import { accountsEnabled, inviteCode, userFromRequest } from "@/lib/server/auth";
import { supabaseConfigured } from "@/lib/server/db";
import { pushConfigured, vapidPublicKey } from "@/lib/server/push";

// Always evaluated per request: env flags and the caller's session must be live.
export async function GET(req: Request) {
  await connection();
  const user = await userFromRequest(req).catch(() => null);
  const authorized = !!user;
  return Response.json({
    accounts: accountsEnabled(),
    inviteRequired: accountsEnabled() && !!inviteCode(),
    authorized,
    user: user && user.id !== "local" ? { id: user.id, email: user.email } : null,
    // Capability flags only — never secrets.
    supabase: authorized && supabaseConfigured(),
    gemini: authorized && !!process.env.GEMINI_API_KEY,
    push: authorized && pushConfigured() && supabaseConfigured(),
    vapidPublicKey: authorized ? vapidPublicKey() : null,
    model: process.env.GEMINI_LIVE_MODEL || "gemini-3.8-live",
  });
}
