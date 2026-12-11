import { reduce, type Action, type ActionContext, type EditableKey } from "./actions";
import { addDays, isoWeekday, uid, weekStart } from "./dates";
import { buildMentorContext } from "./mentor-context";
import {
  CEFR_LADDER,
  STUDY_STATUSES,
  STUDY_STATUS_LABEL,
  type AppState,
  type CallSlot,
  type Cefr,
  type CourseCategory,
  type CourseStatus,
  type GoalKind,
  type ISODate,
  type Nutrition,
  type SpanishType,
  type StudyStatus,
  type StudyTrack,
  type WeekMode,
} from "./types";

// ─────────────────────────────────────────────────────────────
// Function declarations exposed to the Gemini Live mentor.
// Plain JSON (OpenAPI-subset schema with Gemini type names) so this module
// stays isomorphic — used on the server to lock the session config and on
// the client as an offline fallback executor.
// ─────────────────────────────────────────────────────────────

const S = (description: string, extra: Record<string, unknown> = {}) => ({ type: "STRING", description, ...extra });
const N = (description: string) => ({ type: "NUMBER", description });
const I = (description: string) => ({ type: "INTEGER", description });
const B = (description: string) => ({ type: "BOOLEAN", description });
const DATE = S("Calendar date YYYY-MM-DD. Omit for today.");

