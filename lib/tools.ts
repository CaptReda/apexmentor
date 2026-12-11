import { reduce, type Action, type ActionContext } from "./actions";
import { addDays, isoWeekday, weekStart } from "./dates";
import { buildMentorContext } from "./mentor-context";
import {
  CEFR_LADDER,
  STUDY_STATUSES,
  STUDY_STATUS_LABEL,
  type AppState,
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
      "Move a mandatory course or CV certification through Planned → In Progress → Completed. Set create_if_missing to add a new course the user mentions.",
    parameters: {
      type: "OBJECT",
      properties: {
        course: S("Course name as the user said it."),
        status: S("New status.", { enum: ["planned", "in_progress", "completed"] }),
        category: S("'mandatory' (graduation requirement) or 'cv' (CV booster). Used when creating.", { enum: ["mandatory", "cv"] }),
        deadline: S("Target deadline YYYY-MM-DD."),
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
      "Create or update a goal: change a deadline or title, report progress on a custom goal, or archive one. Use create_if_missing when the user announces a new goal.",
    parameters: {
      type: "OBJECT",
      properties: {
        goal: S("Goal name as the user said it."),
        progress_percent: N("0-100 progress (custom goals only)."),
        deadline: S("New deadline YYYY-MM-DD."),
        title: S("New title."),
        notes: S("Notes or next action."),
        horizon: S("Horizon label, e.g. 'H2 · Sep 2027'."),
        archive: B("Archive (stop tracking) this goal."),
        create_if_missing: B("Create as a new custom goal if no match exists."),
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
              provider: "",
              deadline: deadline ?? null,
              completedAt: status === "completed" ? today : null,
              notes: "",
            },
          });
          return ok(`Added "${courseName}" to the pipeline.`);
        }
        return fail(`No course matched "${courseName}". Courses: ${state.courses.map((c) => c.title).join("; ")}. Retry with create_if_missing to add it.`);
      }
      run({ type: "course/update", id: match.id, patch: { ...(status ? { status } : {}), ...(deadline ? { deadline } : {}) } });
      return ok(`${match.title} → ${status ?? match.status}${deadline ? `, due ${deadline}` : ""}.`);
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
      const goal = bestMatch(q, state.goals.filter((g) => !g.archived), (g) => g.title, (g) => KIND_WORDS[g.kind]);
      const deadline = isDate(args.deadline) ? args.deadline : undefined;
      const progress = num(args.progress_percent);
      if (!goal) {
        if (args.create_if_missing !== true) return fail(`No goal matched "${q}". Goals: ${state.goals.filter((g) => !g.archived).map((g) => g.title).join("; ")}`);
        run({
          type: "goal/add",
          goal: {
            title: str(args.title) ?? q,
            kind: "custom",
            horizon: str(args.horizon) ?? "Custom",
            startDate: today,
            deadline: deadline ?? addDays(today, 90),
            paceExponent: 1,
            manualProgress: progress ?? 0,
            notes: str(args.notes) ?? "",
          },
        });
        return ok(`Now tracking new goal "${str(args.title) ?? q}".`);
      }
      run({
        type: "goal/update",
        id: goal.id,
        patch: {
          ...(deadline ? { deadline } : {}),
          ...(str(args.title) ? { title: str(args.title)! } : {}),
          ...(str(args.notes) ? { notes: str(args.notes)! } : {}),
          ...(str(args.horizon) ? { horizon: str(args.horizon)! } : {}),
          ...(progress != null && goal.kind === "custom" ? { manualProgress: progress } : {}),
          ...(args.archive === true ? { archived: true } : {}),
        },
      });
      const note = progress != null && goal.kind !== "custom" ? " (progress for this pillar is computed from its tracker — update the tracker instead)" : "";
      return ok(`Updated ${goal.title}.${note}`);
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

    case "get_dashboard":
      return ok("Live dashboard attached.", buildMentorContext(state, today));

    default:
      return fail(`Unknown tool ${name}.`);
  }
}
