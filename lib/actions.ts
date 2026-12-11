import { clamp, uid, weekStart } from "./dates";
import { goalProgress } from "./pace";
import {
  CEFR_LADDER,
  STUDY_STATUS_LABEL,
  type ActivityEvent,
  type AppState,
  type CollectionKey,
  type BodyMetric,
  type Course,
  type DailyCheckin,
  type Directive,
  type ExamPrep,
  type Floors,
  type Goal,
  type ISODate,
  type LiftPR,
  type MentorCall,
  type NbmeAssessment,
  type Settings,
  type SpanishSession,
  type StudyStatus,
  type StudyTrack,
  type WeekMode,
  type Workout,
} from "./types";

export type Source = "app" | "mentor";

export type Action =
  | { type: "checkin/set"; date: ISODate; patch: Partial<Omit<DailyCheckin, "id" | "date">> }
  | { type: "workout/toggleToday"; date: ISODate }
  | { type: "workout/add"; workout: Partial<Workout> & { date: ISODate } }
  | { type: "workout/remove"; id: string }
  | { type: "spanish/add"; session: Partial<SpanishSession> & { date: ISODate; minutes: number } }
  | { type: "spanish/remove"; id: string }
  | { type: "study/setStatus"; id: string; status: StudyStatus }
  | { type: "study/setPct"; id: string; pct: number }
  | { type: "study/add"; track: StudyTrack; name: string }
  | { type: "study/remove"; id: string }
  | { type: "body/add"; metric: Omit<BodyMetric, "id"> }
  | { type: "body/remove"; id: string }
  | { type: "lift/add"; lift: Omit<LiftPR, "id"> }
  | { type: "lift/remove"; id: string }
  | { type: "course/add"; course: Omit<Course, "id"> }
  | { type: "course/update"; id: string; patch: Partial<Omit<Course, "id">> }
  | { type: "course/remove"; id: string }
  | { type: "nbme/add"; nbme: Omit<NbmeAssessment, "id"> }
  | { type: "nbme/remove"; id: string }
  | { type: "goal/add"; goal: Omit<Goal, "id" | "sortOrder" | "archived"> }
  | { type: "goal/update"; id: string; patch: Partial<Omit<Goal, "id">> }
  | { type: "settings/update"; patch: Partial<Omit<Settings, "id">> }
  | { type: "settings/floors"; mode: WeekMode; patch: Partial<Floors> }
  | { type: "settings/weekMode"; weekStart: ISODate; mode: WeekMode; rotation?: string }
  | { type: "settings/spanishLevel"; level: Settings["cefrLevel"]; progress: number }
  | { type: "prep/update"; patch: Partial<ExamPrep> }
  | { type: "prep/addQuestions"; track: StudyTrack; questions: number; correctPct?: number }
  | { type: "directive/set"; directive: Omit<Directive, "id" | "createdAt"> }
  | { type: "directive/clear"; weekStart: ISODate }
  | { type: "call/save"; call: MentorCall }
  | { type: "snapshot/take"; date: ISODate }
  | { type: "activity/log"; event: Omit<ActivityEvent, "id" | "at"> }
  | { type: "record/update"; key: EditableKey; id: string; patch: Record<string, unknown>; label?: string }
  | { type: "record/remove"; key: EditableKey; id: string; label?: string }
  | { type: "state/replace"; state: AppState };

/** Collections the user (or the mentor) may edit/delete record by record. */
export type EditableKey = Exclude<CollectionKey, "activity" | "snapshots" | "calls">;

export interface ActionContext {
  today: ISODate;
  source: Source;
}

const MAX_ACTIVITY = 600;
const MAX_CALLS = 40;

function log(
  state: AppState,
  ctx: ActionContext,
  pillar: ActivityEvent["pillar"],
  kind: ActivityEvent["kind"],
  text: string,
): AppState {
  const ev: ActivityEvent = {
    id: uid("act"),
    at: new Date().toISOString(),
    date: ctx.today,
    pillar,
    kind,
    text,
    source: ctx.source,
  };
  return { ...state, activity: [ev, ...state.activity].slice(0, MAX_ACTIVITY) };
}

function touchSettings(s: Settings, patch: Partial<Settings>): Settings {
  return { ...s, ...patch, updatedAt: new Date().toISOString() };
}

const STATUS_RANK: Record<StudyStatus, number> = { not_started: 0, first_read: 1, reviewed: 2, mastered: 3 };

