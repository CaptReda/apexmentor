import { briefingNotification } from "@/lib/directive";
import { guard } from "@/lib/server/auth";
import { supabaseConfigured } from "@/lib/server/db";
import { pushConfigured, sendToAll } from "@/lib/server/push";
import { parseClientState, parseToday } from "@/lib/server/validate";

/** Sends today's directive as a push right now — proves the pipeline end to end. */
export async function POST(req: Request) {
  const denied = guard(req);
  if (denied) return denied;
  if (!pushConfigured() || !supabaseConfigured()) return Response.json({ error: "Push is not configured" }, { status: 501 });
  const body = (await req.json().catch(() => null)) as { state?: unknown; today?: unknown } | null;
  const state = parseClientState(body?.state);
  const today = parseToday(body?.today);
  if (!state || !today) return Response.json({ error: "Invalid state payload" }, { status: 400 });
  const n = briefingNotification(state, today);
  const res = await sendToAll({ ...n, url: "/", tag: "apex-now" });
  return Response.json(res);
}
