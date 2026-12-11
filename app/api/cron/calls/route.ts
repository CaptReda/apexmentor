import { connection } from "next/server";
import { cronAuthorized } from "@/lib/server/auth";
import { runCallsTick } from "@/lib/server/calls";
import { supabaseConfigured } from "@/lib/server/db";

// Every 5 minutes (netlify/functions/mentor-calls.mts): dial due scheduled calls
// and turn unanswered ones into missed calls.
export async function GET(req: Request) {
  await connection();
  if (!cronAuthorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!supabaseConfigured()) return Response.json({ skipped: "Supabase not configured" });
  try {
    return Response.json(await runCallsTick());
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
