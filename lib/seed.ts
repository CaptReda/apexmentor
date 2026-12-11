import { addDays, daysBetween, isoWeekday, weekStart } from "./dates";
import { goalProgress } from "./pace";
import type {
  ActivityEvent,
  AppState,
  BodyMetric,
  Course,
  DailyCheckin,
  Goal,
  ISODate,
  LiftPR,
  SpanishSession,
  StudyItem,
  StudyStatus,
  Workout,
} from "./types";

// Deterministic PRNG so the seeded history is stable across reloads.
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STEP1: [string, StudyStatus, number][] = [
  ["Cardio", "first_read", 100],
  ["Renal", "not_started", 60],
  ["Pulm", "reviewed", 100],
  ["Neuro", "not_started", 0],
  ["GI", "not_started", 15],
  ["Heme/Onc", "not_started", 0],
  ["Endo/Repro", "not_started", 0],
  ["MSK/Derm", "not_started", 0],
  ["Immuno", "first_read", 100],
  ["Micro", "not_started", 40],
  ["Pharm", "not_started", 10],
  ["Biochem", "first_read", 100],
  ["Path", "not_started", 45],
  ["Behavioral", "not_started", 0],
];

const PEDS: [string, StudyStatus, number][] = [
  ["Neonatology", "reviewed", 100],
  ["Growth & Development", "mastered", 100],
  ["Immunizations & Well-Child", "reviewed", 100],
  ["Nutrition & Feeding", "first_read", 100],
  ["Pediatric Infectious Disease", "first_read", 100],
  ["Respiratory & Airway", "first_read", 100],
  ["Congenital Heart Disease", "not_started", 50],
  ["GI & Hepatology", "not_started", 0],
  ["Nephrology & Urology", "not_started", 0],
  ["Neurology & Seizures", "not_started", 0],
  ["Endocrine & Metabolic", "not_started", 0],
  ["Heme/Onc", "not_started", 0],
  ["Genetics & Syndromes", "not_started", 30],
  ["Adolescent Medicine", "not_started", 0],
  ["Emergencies & Toxicology", "not_started", 0],
  ["Rheum & Immunology", "not_started", 0],
];

const COURSES: Omit<Course, "id">[] = [
  { title: "BLS Provider (AHA)", category: "mandatory", status: "completed", provider: "AHA", deadline: "2026-09-30", completedAt: "2026-09-12", notes: "" },
  { title: "Infection Prevention & Patient Safety", category: "mandatory", status: "completed", provider: "University", deadline: "2026-10-31", completedAt: "2026-10-03", notes: "" },
  { title: "Medical Ethics & Professionalism", category: "mandatory", status: "completed", provider: "University", deadline: "2026-11-30", completedAt: "2026-11-20", notes: "" },
  { title: "PALS", category: "mandatory", status: "in_progress", provider: "AHA", deadline: "2027-03-15", completedAt: null, notes: "Pairs with peds rotation" },
  { title: "Research Methods & Biostatistics", category: "mandatory", status: "in_progress", provider: "University", deadline: "2027-05-31", completedAt: null, notes: "" },
  { title: "ACLS", category: "mandatory", status: "planned", provider: "AHA", deadline: "2027-06-30", completedAt: null, notes: "" },
  { title: "Radiation Safety & Imaging Fundamentals", category: "mandatory", status: "planned", provider: "University", deadline: "2027-08-31", completedAt: null, notes: "" },
  { title: "Clinical Skills / OSCE Certification", category: "mandatory", status: "planned", provider: "University", deadline: "2027-10-15", completedAt: null, notes: "" },
  { title: "Good Clinical Practice (GCP)", category: "cv", status: "planned", provider: "Online", deadline: "2027-02-28", completedAt: null, notes: "Unlocks research roles" },
  { title: "Quality Improvement & Patient Safety Certificate", category: "cv", status: "in_progress", provider: "Online", deadline: "2027-04-30", completedAt: null, notes: "" },
  { title: "POCUS Fundamentals Workshop", category: "cv", status: "planned", provider: "Workshop", deadline: "2027-11-30", completedAt: null, notes: "" },
  { title: "Medical Spanish Certificate", category: "cv", status: "planned", provider: "Online", deadline: "2027-12-15", completedAt: null, notes: "Stack with fluency goal" },
];