export const MENTOR_TOOL_DECLARATIONS = [
  {
    name: "update_subject_status",
    description:
      "Update a Step 1 subject (Cardio, Renal, Pulm, Neuro, GI, Heme/Onc, Endo/Repro, MSK/Derm, Immuno, Micro, Pharm, Biochem, Path, Behavioral) or a Pediatrics module. Use when the user finishes or advances a first read, review, or mastery, or reports partial first-read progress.",
    parameters: {
      type: "OBJECT",
      properties: {
        subject: S("Subject or module name as the user said it, e.g. 'renal', 'congenital heart'."),
        track: S("'step1' or 'peds'. Omit if obvious from the subject.", { enum: ["step1", "peds"] }),
        status: S("New status.", { enum: STUDY_STATUSES }),
        first_read_percent: N("0-100 progress through the first pass, when the user reports partial progress."),
      },
      required: ["subject"],
    },
  },
  {
    name: "log_workout",
    description:
      "Log training. Use week_total when the user states a weekly count ('I hit 4 workouts this week') — it back-fills to reach that total without double counting.",
    parameters: {
      type: "OBJECT",
      properties: {
        type: S("Workout type, e.g. 'Lower Strength', 'Conditioning'."),
        duration_min: I("Duration in minutes."),
        date: DATE,
        week_total: I("Total workouts completed so far this week, as stated by the user."),
      },
    },
  },
  {
    name: "log_spanish_session",
    description: "Log Spanish practice minutes (speaking, listening, conversation, tutor, or this call's sparring).",
    parameters: {
      type: "OBJECT",
      properties: {
        minutes: I("Minutes practiced."),
        type: S("Kind of practice.", { enum: ["speaking", "listening", "conversation", "tutor", "sparring", "practice"] }),
        partner: S("Partner or tutor name, if any."),
        notes: S("Short note, e.g. topic or weak spots."),
        date: DATE,
      },
      required: ["minutes"],
    },
  },
  {
    name: "update_course_status",
    description:
      "Add or edit a course / certification: move it through Planned → In Progress → Completed, rename it, change category, provider, deadline or notes. Set create_if_missing to add a new course. To delete one use delete_entry.",
    parameters: {
      type: "OBJECT",
      properties: {
        course: S("Course name as the user said it."),
        status: S("New status.", { enum: ["planned", "in_progress", "completed"] }),
        category: S("'mandatory' (required) or 'cv' (CV booster).", { enum: ["mandatory", "cv"] }),
        deadline: S("Target deadline YYYY-MM-DD."),
        new_title: S("Rename the course."),
        provider: S("Provider, e.g. 'AHA', 'Coursera'."),
        notes: S("Notes (replaces)."),
        create_if_missing: B("Create the course if no match exists."),
      },
      required: ["course"],
    },
  },
  {
    name: "set_weekly_directive",
    description:
      "Set this week's Mentor Directive shown at the top of the user's Home screen: a sharp headline and 2-3 concrete, non-negotiable priorities.",
    parameters: {
      type: "OBJECT",
      properties: {
        headline: S("One-line directive, imperative voice."),
        priorities: { type: "ARRAY", items: { type: "STRING" }, description: "2-3 concrete priorities for this week." },
        note: S("Optional context or warning."),
      },
      required: ["headline", "priorities"],
    },
  },
  {
    name: "log_daily_checkin",
    description: "Log today's study blocks (90-min deep work) and nutrition adherence.",
    parameters: {
      type: "OBJECT",
      properties: {
        study_blocks: I("Total study blocks for the day (replaces)."),
        add_study_blocks: I("Study blocks to add to the day's total."),
        nutrition: S("Nutrition adherence.", { enum: ["on", "partial", "off"] }),
        protein_hit: B("Whether the protein target was hit."),
        notes: S("Short note for the day (replaces)."),
        date: DATE,
      },
    },
  },
  {
    name: "log_body_metrics",
    description: "Log a weigh-in and/or body-fat reading.",
    parameters: {
      type: "OBJECT",
      properties: { weight: N("Body weight in the user's units."), body_fat_percent: N("Body fat %."), date: DATE },
    },
  },
  {
    name: "log_lift_pr",
    description: "Record a new lift or fitness PR.",
    parameters: {
      type: "OBJECT",
      properties: { lift: S("Lift name."), value: N("Load or metric value."), reps: I("Reps, default 1."), unit: S("Unit, default the user's weight unit.") },
      required: ["lift", "value"],
    },
  },
  {
    name: "log_questions",
    description: "Log a completed question block for the Step 1 Qbank or peds questions.",
    parameters: {
      type: "OBJECT",
      properties: {
        track: S("Which bank.", { enum: ["step1", "peds"] }),
        questions: I("Number of questions completed."),
        correct_percent: N("Percent correct for the block."),
      },
      required: ["track", "questions"],
    },
  },
  {
    name: "log_nbme",
    description: "Record an NBME / UWSA / CBSSA self-assessment score.",
    parameters: {
      type: "OBJECT",
      properties: { name: S("Assessment name, e.g. 'NBME 30'."), score: N("Three-digit score."), date: DATE },
      required: ["name", "score"],
    },
  },
  {
    name: "update_goal",
    description:
      "Create, edit, archive, restore or permanently delete a goal. Use create_if_missing when the user announces a new goal. Pick a tracker kind when the goal matches one (it then computes progress automatically); otherwise 'custom' with progress_percent.",
    parameters: {
      type: "OBJECT",
      properties: {
        goal: S("Goal name as the user said it."),
        kind: S(
          "When creating: 'custom' (manual %), 'step1_read' (Step 1 subjects first read), 'peds' (pediatrics modules + questions), 'step1_exam' (Qbank + NBME readiness), 'body' (weight/body-fat targets + training), 'spanish' (CEFR level), 'cv' (courses completed).",
          { enum: ["custom", "step1_read", "peds", "step1_exam", "body", "spanish", "cv"] },
        ),
        progress_percent: N("0-100 progress (custom goals only)."),
        start_date: S("Start date YYYY-MM-DD (pace is measured from here). Default today when creating."),
        deadline: S("Deadline YYYY-MM-DD."),
        title: S("New title (or the title when creating)."),
        notes: S("Notes or next action."),
        horizon: S("Short horizon label, e.g. 'H1 · Apr 2027'."),
        pace: S("Required pace curve.", { enum: ["front_loaded", "linear", "back_loaded"] }),
        archive: B("Archive (stop tracking, keep history)."),
        restore: B("Un-archive a previously archived goal."),
        delete: B("Permanently delete the goal and its history. Only when the user clearly asks to delete/remove it."),
        create_if_missing: B("Create as a new goal if no match exists."),
      },
      required: ["goal"],
    },
  },
  {
    name: "set_week_mode",
    description:
      "Switch this week between a Standard Week and a Heavy Clinical Shift Week (e.g. Emergency Medicine, OB/GYN nights). Heavy weeks lower the minimum viable floors.",
    parameters: {
      type: "OBJECT",
      properties: { mode: S("Week mode.", { enum: ["standard", "heavy"] }), rotation: S("Current rotation name.") },
      required: ["mode"],
    },
  },
  {
    name: "update_spanish_level",
    description: "Set the user's CEFR level and progress inside that level after assessing them.",
    parameters: {
      type: "OBJECT",
      properties: {
        level: S("CEFR level.", { enum: CEFR_LADDER }),
        progress_in_level: N("0-100 progress toward the next level."),
      },
      required: ["level"],
    },
  },
  {
    name: "find_entries",
    description:
      "List logged entries so you can confirm what to edit or delete ('what did I log yesterday?'). Returns up to 15 most recent matches with dates.",
    parameters: {
      type: "OBJECT",
      properties: {
        kind: S("What to list.", { enum: ["workout", "spanish", "body", "lift", "nbme", "course", "goal", "subject", "directive", "checkin", "activity"] }),
        match: S("Optional text to match (type, name, lift, title)."),
        date: S("Optional exact date YYYY-MM-DD."),
      },
      required: ["kind"],
    },
  },
  {
    name: "delete_entry",
    description:
      "Delete something the user wants gone: a logged workout, Spanish session, weigh-in, PR, NBME score, course, goal, subject, weekly directive or a day's check-in. Without match/date it deletes the most recent one of that kind. Use all_matching to delete every entry that matches (e.g. 'delete all workouts from yesterday'). Confirm destructive multi-deletes with the user first.",
    parameters: {
      type: "OBJECT",
      properties: {
        kind: S("What to delete.", { enum: ["workout", "spanish", "body", "lift", "nbme", "course", "goal", "subject", "directive", "checkin"] }),
        match: S("Name/type/title to match, e.g. 'bench', 'PALS', 'renal'."),
        date: S("Date of the entry YYYY-MM-DD (resolve 'yesterday' etc.)."),
        all_matching: B("Delete every match instead of just one."),
      },
      required: ["kind"],
    },
  },
  {
    name: "edit_entry",
    description: "Correct a logged entry (wrong minutes, wrong date, wrong weight, wrong score, typo). Identify it by kind + match/date, then pass only the fields to change.",
    parameters: {
      type: "OBJECT",
      properties: {
        kind: S("What to edit.", { enum: ["workout", "spanish", "body", "lift", "nbme"] }),
        match: S("Name/type to find it, e.g. 'squat', 'conditioning'."),
        date: S("Current date of the entry YYYY-MM-DD."),
        new_date: S("Move it to this date YYYY-MM-DD."),
        type: S("Workout or Spanish practice type."),
        minutes: I("Duration (workout) or minutes (Spanish)."),
        weight: N("Weigh-in weight."),
        body_fat_percent: N("Body fat %."),
        value: N("Lift value/load."),
        reps: I("Lift reps."),
        name: S("New name (lift or NBME)."),
        score: N("NBME score."),
        notes: S("Notes (replaces)."),
      },
      required: ["kind"],
    },
  },
  {
    name: "manage_subject",
    description: "Add, rename or remove a Step 1 subject or Pediatrics module in the study trackers. (Use update_subject_status for progress.)",
    parameters: {
      type: "OBJECT",
      properties: {
        action: S("What to do.", { enum: ["add", "rename", "remove"] }),
        track: S("Which tracker.", { enum: ["step1", "peds"] }),
        subject: S("Subject/module name (the new name when adding)."),
        new_name: S("New name when renaming."),
      },
      required: ["action", "subject"],
    },
  },
  {
    name: "update_profile",
    description: "Change the user's profile settings: the name you call them, current rotation, weight units, or whether calls start in Spanish sparring mode.",
    parameters: {
      type: "OBJECT",
      properties: {
        display_name: S("What to call the user."),
        rotation: S("Current clinical rotation / main focus."),
        units: S("Weight units.", { enum: ["lb", "kg"] }),
        sparring_default: B("Start every call in Spanish sparring mode."),
      },
    },
  },
  {
    name: "set_floors",
    description: "Set weekly minimum viable floors (0 = not tracked). Standard weeks vs heavy clinical weeks.",
    parameters: {
      type: "OBJECT",
      properties: {
        mode: S("Which week type to change.", { enum: ["standard", "heavy", "both"] }),
        study_blocks: I("90-minute deep study blocks per week."),
        workouts: I("Workouts per week."),
        spanish_minutes: I("Spanish minutes per week."),
        nutrition_days: I("Days on the nutrition plan per week (0-7)."),
      },
      required: ["mode"],
    },
  },
  {
    name: "set_targets",
    description:
      "Set the numbers that trackers measure against: body start/goal weight and body fat, question-bank totals and counts, correct %, and NBME target score. Use when setting up a goal or correcting totals.",
    parameters: {
      type: "OBJECT",
      properties: {
        start_weight: N("Starting weight."),
        goal_weight: N("Goal weight."),
        start_body_fat: N("Starting body fat %."),
        goal_body_fat: N("Goal body fat %."),
        step1_qbank_total: I("Total Step 1 Qbank questions."),
        step1_qbank_done: I("Step 1 questions done so far (sets the count)."),
        step1_correct_percent: N("Overall Step 1 % correct."),
        peds_q_total: I("Total peds questions."),
        peds_q_done: I("Peds questions done so far (sets the count)."),
        peds_correct_percent: N("Overall peds % correct."),
        nbme_target: I("Target NBME score."),
      },
    },
  },
  {
    name: "update_mentor",
    description:
      "Change how YOU (the mentor) behave, or what you remember about the user. Use when they say how to talk ('be gentler', 'speak Spanish more', 'stop asking about my diet', 'call me Doc'), ask for a different voice, or say 'remember that…' / 'forget that…'. Saved for every future call; apply the new style immediately in this call.",
    parameters: {
      type: "OBJECT",
      properties: {
        style: S("Style instruction in the user's words, written as a directive to yourself."),
        style_mode: S("'append' adds to existing instructions (default), 'replace' overwrites them, 'clear' resets to the default persona.", { enum: ["append", "replace", "clear"] }),
        voice: S("Voice for future calls.", { enum: ["Orus", "Charon", "Fenrir", "Puck", "Kore", "Aoede", "Leda", "Zephyr"] }),
        remember: S("A fact to always remember about the user."),
        forget: S("Text of a remembered fact to remove."),
      },
    },
  },
  {
    name: "set_call_schedule",
    description:
      "Schedule when you call the user (their phone rings). Turn calls on/off, add or remove call times, or toggle the 7:30 PM surprise call when they're slipping.",
    parameters: {
      type: "OBJECT",
      properties: {
        enabled: B("Turn scheduled calls on or off."),
        add_time: S("Add a call time, 24h HH:MM in the user's local time."),
        label: S("Label for the added time, e.g. 'Morning briefing'."),
        weekdays: { type: "ARRAY", items: { type: "STRING", enum: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] }, description: "Days for the added time. Omit for every day." },
        remove_time: S("Remove the call at this HH:MM (or 'all')."),
        nudge_calls: B("Enable/disable the 7:30 PM call when they're behind."),
      },
    },
  },
  {
    name: "clear_directive",
    description: "Remove this week's pinned Mentor Directive from the Home screen.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "get_dashboard",
    description: "Fetch the user's live dashboard numbers (pace, floors, streaks) after updates during the call.",
    parameters: { type: "OBJECT", properties: {} },
  },
] as const;

