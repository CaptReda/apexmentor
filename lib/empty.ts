import { COLLECTIONS, type AppState, type CallSchedule, type ISODate, type Settings } from "./types";

// Every account starts from scratch: no goals, no subjects, no history.
// Floors and targets are 0 ("not tracked") until you or the mentor set them.

export const DEFAULT_CALL_SCHEDULE: CallSchedule = {
  enabled: false,
  // Each account chooses its own call times (in Settings or by voice).
  slots: [],
  nudgeCalls: false,
};

export function defaultSettings(timezone: string, displayName = ""): Settings {
  return {
    id: "me",
    displayName,
    rotation: "",
    units: timezone.startsWith("America/") ? "lb" : "kg",
    timezone,
    weekModes: {},
    floors: {
      standard: { studyBlocks: 0, workouts: 0, spanishMinutes: 0, nutritionDays: 0 },
      heavy: { studyBlocks: 0, workouts: 0, spanishMinutes: 0, nutritionDays: 0 },
    },
    cefrLevel: "A1",
    cefrProgress: 0,
    bodyGoal: { startWeight: 0, goalWeight: 0, startBodyFat: 0, goalBodyFat: 0 },
    examPrep: { step1QbankDone: 0, step1QbankTotal: 0, step1CorrectPct: 0, pedsQDone: 0, pedsQTotal: 0, pedsCorrectPct: 0, nbmeTarget: 0 },
    sparringDefault: false,
    mentorVoice: "Orus",
    mentorStyle: "",
    aboutMe: "",
    callSchedule: DEFAULT_CALL_SCHEDULE,
    updatedAt: new Date().toISOString(),
  };
}

export function createEmptyState(_today: ISODate, timezone: string, displayName = ""): AppState {
  return {
    version: 1,
    settings: defaultSettings(timezone, displayName),
    goals: [],
    studyItems: [],
    checkins: [],
    workouts: [],
    bodyMetrics: [],
    lifts: [],
    spanishSessions: [],
    courses: [],
    nbme: [],
    directives: [],
    activity: [],
    snapshots: [],
    calls: [],
  };
}

/** Fills fields added after a state was first saved (older local copies, older rows). */
export function normalizeState(s: AppState): AppState {
  const base = defaultSettings(s.settings?.timezone || "UTC", s.settings?.displayName || "");
  const settings: Settings = { ...base, ...s.settings };
  settings.mentorStyle ??= "";
  settings.aboutMe ??= "";
  settings.callSchedule = { ...DEFAULT_CALL_SCHEDULE, ...(settings.callSchedule ?? {}) };
  settings.floors = { standard: { ...base.floors.standard, ...settings.floors?.standard }, heavy: { ...base.floors.heavy, ...settings.floors?.heavy } };
  settings.bodyGoal = { ...base.bodyGoal, ...settings.bodyGoal };
  settings.examPrep = { ...base.examPrep, ...settings.examPrep };
  const out = { ...s, version: 1 as const, settings };
  for (const key of COLLECTIONS) if (!Array.isArray(out[key])) (out as unknown as Record<string, unknown>)[key] = [];
  return out;
}
