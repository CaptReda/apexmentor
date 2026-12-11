// ─────────────────────────────────────────────────────────────
// APEX Mentor — domain model
// Every collection is an array of records with a string `id` so the
// sync layer can diff/upsert generically against Supabase tables.
// ─────────────────────────────────────────────────────────────

export type ISODate = string; // YYYY-MM-DD (user's local calendar date)
export type ISODateTime = string;

export type StudyTrack = "step1" | "peds";
export type StudyStatus = "not_started" | "first_read" | "reviewed" | "mastered";
export const STUDY_STATUSES: StudyStatus[] = ["not_started", "first_read", "reviewed", "mastered"];
export const STUDY_STATUS_LABEL: Record<StudyStatus, string> = {
  not_started: "Not Started",
  first_read: "First Read",
  reviewed: "Reviewed",
  mastered: "Mastered",
};

export type WeekMode = "standard" | "heavy";
export type PaceStatus = "on_track" | "watch" | "off_track" | "complete";

export type GoalKind =
  | "peds"
  | "step1_read"
  | "body"
  | "step1_exam"
  | "spanish"
  | "cv"
  | "custom";

export interface Goal {
  id: string;
  title: string;
  kind: GoalKind;
  horizon: string; // e.g. "H1 · Apr 2027"
  startDate: ISODate;
  deadline: ISODate;
  /** Pace curve exponent. 1 = linear, >1 = back-loaded (ramps late), <1 = front-loaded. */
  paceExponent: number;
  /** Only used for kind === "custom": 0–100, set by you or by the mentor. */
  manualProgress: number;
  notes: string;
  sortOrder: number;
  archived: boolean;
}

export interface StudyItem {
  id: string;
  track: StudyTrack;
  name: string;
  status: StudyStatus;
  /** Progress through the first pass while status is still not_started. */
  firstReadPct: number;
  sortOrder: number;
  updatedAt: ISODateTime;
}

export interface Floors {
  studyBlocks: number; // 90-minute deep-work blocks per week
  workouts: number;
  spanishMinutes: number;
  nutritionDays: number; // days with nutrition "on" plan
}

export interface BodyGoal {
  startWeight: number;
  goalWeight: number;
  startBodyFat: number;
  goalBodyFat: number;
}

export interface ExamPrep {
  step1QbankDone: number;
  step1QbankTotal: number;
  step1CorrectPct: number;
  pedsQDone: number;
  pedsQTotal: number;
  pedsCorrectPct: number;
  nbmeTarget: number; // target 3-digit NBME score
}

export type Cefr = "A1" | "A2" | "B1" | "B2" | "C1";
export const CEFR_LADDER: Cefr[] = ["A1", "A2", "B1", "B2", "C1"];

export interface Settings {
  id: "me";
  displayName: string;
  rotation: string;
  units: "lb" | "kg";
  timezone: string;
  weekModes: Record<ISODate, WeekMode>; // keyed by Monday of the week
  floors: Record<WeekMode, Floors>;
  cefrLevel: Cefr;
  cefrProgress: number; // 0–100 toward the next level
  bodyGoal: BodyGoal;
  examPrep: ExamPrep;
  sparringDefault: boolean;
  mentorVoice: string;
  /** How the mentor should talk — your own instructions, set in Settings or by voice. */
  mentorStyle: string;
  /** Facts the mentor should always know about you (school, schedule, preferences). */
  aboutMe: string;
  /** Scheduled mentor calls. */
  callSchedule: CallSchedule;
  updatedAt: ISODateTime;
}

export interface CallSlot {
  id: string;
  /** Local time "HH:MM" in settings.timezone. */
  time: string;
  label: string;
  /** ISO weekdays 1–7 (Mon–Sun). Empty = every day. */
  days: number[];
}

export interface CallSchedule {
  enabled: boolean;
  slots: CallSlot[];
  /** Ring when you fall behind (no check-in by evening, a pillar goes OFF TRACK). */
  nudgeCalls: boolean;
}

export type Nutrition = "on" | "partial" | "off";