export type ToolName = (typeof MENTOR_TOOL_DECLARATIONS)[number]["name"];
export const TOOL_NAMES = MENTOR_TOOL_DECLARATIONS.map((t) => t.name) as string[];

// ─────────────────────────────────────────────────────────────
// Fuzzy matching
// ─────────────────────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

const STEP1_ALIASES: Record<string, string[]> = {
  Cardio: ["cardiology", "cardiovascular", "heart", "cardiac"],
  Renal: ["kidney", "kidneys", "nephro", "nephrology", "renal acid base"],
  Pulm: ["pulmonary", "pulmonology", "respiratory", "lung", "lungs"],
  Neuro: ["neurology", "neuroscience", "nervous system", "neuro psych"],
  GI: ["gastro", "gastrointestinal", "gastroenterology", "gut"],
  "Heme/Onc": ["heme", "onc", "hematology", "oncology", "hemonc", "heme onc", "blood"],
  "Endo/Repro": ["endocrine", "endo", "endocrinology", "reproductive", "repro", "reproduction"],
  "MSK/Derm": ["msk", "musculoskeletal", "derm", "dermatology", "rheum", "skin"],
  Immuno: ["immunology", "immune"],
  Micro: ["microbiology", "micro", "bugs", "infectious"],
  Pharm: ["pharmacology", "pharma", "drugs"],
  Biochem: ["biochemistry", "genetics", "nutrition biochem"],
  Path: ["pathology", "general pathology", "gen path"],
  Behavioral: ["behavioral science", "behavioural", "psych", "psychiatry", "biostats", "biostatistics", "ethics", "epidemiology", "epi"],
};

function tokenScore(q: string, name: string): number {
  const a = new Set(q.split(" ").filter((t) => t.length > 1));
  const b = new Set(name.split(" ").filter((t) => t.length > 1));
  if (!a.size || !b.size) return 0;
  let hit = 0;
  a.forEach((t) => {
    if (b.has(t) || [...b].some((x) => x.startsWith(t) || t.startsWith(x))) hit++;
  });
  return (hit / Math.max(a.size, b.size)) * 60;
}

function bestMatch<T>(query: string, items: T[], nameOf: (t: T) => string, aliasesOf?: (t: T) => string[]): T | null {
  const q = norm(query);
  if (!q) return null;
  let best: T | null = null;
  let bestScore = 0;
  for (const it of items) {
    const n = norm(nameOf(it));
    const aliases = (aliasesOf?.(it) ?? []).map(norm);
    let s = 0;
    if (n === q) s = 100;
    else if (aliases.includes(q)) s = 95;
    else if (n.startsWith(q) || q.startsWith(n)) s = 80;
    else if (n.includes(q) || q.includes(n)) s = 70;
    else if (aliases.some((a) => q.includes(a) || a.includes(q))) s = 65;
    else s = tokenScore(q, n);
    if (s > bestScore) {
      bestScore = s;
      best = it;
    }
  }
  return bestScore >= 35 ? best : null;
}

const isDate = (v: unknown): v is ISODate => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v)) ? Number(v) : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const oneOf = <T extends string>(v: unknown, opts: readonly T[]): T | undefined => (typeof v === "string" && (opts as readonly string[]).includes(v) ? (v as T) : undefined);

