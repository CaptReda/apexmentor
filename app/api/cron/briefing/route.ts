import { connection } from "next/server";
import { reduce } from "@/lib/actions";
import { todayISO, weekStart } from "@/lib/dates";
import { briefingNotification } from "@/lib/directive";
import { FLOOR_LABEL, floorChecks } from "@/lib/pace";
import { cronAuthorized } from "@/lib/server/auth";
import { applyDiff, listUserIds, loadState, supabaseConfigured } from "@/lib/server/db";
import { pushConfigured, sendToUser } from "@/lib/server/push";
import { diffState, isEmptyDiff } from "@/lib/sync";
import type { AppState } from "@/lib/types";

// Scheduled → GET /api/cron/briefing?kind=morning|evening, for every account.
// morning: pushes today's Mentor Directive and records a progress snapshot.
// evening: nudges only if today's check-in is missing or floors are slipping.
// Accounts with no goals yet get nothing (nothing to brief on).

function eveningBody(state: AppState, today: string): string | null {
  const checkedIn = state.checkins.some((c) => c.date === today);
  const behind = floorChecks(state, today, weekStart(today)).filter((f) => f.behind && !f.met);
  if (checkedIn && !behind.length) return null;
  return [
    !checkedIn ? "Today's check-in is missing. 30 seconds. Unlogged days don't count." : null,
    behind.length ? `Behind on: ${behind.map((f) => `${FLOOR_LABEL[f.key].label} ${f.actual}/${f.floor}`).join(", ")}.` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function GET(req: Request) {
  await connection();
  if (!cronAuthorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!supabaseConfigured()) return Response.json({ skipped: "Supabase not configured" });

  const kind = new URL(req.url).searchParams.get("kind") === "evening" ? "evening" : "morning";
  const report = { kind, accounts: 0, sent: 0, pruned: 0, errors: 0 };
  for (const userId of await listUserIds()) {
    try {
      const state = await loadState(userId);
      if (!state || !state.goals.some((g) => !g.archived)) continue;
      report.accounts++;
      const today = todayISO(state.settings.timezone);

      // Daily snapshot keeps audit pace deltas accurate even on days the app isn't opened.
      const snapped = reduce(state, { type: "snapshot/take", date: today }, { today, source: "app" });
      const diff = diffState(state, snapped);
      if (!isEmptyDiff(diff)) await applyDiff(userId, diff);
      if (!pushConfigured()) continue;

      const payload =
        kind === "morning"
          ? { ...briefingNotification(snapped, today), url: "/", tag: "apex-morning" }
          : (() => {
              const body = eveningBody(snapped, today);
              return body ? { title: "APEX · Evening audit", body, url: "/#checkin", tag: "apex-evening" } : null;
            })();
      if (!payload) continue;
      const r = await sendToUser(userId, payload);
      report.sent += r.sent;
      report.pruned += r.pruned;
    } catch (e) {
      report.errors++;
      console.error("[cron/briefing]", (e as Error).message);
    }
  }
  return Response.json(report);
}
