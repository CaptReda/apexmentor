import { connection } from "next/server";
import { accessRequired, hasAccess } from "@/lib/server/auth";
import { supabaseConfigured } from "@/lib/server/db";
import { pushConfigured, vapidPublicKey } from "@/lib/server/push";

// Always evaluated per request: env flags and the access header must be live.
export async function GET(req: Request) {
  await connection();
  const authorized = hasAccess(req);
  return Response.json({
    authRequired: accessRequired(),
    authorized,
    // Capability flags only — never secrets.
    supabase: authorized && supabaseConfigured(),
    gemini: authorized && !!process.env.GEMINI_API_KEY,
    push: authorized && pushConfigured() && supabaseConfigured(),
    vapidPublicKey: authorized ? vapidPublicKey() : null,
    model: process.env.GEMINI_LIVE_MODEL || "gemini-3.8-live",
  });
}