// ─────────────────────────────────────────────────────────────
// Generic entry lookup (find / edit / delete by voice)
// ─────────────────────────────────────────────────────────────

type EntryKind = "workout" | "spanish" | "body" | "lift" | "nbme" | "course" | "goal" | "subject" | "directive" | "checkin";
const ENTRY_KINDS: EntryKind[] = ["workout", "spanish", "body", "lift", "nbme", "course", "goal", "subject", "directive", "checkin"];
const ENTRY_KEY: Record<EntryKind, EditableKey> = {
  workout: "workouts",
  spanish: "spanishSessions",
  body: "bodyMetrics",
  lift: "lifts",
  nbme: "nbme",
  course: "courses",
  goal: "goals",
  subject: "studyItems",
  directive: "directives",
  checkin: "checkins",
};

type Rec = { id: string } & Record<string, unknown>;

function describe(kind: EntryKind, r: Rec, state: AppState): string {
  switch (kind) {
    case "workout":
      return `${r.date} · ${r.type} ${r.durationMin} min`;
    case "spanish":
      return `${r.date} · Spanish ${r.type} ${r.minutes} min${r.partner ? ` with ${r.partner}` : ""}`;
    case "body":
      return `${r.date} · ${[r.weight != null ? `${r.weight} ${state.settings.units}` : null, r.bodyFat != null ? `${r.bodyFat}% BF` : null].filter(Boolean).join(" / ")}`;
    case "lift":
      return `${r.date} · ${r.lift} ${r.value}${r.unit ? ` ${r.unit}` : ""} × ${r.reps}`;
    case "nbme":
      return `${r.date} · ${r.name} ${r.score}`;
    case "course":
      return `${r.title} [${r.status}]`;
    case "goal":
      return `${r.title}${r.archived ? " (archived)" : ""} · due ${r.deadline}`;
    case "subject":
      return `${r.track === "peds" ? "Peds" : "Step 1"} · ${r.name} [${r.status}]`;
    case "directive":
      return `week of ${r.weekStart}: ${r.headline}`;
    case "checkin":
      return `${r.date} · ${r.studyBlocks} blocks, nutrition ${r.nutrition ?? "—"}${r.notes ? `, "${r.notes}"` : ""}`;
  }
}

const nameOf = (kind: EntryKind, r: Rec): string =>
  String(
    kind === "workout" || kind === "spanish"
      ? `${r.type} ${r.notes ?? ""} ${r.partner ?? ""}`
      : kind === "lift"
        ? r.lift
        : kind === "nbme" || kind === "subject"
          ? r.name
          : kind === "course" || kind === "goal"
            ? r.title
            : kind === "directive"
              ? r.headline
              : "",
  );

const dateOf = (kind: EntryKind, r: Rec): string => String(kind === "directive" ? r.weekStart : (r.date ?? ""));

/** Records of a kind filtered by date/match, most recent first. */
function findEntries(state: AppState, kind: EntryKind, match?: string, date?: ISODate): Rec[] {
  let list = [...(state[ENTRY_KEY[kind]] as unknown as Rec[])];
  if (date) {
    const d = kind === "directive" ? weekStart(date) : date;
    list = list.filter((r) => dateOf(kind, r) === d);
  }
  if (match) {
    const q = norm(match);
    const hits = list.filter((r) => {
      const n = norm(nameOf(kind, r));
      return n.includes(q) || q.split(" ").every((t) => n.includes(t));
    });
    if (hits.length) list = hits;
    else {
      const best = bestMatch(match, list, (r) => nameOf(kind, r));
      list = best ? [best] : [];
    }
  }
  return list.sort((a, b) => (dateOf(kind, a) < dateOf(kind, b) ? 1 : dateOf(kind, a) > dateOf(kind, b) ? -1 : 0));
}

const WEEKDAY_NUM: Record<string, number> = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 };
const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const padTime = (t: string) => {
  const m = HHMM.exec(t.trim());
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
};

// ─────────────────────────────────────────────────────────────
// Executor
// ─────────────────────────────────────────────────────────────

export interface ToolResult {
  ok: boolean;
  message: string;
  state: AppState;
  data?: unknown;
}

