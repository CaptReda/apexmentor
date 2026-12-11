import {
  addDays,
  clamp,
  daysBetween,
  fmtShort,
  inRange,
  isoWeekday,
  weekStart,
} from "./dates";
import {
  CEFR_LADDER,
  type AppState,
  type Floors,
  type Goal,
  type GoalKind,
  type ISODate,
  type PaceStatus,
  type Settings,
  type StudyItem,
  type StudyStatus,
  type WeekMode,
} from "./types";

// ─────────────────────────────────────────────────────────────
// Progress model — how each pillar's completion % is derived
// ─────────────────────────────────────────────────────────────

const FIRST_READ_SCORE: Record<StudyStatus, number> = {
  not_started: 0,
  first_read: 1,
  reviewed: 1,
  mastered: 1,
};
const PEDS_MASTERY_SCORE: Record<StudyStatus, number> = {
  not_started: 0,
  first_read: 0.4,
  reviewed: 0.75,
  mastered: 1,
};
const EXAM_REVIEW_SCORE: Record<StudyStatus, number> = {
  not_started: 0,
  first_read: 0.25,
  reviewed: 0.6,
  mastered: 1,
};

export const PILLAR_META: Record<GoalKind, { label: string; short: string; color: string; formula: string }> = {
  peds: {
    label: "Pediatrics Mastery",
    short: "Peds",
    color: "#7DD3FC",
    formula: "75% module mastery (First Read 40 · Reviewed 75 · Mastered 100) + 25% peds question bank",
  },
  step1_read: {
    label: "Step 1 · First Read",
    short: "Step 1 Read",
    color: "#A5B4FC",
    formula: "Average first-pass completion across all 14 Step 1 systems/disciplines",
  },
  body: {
    label: "Body Transformation",
    short: "Body",
    color: "#FDBA74",
    formula: "Average of weight and body-fat progress from start → goal; adherence gates the status",
  },
  step1_exam: {
    label: "Step 1 · Exam Readiness",
    short: "Step 1 Exam",
    color: "#C4B5FD",
    formula: "40% system review depth + 40% Qbank completion + 20% latest NBME vs target",
  },
  spanish: {
    label: "Spanish Fluency",
    short: "Spanish",
    color: "#F9A8D4",
    formula: "CEFR ladder A1 → C1 with progress inside the current level",
  },
  cv: {
    label: "CV & Required Courses",
    short: "CV",
    color: "#86EFAC",
    formula: "Completed courses ÷ all tracked courses (mandatory + CV boosters)",
  },
  custom: {
    label: "Custom Goal",
    short: "Goal",
    color: "#E7E5E4",
    formula: "Manually reported progress (by you or the mentor)",
  },
};