export function reduce(state: AppState, action: Action, ctx: ActionContext): AppState {
  switch (action.type) {
    case "state/replace":
      return action.state;

    case "checkin/set": {
      const existing = state.checkins.find((c) => c.id === action.date);
      const base: DailyCheckin = existing ?? {
        id: action.date,
        date: action.date,
        studyBlocks: 0,
        nutrition: null,
        proteinHit: false,
        notes: "",
      };
      const next: DailyCheckin = { ...base, ...action.patch, studyBlocks: Math.max(0, action.patch.studyBlocks ?? base.studyBlocks) };
      const checkins = existing ? state.checkins.map((c) => (c.id === action.date ? next : c)) : [...state.checkins, next];
      return { ...state, checkins };
    }

    case "workout/toggleToday": {
      const mine = state.workouts.find((w) => w.date === action.date && w.source === "checkin");
      if (mine) return { ...state, workouts: state.workouts.filter((w) => w.id !== mine.id) };
      const w: Workout = { id: uid("wo"), date: action.date, type: "Training", durationMin: 60, source: "checkin", notes: "" };
      return log({ ...state, workouts: [...state.workouts, w] }, ctx, "body", "log", "Workout logged");
    }

    case "workout/add": {
      const w: Workout = {
        id: uid("wo"),
        type: "Training",
        durationMin: 60,
        notes: "",
        source: ctx.source === "mentor" ? "mentor" : "manual",
        ...action.workout,
      };
      return log({ ...state, workouts: [...state.workouts, w] }, ctx, "body", "log", `Workout: ${w.type}${w.durationMin ? ` · ${w.durationMin} min` : ""}`);
    }

    case "workout/remove":
      return { ...state, workouts: state.workouts.filter((w) => w.id !== action.id) };

    case "spanish/add": {
      const s: SpanishSession = {
        id: uid("es"),
        type: "practice",
        partner: "",
        notes: "",
        source: ctx.source === "mentor" ? "mentor" : "manual",
        ...action.session,
        minutes: Math.max(1, Math.round(action.session.minutes)),
      };
      return log({ ...state, spanishSessions: [...state.spanishSessions, s] }, ctx, "spanish", "log", `Spanish ${s.type}: ${s.minutes} min`);
    }

    case "spanish/remove":
      return { ...state, spanishSessions: state.spanishSessions.filter((s) => s.id !== action.id) };

    case "study/setStatus": {
      const item = state.studyItems.find((i) => i.id === action.id);
      if (!item || item.status === action.status) return state;
      const studyItems = state.studyItems.map((i) =>
        i.id === action.id
          ? { ...i, status: action.status, firstReadPct: action.status === "not_started" ? i.firstReadPct : 100, updatedAt: new Date().toISOString() }
          : i,
      );
      const up = STATUS_RANK[action.status] > STATUS_RANK[item.status];
      const pillar = item.track === "peds" ? "peds" : "step1_read";
      return log(
        { ...state, studyItems },
        ctx,
        pillar,
        up ? "win" : "log",
        `${item.track === "peds" ? "Peds · " : ""}${item.name} → ${STUDY_STATUS_LABEL[action.status]}`,
      );
    }

    case "study/setPct": {
      const studyItems = state.studyItems.map((i) =>
        i.id === action.id ? { ...i, firstReadPct: clamp(Math.round(action.pct)), updatedAt: new Date().toISOString() } : i,
      );
      const item = studyItems.find((i) => i.id === action.id);
      if (item && item.status === "not_started" && item.firstReadPct >= 100) {
        return reduce({ ...state, studyItems }, { type: "study/setStatus", id: item.id, status: "first_read" }, ctx);
      }
      return { ...state, studyItems };
    }

    case "study/add": {
      const max = Math.max(-1, ...state.studyItems.filter((i) => i.track === action.track).map((i) => i.sortOrder));
      const item = {
        id: uid(action.track),
        track: action.track,
        name: action.name.trim(),
        status: "not_started" as StudyStatus,
        firstReadPct: 0,
        sortOrder: max + 1,
        updatedAt: new Date().toISOString(),
      };
      return { ...state, studyItems: [...state.studyItems, item] };
    }

    case "study/remove":
      return { ...state, studyItems: state.studyItems.filter((i) => i.id !== action.id) };

    case "body/add": {
      const m: BodyMetric = { id: uid("bm"), ...action.metric };
      const parts = [m.weight != null ? `${m.weight} ${state.settings.units}` : null, m.bodyFat != null ? `${m.bodyFat}% BF` : null].filter(Boolean);
      return log({ ...state, bodyMetrics: [...state.bodyMetrics, m] }, ctx, "body", "log", `Weigh-in: ${parts.join(" · ")}`);
    }

    case "body/remove":
      return { ...state, bodyMetrics: state.bodyMetrics.filter((m) => m.id !== action.id) };

    case "lift/add": {
      const l: LiftPR = { id: uid("pr"), ...action.lift };
      return log({ ...state, lifts: [...state.lifts, l] }, ctx, "body", "win", `New ${l.lift} PR: ${l.value}${l.unit ? ` ${l.unit}` : ""} × ${l.reps}`);
    }

    case "lift/remove":
      return { ...state, lifts: state.lifts.filter((l) => l.id !== action.id) };

    case "course/add": {
      const c: Course = { id: uid("course"), ...action.course };
      return log({ ...state, courses: [...state.courses, c] }, ctx, "cv", "log", `Added course: ${c.title}`);
    }

    case "course/update": {
      const prev = state.courses.find((c) => c.id === action.id);
      if (!prev) return state;
      const patch = { ...action.patch };
      if (patch.status === "completed" && prev.status !== "completed") patch.completedAt = patch.completedAt ?? ctx.today;
      if (patch.status && patch.status !== "completed") patch.completedAt = null;
      const courses = state.courses.map((c) => (c.id === action.id ? { ...c, ...patch } : c));
      let next: AppState = { ...state, courses };
      if (patch.status && patch.status !== prev.status) {
        next = log(
          next,
          ctx,
          "cv",
          patch.status === "completed" ? "win" : "log",
          patch.status === "completed" ? `Completed: ${prev.title}` : `${prev.title} → ${patch.status === "in_progress" ? "In Progress" : "Planned"}`,
        );
      }
      return next;
    }

    case "course/remove":
      return { ...state, courses: state.courses.filter((c) => c.id !== action.id) };

    case "nbme/add": {
      const n: NbmeAssessment = { id: uid("nbme"), ...action.nbme };
      return log({ ...state, nbme: [...state.nbme, n] }, ctx, "step1_exam", "log", `${n.name}: ${n.score}`);
    }

    case "nbme/remove":
      return { ...state, nbme: state.nbme.filter((n) => n.id !== action.id) };

    case "goal/add": {
      const g: Goal = {
        id: uid("goal"),
        sortOrder: Math.max(-1, ...state.goals.map((x) => x.sortOrder)) + 1,
        archived: false,
        ...action.goal,
      };
      return log({ ...state, goals: [...state.goals, g] }, ctx, "system", "system", `New goal tracked: ${g.title}`);
    }

    case "goal/update": {
      const prev = state.goals.find((g) => g.id === action.id);
      if (!prev) return state;
      const patch = { ...action.patch };
      if (patch.manualProgress != null) patch.manualProgress = clamp(patch.manualProgress);
      const goals = state.goals.map((g) => (g.id === action.id ? { ...g, ...patch } : g));
      let next: AppState = { ...state, goals };
      if (patch.manualProgress != null && patch.manualProgress !== prev.manualProgress)
        next = log(next, ctx, prev.kind, "log", `${prev.title}: ${Math.round(patch.manualProgress)}%`);
      if (patch.deadline && patch.deadline !== prev.deadline) next = log(next, ctx, prev.kind, "system", `${prev.title} deadline → ${patch.deadline}`);
      if (patch.archived) next = log(next, ctx, "system", "system", `Archived goal: ${prev.title}`);
      return next;
    }

    case "settings/update":
      return { ...state, settings: touchSettings(state.settings, action.patch) };

    case "settings/floors":
      return {
        ...state,
        settings: touchSettings(state.settings, {
          floors: { ...state.settings.floors, [action.mode]: { ...state.settings.floors[action.mode], ...action.patch } },
        }),
      };

    case "settings/weekMode": {
      const settings = touchSettings(state.settings, {
        weekModes: { ...state.settings.weekModes, [action.weekStart]: action.mode },
        ...(action.rotation ? { rotation: action.rotation } : {}),
      });
      return log(
        { ...state, settings },
        ctx,
        "system",
        "system",
        action.mode === "heavy"
          ? `Heavy Clinical Shift Week${action.rotation ? ` (${action.rotation})` : ""} — floors reduced`
          : "Standard Week — full floors restored",
      );
    }

    case "settings/spanishLevel": {
      const prevIdx = CEFR_LADDER.indexOf(state.settings.cefrLevel);
      const idx = CEFR_LADDER.indexOf(action.level);
      const settings = touchSettings(state.settings, { cefrLevel: action.level, cefrProgress: clamp(action.progress) });
      if (idx > prevIdx) return log({ ...state, settings }, ctx, "spanish", "win", `CEFR level up → ${action.level}`);
      return { ...state, settings };
    }

    case "prep/update":
      return { ...state, settings: touchSettings(state.settings, { examPrep: { ...state.settings.examPrep, ...action.patch } }) };

    case "prep/addQuestions": {
      const p = state.settings.examPrep;
      const n = Math.max(0, Math.round(action.questions));
      const patch: Partial<ExamPrep> =
        action.track === "step1"
          ? {
              step1QbankDone: Math.min(p.step1QbankTotal, p.step1QbankDone + n),
              step1CorrectPct:
                action.correctPct != null
                  ? Math.round((p.step1CorrectPct * p.step1QbankDone + action.correctPct * n) / Math.max(1, p.step1QbankDone + n))
                  : p.step1CorrectPct,
            }
          : {
              pedsQDone: Math.min(p.pedsQTotal, p.pedsQDone + n),
              pedsCorrectPct:
                action.correctPct != null
                  ? Math.round((p.pedsCorrectPct * p.pedsQDone + action.correctPct * n) / Math.max(1, p.pedsQDone + n))
                  : p.pedsCorrectPct,
            };
      const next = { ...state, settings: touchSettings(state.settings, { examPrep: { ...p, ...patch } }) };
      return log(
        next,
        ctx,
        action.track === "step1" ? "step1_exam" : "peds",
        "log",
        `${n} ${action.track === "step1" ? "Step 1 Qbank" : "peds"} questions${action.correctPct != null ? ` @ ${action.correctPct}%` : ""}`,
      );
    }

    case "directive/set": {
      const d: Directive = { id: uid("dir"), createdAt: new Date().toISOString(), ...action.directive };
      const directives = [d, ...state.directives.filter((x) => x.weekStart !== d.weekStart)].slice(0, 52);
      return log({ ...state, directives }, ctx, "system", "system", `Weekly directive set: ${d.headline}`);
    }

    case "directive/clear":
      return { ...state, directives: state.directives.filter((d) => d.weekStart !== action.weekStart) };

    case "call/save": {
      const calls = [action.call, ...state.calls.filter((c) => c.id !== action.call.id)].slice(0, MAX_CALLS);
      return { ...state, calls };
    }

    case "snapshot/take": {
      const fresh = state.goals
        .filter((g) => !g.archived)
        .map((g) => ({ id: `${action.date}:${g.id}`, date: action.date, goalId: g.id, pct: Math.round(goalProgress(state, g) * 10) / 10 }));
      const ids = new Set(fresh.map((s) => s.id));
      const unchanged = fresh.every((f) => state.snapshots.some((s) => s.id === f.id && s.pct === f.pct));
      if (unchanged) return state;
      return { ...state, snapshots: [...state.snapshots.filter((s) => !ids.has(s.id)), ...fresh] };
    }

    case "activity/log":
      return log(state, ctx, action.event.pillar, action.event.kind, action.event.text);

    case "record/update": {
      const list = state[action.key] as unknown as { id: string }[];
      if (!list.some((r) => r.id === action.id)) return state;
      const { id: _ignored, ...patch } = action.patch;
      void _ignored;
      const next = list.map((r) => (r.id === action.id ? { ...r, ...patch } : r));
      const updated = { ...state, [action.key]: next } as AppState;
      return action.label ? log(updated, ctx, "system", "log", `Edited ${action.label}`) : updated;
    }

    case "record/remove": {
      const list = state[action.key] as unknown as { id: string }[];
      if (!list.some((r) => r.id === action.id)) return state;
      const removed = { ...state, [action.key]: list.filter((r) => r.id !== action.id) } as AppState;
      // Deleting a goal also drops its trend history.
      if (action.key === "goals") removed.snapshots = state.snapshots.filter((x) => x.goalId !== action.id);
      return action.label ? log(removed, ctx, "system", "system", `Deleted ${action.label}`) : removed;
    }
  }
}

export function currentDirective(state: AppState, today: ISODate): Directive | null {
  const ws = weekStart(today);
  return state.directives.find((d) => d.weekStart === ws) ?? null;
}