export const DEFAULT_GOALS: Goal[] = [
  { id: "g_peds", title: "Pediatrics Mastery", kind: "peds", horizon: "H1 · Apr 2027", startDate: "2026-10-15", deadline: "2027-04-01", paceExponent: 1, manualProgress: 0, notes: "", sortOrder: 0, archived: false },
  { id: "g_step1_read", title: "Step 1 · First Read Complete", kind: "step1_read", horizon: "H1 · Apr 2027", startDate: "2026-09-01", deadline: "2027-04-01", paceExponent: 1, manualProgress: 0, notes: "Boards & Beyond / Bootcamp structure", sortOrder: 1, archived: false },
  { id: "g_body", title: "Body Transformation", kind: "body", horizon: "H1 · Apr 2027", startDate: "2026-10-01", deadline: "2027-04-01", paceExponent: 1, manualProgress: 0, notes: "", sortOrder: 2, archived: false },
  { id: "g_step1_exam", title: "Step 1 · Exam Completed", kind: "step1_exam", horizon: "H2 · Sep 2027", startDate: "2026-09-01", deadline: "2027-09-01", paceExponent: 1.8, manualProgress: 0, notes: "Back-loaded: dedicated period ramps after April", sortOrder: 3, archived: false },
  { id: "g_spanish", title: "Spanish Fluency (C1)", kind: "spanish", horizon: "H3 · Dec 2027", startDate: "2026-09-01", deadline: "2027-12-31", paceExponent: 1, manualProgress: 0, notes: "Conversational + clinical", sortOrder: 4, archived: false },
  { id: "g_cv", title: "CV & Required Courses", kind: "cv", horizon: "H3 · Dec 2027", startDate: "2026-09-01", deadline: "2027-12-31", paceExponent: 1, manualProgress: 0, notes: "", sortOrder: 5, archived: false },
];