function avg(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

export function step1FirstReadPct(items: StudyItem[]): number {
  const s = items.filter((i) => i.track === "step1");
  return clamp(avg(s.map((i) => (FIRST_READ_SCORE[i.status] === 1 ? 100 : i.firstReadPct))));
}

export function pedsModulePct(items: StudyItem[]): number {
  const p = items.filter((i) => i.track === "peds");
  return clamp(
    avg(
      p.map((i) =>
        i.status === "not_started" ? (i.firstReadPct / 100) * PEDS_MASTERY_SCORE.first_read * 100 : PEDS_MASTERY_SCORE[i.status] * 100,
      ),
    ),
  );
}

export function latestBodyMetric(state: AppState, field: "weight" | "bodyFat"): number | null {
  const sorted = [...state.bodyMetrics].filter((m) => m[field] != null).sort((a, b) => (a.date < b.date ? 1 : -1));
  return sorted[0]?.[field] ?? null;
}

export function bodyCompositionPct(state: AppState): number {
  const g = state.settings.bodyGoal;
  const w = latestBodyMetric(state, "weight");
  const bf = latestBodyMetric(state, "bodyFat");
  const parts: number[] = [];
  if (w != null && g.startWeight !== g.goalWeight) parts.push(clamp(((g.startWeight - w) / (g.startWeight - g.goalWeight)) * 100));
  if (bf != null && g.startBodyFat !== g.goalBodyFat)
    parts.push(clamp(((g.startBodyFat - bf) / (g.startBodyFat - g.goalBodyFat)) * 100));
  return avg(parts);
}

export function latestNbme(state: AppState) {
  return [...state.nbme].sort((a, b) => (a.date < b.date ? 1 : -1))[0] ?? null;
}

export function examReadinessPct(state: AppState): number {
  const subjects = state.studyItems.filter((i) => i.track === "step1");
  const review = avg(subjects.map((i) => EXAM_REVIEW_SCORE[i.status]));
  const p = state.settings.examPrep;
  const qbank = p.step1QbankTotal > 0 ? Math.min(1, p.step1QbankDone / p.step1QbankTotal) : 0;
  const nb = latestNbme(state);
  const nbmeScore = nb ? clamp((nb.score - 150) / Math.max(1, p.nbmeTarget - 150), 0, 1) : 0;
  return clamp((0.4 * review + 0.4 * qbank + 0.2 * nbmeScore) * 100);
}

export function spanishPct(settings: Settings): number {
  const idx = CEFR_LADDER.indexOf(settings.cefrLevel);
  if (idx >= CEFR_LADDER.length - 1) return 100;
  return clamp(((idx + settings.cefrProgress / 100) / (CEFR_LADDER.length - 1)) * 100);
}

export function coursesPct(state: AppState): number {
  if (!state.courses.length) return 0;
  return (state.courses.filter((c) => c.status === "completed").length / state.courses.length) * 100;
}

export function pedsPct(state: AppState): number {
  const p = state.settings.examPrep;
  const q = p.pedsQTotal > 0 ? Math.min(1, p.pedsQDone / p.pedsQTotal) * 100 : 0;
  return clamp(0.75 * pedsModulePct(state.studyItems) + 0.25 * q);
}

export function goalProgress(state: AppState, goal: Goal): number {
  switch (goal.kind) {
    case "peds":
      return pedsPct(state);
    case "step1_read":
      return step1FirstReadPct(state.studyItems);
    case "body":
      return bodyCompositionPct(state);
    case "step1_exam":
      return examReadinessPct(state);
    case "spanish":
      return spanishPct(state.settings);
    case "cv":
      return coursesPct(state);
    default:
      return clamp(goal.manualProgress);
  }
}

// ─────────────────────────────────────────────────────────────
// Pace engine
// ─────────────────────────────────────────────────────────────

export function expectedPct(goal: Goal, today: ISODate): number {
  const total = daysBetween(goal.startDate, goal.deadline);
  if (total <= 0) return 100;
  const elapsed = clamp(daysBetween(goal.startDate, today), 0, total);
  return clamp(Math.pow(elapsed / total, goal.paceExponent || 1) * 100);
}

export const PACE_THRESHOLDS = { watch: -4, off: -10 };

export function statusFromDelta(delta: number, pct: number): PaceStatus {
  if (pct >= 100) return "complete";
  if (delta >= PACE_THRESHOLDS.watch) return "on_track";
  if (delta >= PACE_THRESHOLDS.off) return "watch";
  return "off_track";
}

export const STATUS_LABEL: Record<PaceStatus, string> = {
  on_track: "ON TRACK",
  watch: "WATCH",
  off_track: "OFF TRACK",
  complete: "COMPLETE",
};

export interface GoalEval {
  goal: Goal;
  pct: number;
  expected: number;
  delta: number;
  status: PaceStatus;
  daysLeft: number;
  weeksLeft: number;
  /** % points per week required from today to land exactly on the deadline. */
  requiredPerWeek: number;
  nextAction: string;
  rateNote: string;
}

function worse(a: PaceStatus, b: PaceStatus): PaceStatus {
  const rank: Record<PaceStatus, number> = { complete: 0, on_track: 1, watch: 2, off_track: 3 };
  return rank[a] >= rank[b] ? a : b;
}

export function evaluateGoal(state: AppState, goal: Goal, today: ISODate): GoalEval {
  const pct = goalProgress(state, goal);
  const expected = expectedPct(goal, today);
  const delta = pct - expected;
  let status = statusFromDelta(delta, pct);
  const daysLeft = Math.max(0, daysBetween(today, goal.deadline));
  const weeksLeft = Math.max(daysLeft / 7, 0.1);
  const requiredPerWeek = Math.max(0, (100 - pct) / weeksLeft);

  // Adherence gate for body: being on pace by the scale but skipping training
  // still earns a WATCH.
  if (goal.kind === "body" && status === "on_track") {
    const ws = weekStart(today);
    const prev = weekTotals(state, addDays(ws, -7));
    const prevFloor = floorsFor(state.settings, addDays(ws, -7));
    if (prev.workouts < prevFloor.workouts - 1) status = worse(status, "watch");
  }

  return {
    goal,
    pct,
    expected,
    delta,
    status,
    daysLeft,
    weeksLeft,
    requiredPerWeek,
    nextAction: nextActionFor(state, goal, today),
    rateNote: rateNoteFor(state, goal, pct, weeksLeft),
  };
}

export function evaluateGoals(state: AppState, today: ISODate): GoalEval[] {
  return state.goals
    .filter((g) => !g.archived)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((g) => evaluateGoal(state, g, today));
}

function rateNoteFor(state: AppState, goal: Goal, pct: number, weeksLeft: number): string {
  const w = weeksLeft.toFixed(1);
  switch (goal.kind) {
    case "step1_read": {
      const n = state.studyItems.filter((i) => i.track === "step1").length;
      const remaining = ((100 - pct) / 100) * n;
      return `${(remaining / weeksLeft).toFixed(2)} systems/week for ${w} weeks`;
    }
    case "peds": {
      const mods = state.studyItems.filter((i) => i.track === "peds" && i.status !== "mastered").length;
      return `${mods} modules short of Mastered · ${(mods / weeksLeft).toFixed(2)}/week`;
    }
    case "step1_exam": {
      const p = state.settings.examPrep;
      const left = Math.max(0, p.step1QbankTotal - p.step1QbankDone);
      return `${Math.ceil(left / weeksLeft)} Qbank questions/week to finish by deadline`;
    }
    case "body": {
      const w8 = latestBodyMetric(state, "weight");
      const g = state.settings.bodyGoal;
      if (w8 == null) return "Log a weigh-in to compute rate";
      return `${(Math.max(0, w8 - g.goalWeight) / weeksLeft).toFixed(2)} ${state.settings.units}/week to goal`;
    }
    case "spanish":
      return `${((100 - pct) / weeksLeft).toFixed(1)} pts/week up the CEFR ladder`;
    case "cv": {
      const left = state.courses.filter((c) => c.status !== "completed").length;
      return `${left} courses left · ${(left / (weeksLeft / 4.345)).toFixed(1)}/month`;
    }
    default:
      return `${((100 - pct) / weeksLeft).toFixed(1)} pts/week`;
  }
}

function nextActionFor(state: AppState, goal: Goal, today: ISODate): string {
  const ws = weekStart(today);
  const totals = weekTotals(state, ws);
  const floors = floorsFor(state.settings, ws);
  switch (goal.kind) {
    case "step1_read": {
      const s = state.studyItems.filter((i) => i.track === "step1").sort((a, b) => a.sortOrder - b.sortOrder);
      const inProg = s.filter((i) => i.status === "not_started" && i.firstReadPct > 0).sort((a, b) => b.firstReadPct - a.firstReadPct)[0];
      if (inProg) return `Finish ${inProg.name} first read (${Math.round(inProg.firstReadPct)}% → 100%)`;
      const next = s.find((i) => i.status === "not_started");
      return next ? `Open ${next.name} — start the first pass today` : "First read complete — begin dedicated review";
    }
    case "peds": {
      const p = state.studyItems.filter((i) => i.track === "peds").sort((a, b) => a.sortOrder - b.sortOrder);
      const inProg = p.find((i) => i.status === "not_started" && i.firstReadPct > 0);
      if (inProg) return `Close out ${inProg.name} (${Math.round(inProg.firstReadPct)}% read)`;
      const next = p.find((i) => i.status === "not_started") ?? p.find((i) => i.status === "first_read");
      if (!next) return "All modules reviewed — drill mixed peds blocks";
      return next.status === "not_started" ? `Start ${next.name}` : `Active-recall ${next.name} → Reviewed`;
    }
    case "body": {
      const left = floors.workouts - totals.workouts;
      if (left > 0) return `${left} session${left > 1 ? "s" : ""} left to hit ${floors.workouts}/wk`;
      const last = [...state.bodyMetrics].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
      if (!last || daysBetween(last.date, today) >= 7) return "Weigh-in overdue — log weight + body fat";
      return "Workout floor met — hit protein daily and keep 7h sleep";
    }
    case "step1_exam": {
      const p = state.settings.examPrep;
      const done = state.studyItems.filter((i) => i.track === "step1" && i.status !== "not_started").length;
      if (p.step1QbankDone < p.step1QbankTotal)
        return `40-Q timed block on ${done} completed system${done === 1 ? "" : "s"} (${p.step1QbankDone}/${p.step1QbankTotal})`;
      return "Schedule the next NBME self-assessment";
    }
    case "spanish": {
      const left = floors.spanishMinutes - totals.spanishMinutes;
      if (left > 0) return `${left} speaking min left this week`;
      return "Speaking floor met — book a live conversation partner";
    }
    case "cv": {
      const next = state.courses
        .filter((c) => c.status !== "completed")
        .sort((a, b) => (a.deadline ?? "9999") < (b.deadline ?? "9999") ? -1 : 1)[0];
      return next ? `Advance ${next.title}${next.deadline ? ` · due ${fmtShort(next.deadline)}` : ""}` : "All courses complete";
    }
    default:
      return goal.notes || "Report progress to your mentor";
  }
}

// ─────────────────────────────────────────────────────────────
// Weekly floors & rotation load
// ─────────────────────────────────────────────────────────────

export function weekModeFor(settings: Settings, ws: ISODate): WeekMode {
  return settings.weekModes[ws] ?? "standard";
}

export function floorsFor(settings: Settings, ws: ISODate): Floors {
  return settings.floors[weekModeFor(settings, ws)];
}

export interface WeekTotals {
  studyBlocks: number;
  workouts: number;
  spanishMinutes: number;
  nutritionDays: number;
  checkinDays: number;
}

export function weekTotals(state: AppState, ws: ISODate): WeekTotals {
  const we = addDays(ws, 6);
  const checkins = state.checkins.filter((c) => inRange(c.date, ws, we));
  return {
    studyBlocks: checkins.reduce((a, c) => a + c.studyBlocks, 0),
    workouts: state.workouts.filter((w) => inRange(w.date, ws, we)).length,
    spanishMinutes: state.spanishSessions.filter((s) => inRange(s.date, ws, we)).reduce((a, s) => a + s.minutes, 0),
    nutritionDays: checkins.filter((c) => c.nutrition === "on").length,
    checkinDays: checkins.length,
  };
}

export const FLOOR_LABEL: Record<keyof Floors, { label: string; unit: string }> = {
  studyBlocks: { label: "Study blocks", unit: "blocks" },
  workouts: { label: "Workouts", unit: "sessions" },
  spanishMinutes: { label: "Spanish speaking", unit: "min" },
  nutritionDays: { label: "Nutrition on-plan", unit: "days" },
};

export interface FloorCheck {
  key: keyof Floors;
  actual: number;
  floor: number;
  /** Pro-rated expectation for the current day of the week. */
  proRated: number;
  ratio: number;
  behind: boolean;
  met: boolean;
}

export function floorChecks(state: AppState, today: ISODate, ws: ISODate = weekStart(today)): FloorCheck[] {
  const totals = weekTotals(state, ws);
  const floors = floorsFor(state.settings, ws);
  const isCurrent = ws === weekStart(today);
  const dayFrac = isCurrent ? isoWeekday(today) / 7 : 1;
  // A floor of 0 means "not tracked" — new accounts start with none.
  return (Object.keys(floors) as (keyof Floors)[]).filter((key) => floors[key] > 0).map((key) => {
    const floor = floors[key];
    const actual = totals[key];
    const proRated = floor * dayFrac;
    return {
      key,
      actual,
      floor,
      proRated,
      ratio: floor > 0 ? actual / floor : 1,
      behind: actual < proRated * 0.8 - 0.01,
      met: actual >= floor,
    };
  });
}

// ─────────────────────────────────────────────────────────────
// Streaks
// ─────────────────────────────────────────────────────────────

function dayStreak(dates: Set<ISODate>, today: ISODate): number {
  // A streak survives if today isn't logged yet — it counts back from yesterday.
  let d = dates.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (dates.has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

export function streaks(state: AppState, today: ISODate) {
  const spanishDays = new Set(state.spanishSessions.filter((s) => s.minutes > 0).map((s) => s.date));
  const nutritionDays = new Set(state.checkins.filter((c) => c.nutrition === "on" || c.proteinHit).map((c) => c.date));
  const checkinDays = new Set(state.checkins.map((c) => c.date));

  // Workout streak = consecutive completed weeks meeting that week's floor
  // (heavy weeks use the lighter floor, so streaks survive brutal rotations).
  let wk = addDays(weekStart(today), -7);
  let workoutWeeks = 0;
  for (let i = 0; i < 104; i++) {
    const t = weekTotals(state, wk);
    const floor = floorsFor(state.settings, wk).workouts;
    if (floor > 0 && t.workouts >= floor) {
      workoutWeeks++;
      wk = addDays(wk, -7);
    } else break;
  }
  const curTotals = weekTotals(state, weekStart(today));
  const curFloor = floorsFor(state.settings, weekStart(today)).workouts;
  if (curFloor > 0 && curTotals.workouts >= curFloor) workoutWeeks++;

  return {
    spanish: dayStreak(spanishDays, today),
    nutrition: dayStreak(nutritionDays, today),
    checkin: dayStreak(checkinDays, today),
    workoutWeeks,
  };
}

export function overallStatus(evals: GoalEval[]): PaceStatus {
  return evals.reduce<PaceStatus>((acc, e) => worse(acc, e.status === "complete" ? "on_track" : e.status), "on_track");
}