export function applyTool(state: AppState, name: string, rawArgs: unknown, today: ISODate): ToolResult {
  const args = (rawArgs && typeof rawArgs === "object" ? rawArgs : {}) as Record<string, unknown>;
  const ctx: ActionContext = { today, source: "mentor" };
  let s = state;
  const run = (a: Action) => {
    s = reduce(s, a, ctx);
  };
  const ok = (message: string, data?: unknown): ToolResult => ({ ok: true, message, state: s, data });
  const fail = (message: string): ToolResult => ({ ok: false, message, state });

  switch (name) {
    case "update_subject_status": {
      const subject = str(args.subject);
      if (!subject) return fail("Missing subject.");
      let track = oneOf<StudyTrack>(args.track, ["step1", "peds"]);
      let q = subject;
      if (/\b(peds|pediatric|paediatric|pediatrics)\b/i.test(q)) {
        track = "peds";
        q = q.replace(/\b(peds|pediatric|paediatric|pediatrics)\b/gi, "").trim() || q;
      }
      const pool = state.studyItems.filter((i) => !track || i.track === track);
      const step1First = [...pool].sort((a, b) => (a.track === b.track ? 0 : a.track === "step1" ? -1 : 1));
      const item = bestMatch(q, step1First, (i) => i.name, (i) => (i.track === "step1" ? STEP1_ALIASES[i.name] ?? [] : []));
      if (!item) {
        const names = pool.map((i) => i.name).join(", ");
        return fail(`No subject matched "${subject}". Options: ${names}`);
      }
      const status = oneOf<StudyStatus>(args.status, STUDY_STATUSES);
      const pct = num(args.first_read_percent);
      if (pct != null && (!status || status === "not_started")) run({ type: "study/setPct", id: item.id, pct });
      if (status) run({ type: "study/setStatus", id: item.id, status });
      const after = s.studyItems.find((i) => i.id === item.id)!;
      return ok(
        `${after.track === "peds" ? "Peds" : "Step 1"} · ${after.name} is now ${STUDY_STATUS_LABEL[after.status]}${after.status === "not_started" ? ` (${after.firstReadPct}% first read)` : ""}.`,
      );
    }

    case "log_workout": {
      const weekTotal = num(args.week_total);
      const type = str(args.type) ?? "Training";
      const duration = num(args.duration_min) ?? 60;
      if (weekTotal != null) {
        const ws = weekStart(today);
        const thisWeek = state.workouts.filter((w) => w.date >= ws && w.date <= today);
        const toAdd = Math.max(0, Math.round(weekTotal) - thisWeek.length);
        const used = new Set(thisWeek.map((w) => w.date));
        const days: ISODate[] = [];
        for (let i = 0; i < isoWeekday(today) && days.length < toAdd; i++) {
          const d = addDays(ws, i);
          if (!used.has(d)) days.push(d);
        }
        while (days.length < toAdd) days.push(today);
        days.forEach((d) => run({ type: "workout/add", workout: { date: d, type, durationMin: duration } }));
        const total = s.workouts.filter((w) => w.date >= ws && w.date <= today).length;
        return ok(toAdd ? `Added ${toAdd} workout${toAdd > 1 ? "s" : ""}. This week: ${total}.` : `Already logged ${total} this week — nothing added.`);
      }
      const date = isDate(args.date) ? args.date : today;
      run({ type: "workout/add", workout: { date, type, durationMin: duration } });
      return ok(`Logged ${type} (${duration} min) on ${date}.`);
    }

    case "log_spanish_session": {
      const minutes = num(args.minutes);
      if (!minutes || minutes <= 0) return fail("Minutes must be a positive number.");
      const type = oneOf<SpanishType>(args.type, ["speaking", "listening", "conversation", "tutor", "sparring", "practice"]) ?? "speaking";
      run({
        type: "spanish/add",
        session: { date: isDate(args.date) ? args.date : today, minutes, type, partner: str(args.partner) ?? "", notes: str(args.notes) ?? "" },
      });
      return ok(`Logged ${Math.round(minutes)} min of Spanish ${type}.`);
    }

    case "update_course_status": {
      const courseName = str(args.course);
      if (!courseName) return fail("Missing course.");
      const status = oneOf<CourseStatus>(args.status, ["planned", "in_progress", "completed"]);
      const deadline = isDate(args.deadline) ? args.deadline : undefined;
      const match = bestMatch(courseName, state.courses, (c) => c.title);
      if (!match) {
        if (args.create_if_missing === true) {
          run({
            type: "course/add",
            course: {
              title: courseName,
              category: oneOf<CourseCategory>(args.category, ["mandatory", "cv"]) ?? "cv",
              status: status ?? "planned",
              provider: str(args.provider) ?? "",
              deadline: deadline ?? null,
              completedAt: status === "completed" ? today : null,
              notes: str(args.notes) ?? "",
            },
          });
          return ok(`Added "${courseName}" to the pipeline.`);
        }
        return fail(`No course matched "${courseName}". Courses: ${state.courses.map((c) => c.title).join("; ")}. Retry with create_if_missing to add it.`);
      }
      const category = oneOf<CourseCategory>(args.category, ["mandatory", "cv"]);
      run({
        type: "course/update",
        id: match.id,
        patch: {
          ...(status ? { status } : {}),
          ...(deadline ? { deadline } : {}),
          ...(category ? { category } : {}),
          ...(str(args.new_title) ? { title: str(args.new_title)! } : {}),
          ...(str(args.provider) ? { provider: str(args.provider)! } : {}),
          ...(typeof args.notes === "string" ? { notes: args.notes.trim() } : {}),
        },
      });
      const after = s.courses.find((c) => c.id === match.id)!;
      return ok(`${after.title}: ${after.status}${after.deadline ? `, due ${after.deadline}` : ""}.`);
    }

    case "set_weekly_directive": {
      const headline = str(args.headline);
      const priorities = Array.isArray(args.priorities) ? args.priorities.map(str).filter((x): x is string => !!x).slice(0, 4) : [];
      if (!headline || !priorities.length) return fail("Need a headline and at least one priority.");
      run({ type: "directive/set", directive: { weekStart: weekStart(today), headline, priorities, note: str(args.note) ?? "", source: "mentor" } });
      return ok("Directive pinned to the Home screen for this week.");
    }

    case "log_daily_checkin": {
      const date = isDate(args.date) ? args.date : today;
      const existing = state.checkins.find((c) => c.id === date);
      const add = num(args.add_study_blocks);
      const set = num(args.study_blocks);
      const nutrition = oneOf<Nutrition>(args.nutrition, ["on", "partial", "off"]);
      const blocks = set != null ? set : add != null ? (existing?.studyBlocks ?? 0) + add : undefined;
      run({
        type: "checkin/set",
        date,
        patch: {
          ...(blocks != null ? { studyBlocks: Math.round(blocks) } : {}),
          ...(nutrition ? { nutrition } : {}),
          ...(typeof args.protein_hit === "boolean" ? { proteinHit: args.protein_hit } : {}),
          ...(typeof args.notes === "string" ? { notes: args.notes.trim() } : {}),
        },
      });
      const c = s.checkins.find((x) => x.id === date)!;
      return ok(`Check-in ${date}: ${c.studyBlocks} blocks, nutrition ${c.nutrition ?? "not logged"}.`);
    }

    case "log_body_metrics": {
      const weight = num(args.weight);
      const bf = num(args.body_fat_percent);
      if (weight == null && bf == null) return fail("Provide weight and/or body_fat_percent.");
      run({ type: "body/add", metric: { date: isDate(args.date) ? args.date : today, weight: weight ?? null, bodyFat: bf ?? null } });
      return ok("Body metrics logged.");
    }

    case "log_lift_pr": {
      const lift = str(args.lift);
      const value = num(args.value);
      if (!lift || value == null) return fail("Need lift and value.");
      run({ type: "lift/add", lift: { date: today, lift, value, reps: Math.max(1, Math.round(num(args.reps) ?? 1)), unit: str(args.unit) ?? state.settings.units } });
      return ok(`PR logged: ${lift} ${value}.`);
    }

    case "log_questions": {
      const track = oneOf<StudyTrack>(args.track, ["step1", "peds"]);
      const questions = num(args.questions);
      if (!track || !questions) return fail("Need track and questions.");
      run({ type: "prep/addQuestions", track, questions, correctPct: num(args.correct_percent) });
      const p = s.settings.examPrep;
      return ok(track === "step1" ? `Step 1 Qbank: ${p.step1QbankDone}/${p.step1QbankTotal}.` : `Peds questions: ${p.pedsQDone}/${p.pedsQTotal}.`);
    }

    case "log_nbme": {
      const n = str(args.name);
      const score = num(args.score);
      if (!n || score == null) return fail("Need name and score.");
      run({ type: "nbme/add", nbme: { name: n, score, date: isDate(args.date) ? args.date : today } });
      return ok(`${n}: ${score} recorded (target ${state.settings.examPrep.nbmeTarget}).`);
    }

    case "update_goal": {
      const q = str(args.goal);
      if (!q) return fail("Missing goal.");
      const KIND_WORDS: Record<GoalKind, string[]> = {
        peds: ["pediatrics", "peds"],
        step1_read: ["first read", "step 1 read"],
        body: ["body", "fitness", "weight", "physique"],
        step1_exam: ["step 1 exam", "usmle", "boards"],
        spanish: ["spanish", "fluency"],
        cv: ["cv", "courses", "certifications"],
        custom: [],
      };
      const wantArchived = args.restore === true || args.delete === true;
      const pool = state.goals.filter((g) => wantArchived || !g.archived);
      const goal = bestMatch(q, pool, (g) => g.title, (g) => KIND_WORDS[g.kind]);
      const deadline = isDate(args.deadline) ? args.deadline : undefined;
      const startDate = isDate(args.start_date) ? args.start_date : undefined;
      const progress = num(args.progress_percent);
      const pace = oneOf(args.pace, ["front_loaded", "linear", "back_loaded"] as const);
      const paceExponent = pace === "front_loaded" ? 0.8 : pace === "back_loaded" ? 1.8 : pace === "linear" ? 1 : undefined;
      if (!goal) {
        if (args.create_if_missing !== true) {
          const names = state.goals.map((g) => `${g.title}${g.archived ? " (archived)" : ""}`).join("; ");
          return fail(names ? `No goal matched "${q}". Goals: ${names}` : `No goals exist yet. Retry with create_if_missing to create "${q}".`);
        }
        const kind = oneOf<GoalKind>(args.kind, ["custom", "step1_read", "peds", "step1_exam", "body", "spanish", "cv"]) ?? "custom";
        const title = str(args.title) ?? q;
        run({
          type: "goal/add",
          goal: {
            title,
            kind,
            horizon: str(args.horizon) ?? "",
            startDate: startDate ?? today,
            deadline: deadline ?? addDays(today, 90),
            paceExponent: paceExponent ?? 1,
            manualProgress: progress ?? 0,
            notes: str(args.notes) ?? "",
          },
        });
        const setup: Partial<Record<GoalKind, string>> = {
          body: " Next: set_targets with start and goal weight (and body fat).",
          step1_exam: " Next: set_targets with Qbank total and NBME target.",
          step1_read: state.studyItems.some((i) => i.track === "step1") ? "" : " Next: add the subjects with manage_subject (track step1).",
          peds: state.studyItems.some((i) => i.track === "peds") ? "" : " Next: add modules with manage_subject (track peds) and set peds question totals.",
          spanish: " Next: update_spanish_level with their current CEFR level.",
          cv: state.courses.length ? "" : " Next: add courses with update_course_status (create_if_missing).",
        };
        return ok(`Now tracking "${title}" (${kind}, due ${deadline ?? addDays(today, 90)}).${setup[kind] ?? ""}`);
      }
      if (args.delete === true) {
        run({ type: "record/remove", key: "goals", id: goal.id, label: `goal: ${goal.title}` });
        return ok(`Deleted goal "${goal.title}" and its history.`);
      }
      run({
        type: "goal/update",
        id: goal.id,
        patch: {
          ...(deadline ? { deadline } : {}),
          ...(startDate ? { startDate } : {}),
          ...(paceExponent != null ? { paceExponent } : {}),
          ...(str(args.title) ? { title: str(args.title)! } : {}),
          ...(typeof args.notes === "string" ? { notes: args.notes.trim() } : {}),
          ...(str(args.horizon) ? { horizon: str(args.horizon)! } : {}),
          ...(progress != null && goal.kind === "custom" ? { manualProgress: progress } : {}),
          ...(args.archive === true ? { archived: true } : {}),
          ...(args.restore === true ? { archived: false } : {}),
        },
      });
      const note = progress != null && goal.kind !== "custom" ? " (progress for this goal is computed from its tracker — update the tracker instead)" : "";
      return ok(`${args.restore === true ? "Restored" : args.archive === true ? "Archived" : "Updated"} ${goal.title}.${note}`);
    }

    case "set_week_mode": {
      const mode = oneOf<WeekMode>(args.mode, ["standard", "heavy"]);
      if (!mode) return fail("mode must be 'standard' or 'heavy'.");
      run({ type: "settings/weekMode", weekStart: weekStart(today), mode, rotation: str(args.rotation) });
      const f = s.settings.floors[mode];
      return ok(`${mode === "heavy" ? "Heavy Clinical Shift Week" : "Standard Week"} set. Floors: ${f.studyBlocks} blocks, ${f.workouts} workouts, ${f.spanishMinutes} Spanish min, ${f.nutritionDays} nutrition days.`);
    }

    case "update_spanish_level": {
      const level = oneOf<Cefr>(args.level, CEFR_LADDER);
      if (!level) return fail("level must be A1, A2, B1, B2 or C1.");
      run({ type: "settings/spanishLevel", level, progress: num(args.progress_in_level) ?? 0 });
      return ok(`CEFR set to ${level}.`);
    }

    case "find_entries": {
      if (args.kind === "activity") {
        const date = isDate(args.date) ? args.date : undefined;
        const q = str(args.match)?.toLowerCase();
        const rows = state.activity.filter((a) => (!date || a.date === date) && (!q || a.text.toLowerCase().includes(q))).slice(0, 15);
        return ok(rows.length ? `${rows.length} activity entries.` : "Nothing logged for that.", rows.map((a) => `${a.date}: ${a.text}`));
      }
      const kind = oneOf<EntryKind>(args.kind, ENTRY_KINDS);
      if (!kind) return fail("Unknown kind.");
      const rows = findEntries(state, kind, str(args.match), isDate(args.date) ? args.date : undefined).slice(0, 15);
      return ok(rows.length ? `${rows.length} found.` : `No ${kind} entries match.`, rows.map((r) => describe(kind, r, state)));
    }

    case "delete_entry": {
      const kind = oneOf<EntryKind>(args.kind, ENTRY_KINDS);
      if (!kind) return fail("Unknown kind.");
      const match = str(args.match);
      const date = isDate(args.date) ? args.date : undefined;
      if (kind === "checkin" && !date && !match) return fail("Which day's check-in? Pass date.");
      const rows = findEntries(state, kind, match, date);
      if (!rows.length) return fail(`Nothing matched to delete (${kind}${match ? ` "${match}"` : ""}${date ? ` on ${date}` : ""}).`);
      const targets = args.all_matching === true ? rows : rows.slice(0, 1);
      for (const r of targets) run({ type: "record/remove", key: ENTRY_KEY[kind], id: r.id, label: `${kind}: ${describe(kind, r, state)}` });
      const left = args.all_matching === true ? 0 : rows.length - 1;
      return ok(`Deleted ${targets.map((r) => describe(kind, r, state)).join("; ")}.${left > 0 ? ` ${left} other match${left > 1 ? "es" : ""} kept.` : ""}`);
    }

    case "edit_entry": {
      const kind = oneOf(args.kind, ["workout", "spanish", "body", "lift", "nbme"] as const);
      if (!kind) return fail("kind must be workout, spanish, body, lift or nbme.");
      const rows = findEntries(state, kind, str(args.match), isDate(args.date) ? args.date : undefined);
      const r = rows[0];
      if (!r) return fail(`No ${kind} entry matched. Use find_entries to look.`);
      const patch: Record<string, unknown> = {};
      if (isDate(args.new_date)) patch.date = args.new_date;
      if (typeof args.notes === "string") patch.notes = args.notes.trim();
      const minutes = num(args.minutes);
      if (kind === "workout") {
        if (str(args.type)) patch.type = str(args.type);
        if (minutes != null) patch.durationMin = Math.max(1, Math.round(minutes));
      } else if (kind === "spanish") {
        const t = oneOf<SpanishType>(args.type, ["speaking", "listening", "conversation", "tutor", "sparring", "practice"]);
        if (t) patch.type = t;
        if (minutes != null) patch.minutes = Math.max(1, Math.round(minutes));
      } else if (kind === "body") {
        if (num(args.weight) != null) patch.weight = num(args.weight);
        if (num(args.body_fat_percent) != null) patch.bodyFat = num(args.body_fat_percent);
      } else if (kind === "lift") {
        if (num(args.value) != null) patch.value = num(args.value);
        if (num(args.reps) != null) patch.reps = Math.max(1, Math.round(num(args.reps)!));
        if (str(args.name)) patch.lift = str(args.name);
      } else {
        if (num(args.score) != null) patch.score = num(args.score);
        if (str(args.name)) patch.name = str(args.name);
      }
      if (!Object.keys(patch).length) return fail("Nothing to change — pass the new values.");
      run({ type: "record/update", key: ENTRY_KEY[kind], id: r.id, patch, label: `${kind}: ${describe(kind, r, state)}` });
      const after = (s[ENTRY_KEY[kind]] as unknown as Rec[]).find((x) => x.id === r.id)!;
      return ok(`Fixed: ${describe(kind, after, s)} (was ${describe(kind, r, state)}).`);
    }

    case "manage_subject": {
      const action = oneOf(args.action, ["add", "rename", "remove"] as const);
      const subject = str(args.subject);
      if (!action || !subject) return fail("Need action and subject.");
      const track = oneOf<StudyTrack>(args.track, ["step1", "peds"]);
      if (action === "add") {
        if (!track) return fail("Which track: step1 or peds?");
        const names = subject.split(/\s*,\s*|\s+and\s+/).map((x) => x.trim()).filter(Boolean);
        const added: string[] = [];
        for (const n of names) {
          if (s.studyItems.some((i) => i.track === track && norm(i.name) === norm(n))) continue;
          run({ type: "study/add", track, name: n });
          added.push(n);
        }
        return ok(added.length ? `Added to ${track === "peds" ? "Peds" : "Step 1"}: ${added.join(", ")}.` : "Already there.");
      }
      const pool = state.studyItems.filter((i) => !track || i.track === track);
      const item = bestMatch(subject, pool, (i) => i.name, (i) => (i.track === "step1" ? STEP1_ALIASES[i.name] ?? [] : []));
      if (!item) return fail(`No subject matched "${subject}". Subjects: ${pool.map((i) => i.name).join(", ") || "none yet"}.`);
      if (action === "remove") {
        run({ type: "record/remove", key: "studyItems", id: item.id, label: `subject: ${item.name}` });
        return ok(`Removed ${item.name}.`);
      }
      const newName = str(args.new_name);
      if (!newName) return fail("Need new_name.");
      run({ type: "record/update", key: "studyItems", id: item.id, patch: { name: newName }, label: `subject: ${item.name}` });
      return ok(`Renamed ${item.name} → ${newName}.`);
    }

    case "update_profile": {
      const patch: Record<string, unknown> = {};
      if (str(args.display_name)) patch.displayName = str(args.display_name);
      if (typeof args.rotation === "string") patch.rotation = args.rotation.trim();
      const units = oneOf(args.units, ["lb", "kg"] as const);
      if (units) patch.units = units;
      if (typeof args.sparring_default === "boolean") patch.sparringDefault = args.sparring_default;
      if (!Object.keys(patch).length) return fail("Nothing to change.");
      run({ type: "settings/update", patch });
      return ok(`Profile updated (${Object.keys(patch).join(", ")}).`);
    }

    case "set_floors": {
      const mode = oneOf(args.mode, ["standard", "heavy", "both"] as const);
      if (!mode) return fail("mode must be standard, heavy or both.");
      const patch: Record<string, number> = {};
      const map: [string, keyof typeof patch | string][] = [
        ["study_blocks", "studyBlocks"],
        ["workouts", "workouts"],
        ["spanish_minutes", "spanishMinutes"],
        ["nutrition_days", "nutritionDays"],
      ];
      for (const [arg, key] of map) {
        const v = num(args[arg]);
        if (v != null) patch[key] = Math.max(0, Math.round(key === "nutritionDays" ? Math.min(7, v) : v));
      }
      if (!Object.keys(patch).length) return fail("Pass at least one floor value.");
      for (const m of mode === "both" ? (["standard", "heavy"] as WeekMode[]) : [mode]) run({ type: "settings/floors", mode: m, patch });
      const f = s.settings.floors;
      return ok(`Floors — standard: ${f.standard.studyBlocks} blocks, ${f.standard.workouts} workouts, ${f.standard.spanishMinutes} Spanish min, ${f.standard.nutritionDays} nutrition days; heavy: ${f.heavy.studyBlocks}/${f.heavy.workouts}/${f.heavy.spanishMinutes}/${f.heavy.nutritionDays}.`);
    }

    case "set_targets": {
      const body: Record<string, number> = {};
      const prep: Record<string, number> = {};
      const b: [string, string][] = [["start_weight", "startWeight"], ["goal_weight", "goalWeight"], ["start_body_fat", "startBodyFat"], ["goal_body_fat", "goalBodyFat"]];
      const p: [string, string][] = [
        ["step1_qbank_total", "step1QbankTotal"],
        ["step1_qbank_done", "step1QbankDone"],
        ["step1_correct_percent", "step1CorrectPct"],
        ["peds_q_total", "pedsQTotal"],
        ["peds_q_done", "pedsQDone"],
        ["peds_correct_percent", "pedsCorrectPct"],
        ["nbme_target", "nbmeTarget"],
      ];
      for (const [arg, key] of b) if (num(args[arg]) != null) body[key] = num(args[arg])!;
      for (const [arg, key] of p) if (num(args[arg]) != null) prep[key] = Math.max(0, num(args[arg])!);
      if (!Object.keys(body).length && !Object.keys(prep).length) return fail("Pass at least one target.");
      if (Object.keys(body).length) run({ type: "settings/update", patch: { bodyGoal: { ...s.settings.bodyGoal, ...body } } });
      if (Object.keys(prep).length) run({ type: "prep/update", patch: prep });
      return ok(`Targets saved: ${[...Object.keys(body), ...Object.keys(prep)].join(", ")}.`);
    }

    case "update_mentor": {
      const changes: string[] = [];
      const patch: Record<string, unknown> = {};
      const mode = oneOf(args.style_mode, ["append", "replace", "clear"] as const) ?? "append";
      const style = str(args.style);
      const cur = state.settings.mentorStyle ?? "";
      if (mode === "clear") {
        patch.mentorStyle = "";
        changes.push("style reset to default");
      } else if (style) {
        patch.mentorStyle = (mode === "replace" || !cur ? style : `${cur}\n- ${style}`).slice(0, 1500);
        changes.push(`style ${mode === "replace" ? "replaced" : "added"}`);
      }
      const voice = oneOf(args.voice, ["Orus", "Charon", "Fenrir", "Puck", "Kore", "Aoede", "Leda", "Zephyr"] as const);
      if (voice) {
        patch.mentorVoice = voice;
        changes.push(`voice → ${voice} (from the next call)`);
      }
      let about = state.settings.aboutMe ?? "";
      const remember = str(args.remember);
      if (remember) {
        about = (about ? `${about}\n- ${remember}` : `- ${remember}`).slice(-3000);
        changes.push("remembered");
      }
      const forget = str(args.forget);
      if (forget) {
        const lines = about.split("\n");
        const keep = lines.filter((l) => !norm(l).includes(norm(forget)));
        if (keep.length === lines.length) return fail(`Nothing remembered matches "${forget}". Remembered: ${about || "nothing yet"}`);
        about = keep.join("\n");
        changes.push("forgot");
      }
      if (remember || forget) patch.aboutMe = about;
      if (!changes.length) return fail("Nothing to change.");
      run({ type: "settings/update", patch });
      return ok(`Saved: ${changes.join(", ")}. Apply the new style from your very next sentence.`);
    }

    case "set_call_schedule": {
      const cs = { ...s.settings.callSchedule, slots: [...s.settings.callSchedule.slots] };
      const changes: string[] = [];
      if (typeof args.enabled === "boolean") {
        cs.enabled = args.enabled;
        changes.push(args.enabled ? "calls on" : "calls off");
      }
      const removeRaw = str(args.remove_time);
      if (removeRaw) {
        if (removeRaw.toLowerCase() === "all") cs.slots = [];
        else {
          const t = padTime(removeRaw);
          const before = cs.slots.length;
          cs.slots = cs.slots.filter((x) => x.time !== t);
          if (cs.slots.length === before) return fail(`No call at ${removeRaw}. Times: ${cs.slots.map((x) => x.time).join(", ") || "none"}.`);
        }
        changes.push(`removed ${removeRaw}`);
      }
      const addRaw = str(args.add_time);
      if (addRaw) {
        const t = padTime(addRaw);
        if (!t) return fail("add_time must be 24h HH:MM, e.g. 07:30 or 21:00.");
        const days = Array.isArray(args.weekdays) ? args.weekdays.map((d) => WEEKDAY_NUM[String(d).slice(0, 3).toLowerCase()]).filter(Boolean) : [];
        const slot: CallSlot = { id: uid("slot"), time: t, label: str(args.label) ?? "Check-in call", days: days.length === 7 ? [] : days };
        cs.slots = [...cs.slots.filter((x) => x.time !== t), slot].sort((a, b) => (a.time < b.time ? -1 : 1));
        if (args.enabled === undefined) cs.enabled = true;
        changes.push(`added ${t}`);
      }
      if (typeof args.nudge_calls === "boolean") {
        cs.nudgeCalls = args.nudge_calls;
        changes.push(`surprise calls ${args.nudge_calls ? "on" : "off"}`);
      }
      if (!changes.length) return fail("Nothing to change.");
      run({ type: "settings/update", patch: { callSchedule: cs } });
      return ok(`Calls ${cs.enabled ? "ON" : "OFF"}: ${cs.slots.map((x) => `${x.time} ${x.label}`).join(", ") || "no times"} (${state.settings.timezone}). Changes: ${changes.join(", ")}.`);
    }

    case "clear_directive":
      run({ type: "directive/clear", weekStart: weekStart(today) });
      return ok("This week's directive removed.");

    case "get_dashboard":
      return ok("Live dashboard attached.", buildMentorContext(state, today));

    default:
      return fail(`Unknown tool ${name}.`);
  }
}