function studyItems(track: "step1" | "peds", rows: [string, StudyStatus, number][], now: string): StudyItem[] {
  return rows.map(([name, status, pct], i) => ({
    id: `${track}_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
    track,
    name,
    status,
    firstReadPct: pct,
    sortOrder: i,
    updatedAt: now,
  }));
}

export function createSeedState(today: ISODate, timezone: string): AppState {
  const rand = mulberry32(20261211);
  const now = new Date().toISOString();
  const ws = weekStart(today);

  // ── Workouts: ~3–4 / week for the last 10 weeks; this week Mon + Wed so far.
  const workouts: Workout[] = [];
  const types = ["Upper Strength", "Lower Strength", "Push", "Pull", "Legs", "Conditioning", "Full Body"];
  for (let w = 10; w >= 1; w--) {
    const start = addDays(ws, -7 * w);
    const n = w === 2 ? 2 : rand() > 0.35 ? 4 : 3; // two weeks ago was a heavy shift week
    const days = [0, 2, 4, 5, 1, 3, 6].slice(0, n);
    days.forEach((d, i) => {
      workouts.push({
        id: `wo_seed_${w}_${i}`,
        date: addDays(start, d),
        type: types[Math.floor(rand() * types.length)],
        durationMin: 45 + Math.round(rand() * 30),
        source: "manual",
        notes: "",
      });
    });
  }
  const todayIdx = isoWeekday(today);
  [0, 2].filter((d) => d < todayIdx - 1).forEach((d, i) =>
    workouts.push({ id: `wo_seed_cur_${i}`, date: addDays(ws, d), type: i ? "Lower Strength" : "Upper Strength", durationMin: 55, source: "manual", notes: "" }),
  );

  // ── Daily check-ins: last 24 days (not today — the check-in invites you).
  const checkins: DailyCheckin[] = [];
  for (let d = 24; d >= 1; d--) {
    const date = addDays(today, -d);
    if (rand() < 0.08) continue; // a few missed check-ins
    const r = rand();
    const nutrition = r > 0.3 ? "on" : r > 0.14 ? "partial" : "off";
    checkins.push({
      id: date,
      date,
      studyBlocks: Math.max(0, Math.round(1 + rand() * 2.4 - (isoWeekday(date) === 7 ? 1 : 0))),
      nutrition,
      proteinHit: nutrition === "on" || rand() > 0.6,
      notes: "",
    });
  }

  // ── Spanish: 4–6 days a week of 10–25 min; occasional live conversations.
  const spanishSessions: SpanishSession[] = [];
  for (let d = 30; d >= 1; d--) {
    const date = addDays(today, -d);
    if (rand() < 0.3) continue;
    const convo = rand() > 0.85;
    spanishSessions.push({
      id: `es_seed_${d}`,
      date,
      minutes: convo ? 30 : 10 + Math.round(rand() * 15),
      type: convo ? "conversation" : rand() > 0.5 ? "speaking" : "listening",
      partner: convo ? (rand() > 0.5 ? "iTalki tutor" : "Language exchange") : "",
      notes: convo ? "Clinical history-taking role play" : "",
      source: "manual",
    });
  }

  // ── Body metrics: weekly weigh-ins since Oct 1 trending 198 → ~191.6 lb.
  const bodyMetrics: BodyMetric[] = [];
  const bodyStart = "2026-10-01";
  const totalDays = Math.max(1, daysBetween(bodyStart, today));
  for (let d = 0; d <= totalDays; d += 7) {
    const date = addDays(bodyStart, d);
    const t = d / totalDays;
    bodyMetrics.push({
      id: `bm_seed_${d}`,
      date,
      weight: Math.round((198 - 6.4 * t + (rand() - 0.5) * 1.2) * 10) / 10,
      bodyFat: Math.round((24 - 2.6 * t + (rand() - 0.5) * 0.4) * 10) / 10,
    });
  }
  const last = bodyMetrics[bodyMetrics.length - 1];
  if (last) {
    last.weight = 191.6;
    last.bodyFat = 21.4;
  }

  const lifts: LiftPR[] = [
    { id: "pr_squat", date: addDays(today, -9), lift: "Back Squat", value: 245, reps: 5, unit: "lb" },
    { id: "pr_bench", date: addDays(today, -16), lift: "Bench Press", value: 185, reps: 5, unit: "lb" },
    { id: "pr_dead", date: addDays(today, -23), lift: "Deadlift", value: 315, reps: 3, unit: "lb" },
    { id: "pr_ohp", date: addDays(today, -30), lift: "Overhead Press", value: 115, reps: 5, unit: "lb" },
    { id: "pr_pull", date: addDays(today, -12), lift: "Weighted Pull-up", value: 25, reps: 6, unit: "lb" },
  ];

  const courses: Course[] = COURSES.map((c, i) => ({ ...c, id: `course_${i + 1}` }));

  const activity: ActivityEvent[] = [
    ["Pulm moved to Reviewed", "step1_read", "win", -8],
    ["Cardio first read complete", "step1_read", "win", -11],
    ["Growth & Development → Mastered", "peds", "win", -13],
    ["New Back Squat PR: 245 × 5", "body", "win", -9],
    ["Missed weekly workout floor (2/4) — heavy shift week", "body", "setback", -10],
    ["Medical Ethics & Professionalism completed", "cv", "win", -21],
    ["30-min clinical Spanish conversation", "spanish", "log", -5],
    ["Baseline diagnostic: 168", "step1_exam", "log", -26],
  ].map(([text, pillar, kind, d], i) => {
    const date = addDays(today, d as number);
    return {
      id: `act_seed_${i}`,
      at: `${date}T20:00:00.000Z`,
      date,
      pillar: pillar as ActivityEvent["pillar"],
      kind: kind as ActivityEvent["kind"],
      text: text as string,
      source: "app" as const,
    };
  });

  const state: AppState = {
    version: 1,
    settings: {
      id: "me",
      displayName: "Doctor",
      rotation: "Pediatrics",
      units: "lb",
      timezone,
      weekModes: { [addDays(ws, -14)]: "heavy" },
      floors: {
        standard: { studyBlocks: 14, workouts: 4, spanishMinutes: 150, nutritionDays: 6 },
        heavy: { studyBlocks: 8, workouts: 3, spanishMinutes: 75, nutritionDays: 5 },
      },
      cefrLevel: "A2",
      cefrProgress: 20,
      bodyGoal: { startWeight: 198, goalWeight: 180, startBodyFat: 24, goalBodyFat: 15 },
      examPrep: {
        step1QbankDone: 220,
        step1QbankTotal: 3600,
        step1CorrectPct: 61,
        pedsQDone: 250,
        pedsQTotal: 1800,
        pedsCorrectPct: 68,
        nbmeTarget: 220,
      },
      sparringDefault: false,
      mentorVoice: "Orus",
      updatedAt: now,
    },
    goals: DEFAULT_GOALS,
    studyItems: [...studyItems("step1", STEP1, now), ...studyItems("peds", PEDS, now)],
    checkins,
    workouts,
    bodyMetrics,
    lifts,
    spanishSessions,
    courses,
    nbme: [{ id: "nbme_baseline", date: addDays(today, -26), name: "Baseline Diagnostic", score: 168 }],
    directives: [],
    activity,
    snapshots: [],
    calls: [],
  };

  // ── Weekly progress snapshots for trend lines and audit pace deltas.
  for (let w = 6; w >= 0; w--) {
    const date = addDays(ws, -7 * w);
    for (const g of state.goals) {
      const cur = goalProgress(state, g);
      const span = Math.max(1, daysBetween(g.startDate, today));
      const at = Math.max(0, daysBetween(g.startDate, date));
      const pct = Math.max(0, Math.round(cur * (at / span) * 10) / 10);
      state.snapshots.push({ id: `${date}:${g.id}`, date, goalId: g.id, pct });
    }
  }
  return state;
}
