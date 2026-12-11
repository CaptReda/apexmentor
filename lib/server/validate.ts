import "server-only";
import { COLLECTIONS, type AppState, type ISODate } from "../types";

const MAX_STATE_BYTES = 2_000_000;

/** Structural sanity check for client-supplied state (it's your own data, but never trust shape). */
export function parseClientState(raw: unknown): AppState | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as AppState;
  if (s.version !== 1 || !s.settings || typeof s.settings !== "object") return null;
  for (const k of COLLECTIONS) if (!Array.isArray(s[k])) return null;
  if (JSON.stringify(s).length > MAX_STATE_BYTES) return null;
  return s;
}

export function parseToday(raw: unknown): ISODate | null {
  return typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
}