export interface DailyCheckin {
  id: ISODate; // one per date
  date: ISODate;
  studyBlocks: number;
  nutrition: Nutrition | null;
  proteinHit: boolean;
  notes: string;
}

export interface Workout {
  id: string;
  date: ISODate;
  type: string;
  durationMin: number;
  source: "checkin" | "manual" | "mentor";
  notes: string;
}

export interface BodyMetric {
  id: string;
  date: ISODate;
  weight: number | null;
  bodyFat: number | null;
}

export interface LiftPR {
  id: string;
  date: ISODate;
  lift: string;
  value: number;
  reps: number;
  unit: string;
}

export type SpanishType = "speaking" | "listening" | "conversation" | "tutor" | "sparring" | "practice";

export interface SpanishSession {
  id: string;
  date: ISODate;
  minutes: number;
  type: SpanishType;
  partner: string;
  notes: string;
  source: "checkin" | "manual" | "mentor";
}

export type CourseCategory = "mandatory" | "cv";
export type CourseStatus = "planned" | "in_progress" | "completed";
export const COURSE_STATUS_LABEL: Record<CourseStatus, string> = {
  planned: "Planned",
  in_progress: "In Progress",
  completed: "Completed & On CV",
};

export interface Course {
  id: string;
  title: string;
  category: CourseCategory;
  status: CourseStatus;
  provider: string;
  deadline: ISODate | null;
  completedAt: ISODate | null;
  notes: string;
}

export interface NbmeAssessment {
  id: string;
  date: ISODate;
  name: string;
  score: number;
}

export interface Directive {
  id: string;
  weekStart: ISODate;
  headline: string;
  priorities: string[];
  note: string;
  source: "mentor" | "user";
  createdAt: ISODateTime;
}

export type ActivityPillar = GoalKind | "system";

export interface ActivityEvent {
  id: string;
  at: ISODateTime;
  date: ISODate;
  pillar: ActivityPillar;
  kind: "win" | "log" | "setback" | "system";
  text: string;
  source: "app" | "mentor";
}

export interface ProgressSnapshot {
  id: string; // `${date}:${goalId}`
  date: ISODate;
  goalId: string;
  pct: number;
}

export interface TranscriptLine {
  role: "you" | "mentor" | "system";
  text: string;
  at: ISODateTime;
}

export interface MentorCall {
  id: string;
  startedAt: ISODateTime;
  endedAt: ISODateTime | null;
  sparring: boolean;
  transcript: TranscriptLine[];
  actions: string[];
}

export interface AppState {
  version: 1;
  settings: Settings;
  goals: Goal[];
  studyItems: StudyItem[];
  checkins: DailyCheckin[];
  workouts: Workout[];
  bodyMetrics: BodyMetric[];
  lifts: LiftPR[];
  spanishSessions: SpanishSession[];
  courses: Course[];
  nbme: NbmeAssessment[];
  directives: Directive[];
  activity: ActivityEvent[];
  snapshots: ProgressSnapshot[];
  calls: MentorCall[];
}

/** Collections that map 1:1 to Supabase tables. */
export const COLLECTIONS = [
  "goals",
  "studyItems",
  "checkins",
  "workouts",
  "bodyMetrics",
  "lifts",
  "spanishSessions",
  "courses",
  "nbme",
  "directives",
  "activity",
  "snapshots",
  "calls",
] as const;
export type CollectionKey = (typeof COLLECTIONS)[number];

/** Append-only logs: never deleted by sync even if trimmed client-side. */
export const APPEND_ONLY: CollectionKey[] = ["activity", "snapshots", "calls"];

export const TABLE_NAME: Record<CollectionKey | "settings", string> = {
  settings: "settings",
  goals: "goals",
  studyItems: "study_items",
  checkins: "daily_checkins",
  workouts: "workouts",
  bodyMetrics: "body_metrics",
  lifts: "lift_prs",
  spanishSessions: "spanish_sessions",
  courses: "courses",
  nbme: "nbme_assessments",
  directives: "directives",
  activity: "activity_log",
  snapshots: "progress_snapshots",
  calls: "mentor_calls",
};
