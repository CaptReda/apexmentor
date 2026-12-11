import { reduce } from "@/lib/actions";
import { todayISO, weekStart } from "@/lib/dates";
import { briefingNotification } from "@/lib/directive";
import { FLOOR_LABEL, floorChecks } from "@/lib/pace";
import { cronAuthorized } from "@/lib/server/auth";
import { applyDiff, loadState, supabaseConfigured } from "@/lib/server/db";
import { pushConfigured, sendToAll } from "@/lib/server/push";
import { diffState, isEmptyDiff } from "@/lib/sync";

// Vercel Cron → GET /api/cron/briefing?kind=morning|evening
// morning: pushes today's Mentor Directive and records a progress snapshot.
// evening: nudges only if today's check-in is missing or floors are slipping.

export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!supabaseConfigured()) return Response.json({ skipped: "Supabase not configured" });

  const kind = new URL(req.url).searchParams.get("kind") === "evening" ? "evening" : "morning";
  const state = await loadState();
  if (!state) return Response.json({ skipped: "No data yet — open the app once first." });
  const today = todayISO(state.settings.timezone);

  // Daily snapshot keeps audit pace deltas accurate even on days the app isn't opened.
  const snapped = reduce(state, { type: "snapshot/take", date: today }, { today, source: "app" });
  const diff = diffState(state, snapped);
  if (!isEmptyDiff(diff)) await applyDiff(diff);

  if (!pushConfigured()) return Response.json({ snapshot: true, push: "not configured" });

  if (kind === "morning") {
    const n = briefingNotification(snapped, today);
    return Response.json(await sendToAll({ ...n, url: "/", tag: "apex-morning" }));
  }

  const checkedIn = snapped.checkins.some((c) => c.date === today);
  const behind = floorChecks(snapped, today, weekStart(today)).filter((f) => f.behind && !f.met);
  if (checkedIn && !behind.length) return Response.json({ skipped: "On track — no nudge needed" });
  const body = [
    !checkedIn ? "Today's check-in is missing. 30 seconds. Unlogged days don't count." : null,
    behind.length ? `Behind on: ${behind.map((f) => `${FLOOR_LABEL[f.key].label} ${f.actual}/${f.floor}`).join(", ")}.` : null,
  ]
    .filter(Boolean)
    .join("\n");
  return Response.json(await sendToAll({ title: "APEX · Evening audit", body, url: "/#checkin", tag: "apex-evening" }));
}
