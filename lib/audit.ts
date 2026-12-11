import { addDays, fmtShort, inRange, weekStart } from "./dates";
import { buildBriefing } from "./directive";
import {
  FLOOR_LABEL,
  PILLAR_META,
  STATUS_LABEL,
  evaluateGoals,
  expectedPct,
  floorChecks,
  statusFromDelta,
  streaks,
  weekModeFor,
  type FloorCheck,
} from "./pace";
import type { AppState, ISODate, PaceStatus } from "./types";

export interface PaceRow {
  goalId: string;
  title: string;
  short: string;
  start: number;
  end: number;
  change: number;
  expected: number;
  delta: number;
  status: PaceStatus;
}

export interface WeeklyAudit {
  weekStart: ISODate;
  weekEnd: ISODate;
  isCurrent: boolean;
  mode: "standard" | "heavy";
  rotation: string;
  floors: FloorCheck[];
  wins: string[];
  setbacks: string[];
  pace: PaceRow[];
  nextFocus: string[];
  score: number;
  grade: string;
  verdict: string;
  streaks: ReturnType<typeof streaks>;
}

function snapshotAt(state: AppState, goalId: string, date: ISODate): number | null {
  const s = state.snapshots
    .filter((x) => x.goalId === goalId && x.date <= date)
    .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  return s ? s.pct : null;
}

function grade(score: number): string {
  if (score >= 93) return "A";
  if (score >= 85) return "A−";
  if (score >= 78) return "B+";
  if (score >= 70) return "B";
  if (score >= 60) return "C";
  if (score >= 50) return "D";
  return "F";
}

export function buildWeeklyAudit(state: AppState, today: ISODate, ws: ISODate = weekStart(today)): WeeklyAudit {
  const we = addDays(ws, 6);
  const isCurrent = ws === weekStart(today);
  const endDate = isCurrent ? today : we;
  const floors = floorChecks(state, today, ws);
  const events = state.activity.filter((a) => inRange(a.date, ws, we));
  const wins = events.filter((a) => a.kind === "win").map((a) => a.text);
  const setbacks = events.filter((a) => a.kind === "setback").map((a) => a.text);
  for (const f of floors) {
    if (f.met) wins.push(`${FLOOR_LABEL[f.key].label} floor hit: ${f.actual}/${f.floor} ${FLOOR_LABEL[f.key].unit}`);
    else if (!isCurrent) setbacks.push(`Missed ${FLOOR_LABEL[f.key].label.toLowerCase()} floor: ${f.actual}/${f.floor} ${FLOOR_LABEL[f.key].unit}`);
  }

  const live = evaluateGoals(state, today);
  const pace: PaceRow[] = live.map((e) => {
    const start = snapshotAt(state, e.goal.id, ws) ?? snapshotAt(state, e.goal.id, addDays(ws, 6)) ?? e.pct;
    const end = isCurrent ? e.pct : snapshotAt(state, e.goal.id, addDays(we, 1)) ?? e.pct;
    const expected = expectedPct(e.goal, endDate);
    const delta = end - expected;
    return {
      goalId: e.goal.id,
      title: e.goal.title,
      short: PILLAR_META[e.goal.kind].short,
      start,
      end,
      change: end - start,
      expected,
      delta,
      status: statusFromDelta(delta, end),
    };
  });

  const floorScore = floors.reduce((a, f) => a + Math.min(1, f.floor > 0 ? f.actual / (isCurrent ? Math.max(f.proRated, 0.0001) : f.floor) : 1), 0) / floors.length;
  // Score: 55% weekly floors (pro-rated mid-week) + 45% pace (on track = 1, watch = 0.5, off = 0)
  const PACE_CREDIT: Record<PaceStatus, number> = { complete: 1, on_track: 1, watch: 0.5, off_track: 0 };
  const paceScore = pace.reduce((a, p) => a + PACE_CREDIT[p.status], 0) / Math.max(1, pace.length);
  const score = Math.round(Math.min(1, floorScore) * 55 + paceScore * 45);

  const briefing = buildBriefing(state, today);
  const nextFocus = briefing.priorities.map((p) => p.text);
  for (const f of floors.filter((x) => !x.met)) {
    const line = `Rebuild ${FLOOR_LABEL[f.key].label.toLowerCase()} to ≥${f.floor} ${FLOOR_LABEL[f.key].unit}`;
    if (nextFocus.length < 5) nextFocus.push(line);
  }

  const offs = pace.filter((p) => p.status === "off_track");
  const verdict = offs.length
    ? `Not acceptable on ${offs.map((o) => o.short).join(", ")}. Fix the system, not just the week.`
    : score >= 80
      ? "Strong week. Repeat it — consistency is the strategy."
      : "Serviceable, not elite. Tighten the floors next week.";

  return {
    weekStart: ws,
    weekEnd: we,
    isCurrent,
    mode: weekModeFor(state.settings, ws),
    rotation: state.settings.rotation,
    floors,
    wins,
    setbacks,
    pace,
    nextFocus,
    score,
    grade: grade(score),
    verdict,
    streaks: streaks(state, today),
  };
}

export function auditToMarkdown(a: WeeklyAudit, name: string): string {
  const sign = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}`;
  const lines: string[] = [];
  lines.push(`# APEX Weekly Audit — ${fmtShort(a.weekStart)}–${fmtShort(a.weekEnd)}${a.isCurrent ? " (to date)" : ""}`);
  lines.push(`${name} · Rotation: ${a.rotation} · ${a.mode === "heavy" ? "Heavy Clinical Shift Week" : "Standard Week"}`);
  lines.push(`Score: ${a.score}/100 (${a.grade}) — ${a.verdict}`);
  lines.push("");
  lines.push("## Weekly floors");
  for (const f of a.floors) {
    lines.push(`- ${f.met ? "✅" : a.isCurrent ? "⏳" : "❌"} ${FLOOR_LABEL[f.key].label}: ${f.actual}/${f.floor} ${FLOOR_LABEL[f.key].unit}`);
  }
  lines.push("");
  lines.push("## Pace (actual vs required)");
  for (const p of a.pace) {
    lines.push(
      `- ${p.title}: ${p.end.toFixed(1)}% (${sign(p.change)} this week) vs ${p.expected.toFixed(1)}% required → ${sign(p.delta)} pts · ${STATUS_LABEL[p.status]}`,
    );
  }
  lines.push("");
  lines.push("## Wins");
  lines.push(...(a.wins.length ? a.wins.map((w) => `- ${w}`) : ["- None logged."]));
  lines.push("");
  lines.push("## Missed / setbacks");
  lines.push(...(a.setbacks.length ? a.setbacks.map((w) => `- ${w}`) : ["- None."]));
  lines.push("");
  lines.push("## Streaks");
  lines.push(
    `- Spanish: ${a.streaks.spanish}d · Nutrition: ${a.streaks.nutrition}d · Check-in: ${a.streaks.checkin}d · Workout floor: ${a.streaks.workoutWeeks} wk`,
  );
  lines.push("");
  lines.push("## Next week's focus");
  lines.push(...a.nextFocus.map((f, i) => `${i + 1}. ${f}`));
  return lines.join("\n");
}
