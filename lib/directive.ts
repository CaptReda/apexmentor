import { currentDirective } from "./actions";
import { addDays, isoWeekday, weekStart, weekdayShort } from "./dates";
import {
  FLOOR_LABEL,
  PILLAR_META,
  evaluateGoals,
  floorChecks,
  overallStatus,
  weekModeFor,
  type FloorCheck,
  type GoalEval,
} from "./pace";
import type { AppState, Directive, Floors, GoalKind, ISODate, PaceStatus } from "./types";

export interface Priority {
  text: string;
  pillar: GoalKind | "floor";
  severity: number;
}

export interface Briefing {
  tone: PaceStatus;
  headline: string;
  callouts: string[];
  priorities: Priority[];
  mentorDirective: Directive | null;
  heavyWeek: boolean;
  evals: GoalEval[];
  floors: FloorCheck[];
}

const pts = (n: number) => `${Math.abs(n).toFixed(1)} pts`;

function floorAction(f: FloorCheck, today: ISODate): string {
  const daysLeft = 8 - isoWeekday(today); // including today
  const left = Math.max(0, f.floor - f.actual);
  const perDay = Math.ceil(left / daysLeft);
  switch (f.key as keyof Floors) {
    case "workouts":
      return `Train today — ${left} session${left === 1 ? "" : "s"} left to hold the ${f.floor}/wk floor`;
    case "spanishMinutes":
      return `Speak Spanish ${Math.max(10, perDay)} min today (${left} min left this week)`;
    case "studyBlocks":
      return `Lock ${Math.max(1, perDay)} deep study block${perDay > 1 ? "s" : ""} today (${left} left this week)`;
    case "nutritionDays":
      return "Nutrition on-plan today: protein target + prepped meals";
  }
}

export function buildBriefing(state: AppState, today: ISODate): Briefing {
  const evals = evaluateGoals(state, today);
  const floors = floorChecks(state, today);
  const ws = weekStart(today);
  const heavyWeek = weekModeFor(state.settings, ws) === "heavy";
  const tone = overallStatus(evals);
  const off = evals.filter((e) => e.status === "off_track").sort((a, b) => a.delta - b.delta);
  const watch = evals.filter((e) => e.status === "watch").sort((a, b) => a.delta - b.delta);
  const behind = floors.filter((f) => f.behind && !f.met);

  // ── Headline
  let headline: string;
  if (!evals.length && !floors.length) {
    headline = "Nothing tracked yet. Tap the mic and tell APEX what you're working toward — it will set up your goals.";
  } else if (off.length) {
    const w = off[0];
    headline = `${off.length} pillar${off.length > 1 ? "s" : ""} off track. ${PILLAR_META[w.goal.kind].short} is ${pts(w.delta)} behind — today is not a maintenance day.`;
  } else if (watch.length) {
    headline = `Drift detected on ${watch.map((e) => PILLAR_META[e.goal.kind].short).join(" + ")}. Close the gap before it compounds.`;
  } else if (behind.length) {
    headline = "Pace is intact, but this week's floors are slipping. Protect the base.";
  } else {
    headline = "Every pillar on pace. Bank the margin — don't spend it.";
  }
  if (heavyWeek) headline += " Heavy shift week: floors cut, standards aren't.";

  // ── Callouts (pace drift + floor misses)
  const callouts: string[] = [];
  for (const e of [...off, ...watch]) {
    callouts.push(
      `${PILLAR_META[e.goal.kind].short}: ${e.pct.toFixed(0)}% vs ${e.expected.toFixed(0)}% required (−${pts(e.delta)}). Needs ${e.rateNote}.`,
    );
  }
  for (const f of behind) {
    callouts.push(
      `${FLOOR_LABEL[f.key].label}: ${f.actual}/${f.floor} ${FLOOR_LABEL[f.key].unit} — should be ≥${Math.round(f.proRated)} by ${weekdayShort(today)}.`,
    );
  }
  if (isoWeekday(today) <= 2) {
    const lastWs = addDays(ws, -7);
    const missed = floorChecks(state, today, lastWs).filter((f) => !f.met);
    if (missed.length) callouts.push(`Last week you missed ${missed.map((f) => FLOOR_LABEL[f.key].label.toLowerCase()).join(", ")}. No repeat.`);
  }
  if (evals.length && !state.checkins.some((c) => c.date === addDays(today, -1))) callouts.push("No check-in logged yesterday. Unlogged days don't count.");

  // ── Priorities (severity ranked, one per pillar)
  const candidates: Priority[] = [];
  for (const e of evals) {
    if (e.status === "complete") continue;
    const sev = e.status === "off_track" ? 3 : e.status === "watch" ? 2 : 0.5;
    candidates.push({ text: e.nextAction, pillar: e.goal.kind, severity: sev + Math.max(0, -e.delta) / 10 });
  }
  for (const f of floors) {
    if (f.met) continue;
    const sev = f.behind ? 1.6 + (1 - f.ratio) : 0.8 * (1 - f.ratio);
    candidates.push({ text: floorAction(f, today), pillar: "floor", severity: sev });
  }
  const seen = new Set<string>();
  const priorities = candidates
    .sort((a, b) => b.severity - a.severity)
    .filter((p) => {
      const k = p.pillar === "floor" ? p.text.split(" ")[0] : p.pillar;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 3);

  return { tone, headline, callouts: callouts.slice(0, 5), priorities, mentorDirective: currentDirective(state, today), heavyWeek, evals, floors };
}

/** Short push-notification friendly summary. */
export function briefingNotification(state: AppState, today: ISODate): { title: string; body: string } {
  const b = buildBriefing(state, today);
  const d = b.mentorDirective;
  const lead = d ? d.headline : b.headline;
  const pri = (d ? d.priorities : b.priorities.map((p) => p.text)).slice(0, 2).map((t, i) => `${i + 1}. ${t}`).join("\n");
  return { title: `APEX · ${weekdayShort(today)} directive`, body: `${lead}\n${pri}` };
}
