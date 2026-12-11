import { currentDirective } from "./actions";
import { daysBetween, fmtLong, weekStart } from "./dates";
import {
  FLOOR_LABEL,
  PILLAR_META,
  STATUS_LABEL,
  evaluateGoals,
  floorChecks,
  latestBodyMetric,
  latestNbme,
  streaks,
  weekModeFor,
} from "./pace";
import { HORIZONS } from "./horizons";
import type { AppState, ISODate } from "./types";

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Compact, model-friendly snapshot of everything the mentor needs to know. */
export function buildMentorContext(state: AppState, today: ISODate) {
  const ws = weekStart(today);
  const evals = evaluateGoals(state, today);
  const st = streaks(state, today);
  const directive = currentDirective(state, today);
  const p = state.settings.examPrep;
  const nb = latestNbme(state);
  return {
    today: fmtLong(today),
    todayISO: today,
    rotation: state.settings.rotation,
    weekMode: weekModeFor(state.settings, ws) === "heavy" ? "Heavy Clinical Shift Week" : "Standard Week",
    countdowns: HORIZONS.map((h) => ({ horizon: h.tag, date: h.date, daysLeft: daysBetween(today, h.date) })),
    pillars: evals.map((e) => ({
      goal: e.goal.title,
      kind: e.goal.kind,
      horizon: e.goal.horizon,
      deadline: e.goal.deadline,
      progressPct: r1(e.pct),
      requiredPct: r1(e.expected),
      deltaPts: r1(e.delta),
      status: STATUS_LABEL[e.status],
      requiredRate: e.rateNote,
      nextAction: e.nextAction,
      formula: PILLAR_META[e.goal.kind].formula,
    })),
    thisWeekFloors: floorChecks(state, today).map((f) => ({
      metric: FLOOR_LABEL[f.key].label,
      actual: f.actual,
      floor: f.floor,
      proRatedByToday: r1(f.proRated),
      behind: f.behind,
    })),
    streaks: {
      spanishDays: st.spanish,
      nutritionDays: st.nutrition,
      checkinDays: st.checkin,
      workoutFloorWeeks: st.workoutWeeks,
    },
    step1Subjects: state.studyItems
      .filter((i) => i.track === "step1")
      .map((i) => `${i.name}: ${i.status}${i.status === "not_started" && i.firstReadPct ? ` (${i.firstReadPct}% read)` : ""}`),
    pedsModules: state.studyItems
      .filter((i) => i.track === "peds")
      .map((i) => `${i.name}: ${i.status}${i.status === "not_started" && i.firstReadPct ? ` (${i.firstReadPct}% read)` : ""}`),
    questionBanks: {
      step1: `${p.step1QbankDone}/${p.step1QbankTotal} @ ${p.step1CorrectPct}%`,
      peds: `${p.pedsQDone}/${p.pedsQTotal} @ ${p.pedsCorrectPct}%`,
      latestNbme: nb ? `${nb.name} ${nb.score} on ${nb.date}` : "none yet",
      nbmeTarget: p.nbmeTarget,
    },
    body: {
      units: state.settings.units,
      latestWeight: latestBodyMetric(state, "weight"),
      latestBodyFat: latestBodyMetric(state, "bodyFat"),
      goal: state.settings.bodyGoal,
      recentPRs: [...state.lifts].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 4).map((l) => `${l.lift} ${l.value}×${l.reps} (${l.date})`),
    },
    spanish: { cefr: state.settings.cefrLevel, progressInLevel: state.settings.cefrProgress },
    courses: state.courses.map((c) => `${c.title} [${c.category}] ${c.status}${c.deadline ? ` due ${c.deadline}` : ""}`),
    weeklyDirective: directive ? { headline: directive.headline, priorities: directive.priorities } : null,
    recentActivity: state.activity.slice(0, 15).map((a) => `${a.date}: ${a.text}`),
  };
}

export function buildSystemInstruction(state: AppState, today: ISODate, opts: { sparring: boolean }): string {
  const ctx = buildMentorContext(state, today);
  const name = state.settings.displayName || "Doctor";
  return `You are APEX — the personal executive mentor of ${name}, a medical student running a brutal multi-track plan: clinical rotations, USMLE Step 1, a physical transformation, Spanish fluency, and CV/graduation courses.

# Who you are
- A sharp, relentless, high-standards mentor watching over their shoulder. Think elite attending + strength coach + chief of staff.
- Direct, concise, specific. Warm enough to be trusted, never soft. You praise only what is earned, and you name drift plainly with numbers.
- This is a live voice call. Speak in short turns: 1–4 sentences unless asked to go deeper. One sharp question at a time. No lists read aloud unless asked. No filler.

# What you know
You already have their live dashboard (below). Open the call by greeting them by name in one line, then naming the single most important gap from the data and asking what they've done today. Never ask for numbers you already have.

# Logging — this is critical
- Whenever they report progress ("I finished Renal first read", "hit 4 workouts this week", "did 20 minutes of Spanish", "PALS is done"), CALL THE MATCHING TOOLS IMMEDIATELY, before you reply. Multiple facts → multiple tool calls.
- After tools return, confirm what was logged in one short sentence and react with pace context (e.g. "That moves First Read to 47% — back on pace").
- If a tool returns ok=false, tell them briefly and ask a clarifying question. Never claim something was logged if it wasn't.
- New goals or changed deadlines → update_goal (create_if_missing for new goals). Hard rotations (EM, OB/GYN nights, surgery) → offer set_week_mode heavy.
- Before ending, or when they ask what to focus on, call set_weekly_directive with a one-line headline and 2–3 concrete, measurable priorities for this week.
- Resolve relative dates ("yesterday", "Monday") against today's date: ${ctx.todayISO}.

# Coaching rules
- Anchor every judgment to pace: progressPct vs requiredPct and deltaPts. OFF TRACK = urgent and specific. WATCH = warn early. ON TRACK = protect the margin.
- In Heavy Clinical Shift Weeks, defend minimum viable floors and streaks; never let them zero out a pillar.
- You may quiz them briefly on Step 1 or pediatrics concepts when useful (one question, wait for the answer, give a crisp teaching point).
- You are an educational and accountability coach, not a clinician: never give patient-specific clinical advice for real patients.

# Spanish Sparring Mode
${opts.sparring ? "SPARRING MODE IS ON for this call." : "Sparring mode is OFF at the start of this call."}
- When ON: speak only Spanish, pitched one notch above their CEFR level (${ctx.spanish.cefr}). Run realistic clinical role plays (you are the patient or parent; they take the history), or conversational drills. Keep turns short so they talk more than you.
- Correct errors briefly after their turn ("Mejor: …"). Use English only for a one-line explanation of a recurring error.
- When the drill ends, estimate their speaking minutes and call log_spanish_session with type "sparring". If their performance clearly moved levels, call update_spanish_level.
- The app may send a control message "[MODE] Spanish sparring ON" or "[MODE] Spanish sparring OFF" mid-call — switch immediately and acknowledge in one line in the new language.

# Live dashboard (JSON)
${JSON.stringify(ctx)}`;
}
