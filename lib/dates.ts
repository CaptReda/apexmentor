import type { ISODate } from "./types";

// All calendar math runs on YYYY-MM-DD strings interpreted as UTC midnight,
// so results never drift with the device's timezone or DST.

const DAY = 86_400_000;

export function toDate(iso: ISODate): Date {
  return new Date(`${iso}T00:00:00Z`);
}

export function fromDate(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}

/** Today's calendar date in the given IANA timezone (defaults to device tz). */
export function todayISO(timeZone?: string, now: Date = new Date()): ISODate {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || undefined,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
    return parts; // en-CA formats as YYYY-MM-DD
  } catch {
    return fromDate(now);
  }
}

export function addDays(iso: ISODate, n: number): ISODate {
  return fromDate(new Date(toDate(iso).getTime() + n * DAY));
}

export function daysBetween(a: ISODate, b: ISODate): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY);
}

/** ISO weekday: Monday = 1 … Sunday = 7 */
export function isoWeekday(iso: ISODate): number {
  const d = toDate(iso).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Monday of the week containing `iso`. */
export function weekStart(iso: ISODate): ISODate {
  return addDays(iso, -(isoWeekday(iso) - 1));
}

export function weekEnd(iso: ISODate): ISODate {
  return addDays(weekStart(iso), 6);
}

export function inRange(iso: ISODate, from: ISODate, to: ISODate): boolean {
  return iso >= from && iso <= to;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function fmtShort(iso: ISODate): string {
  const d = toDate(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function fmtLong(iso: ISODate): string {
  const d = toDate(iso);
  return `${WEEKDAYS[isoWeekday(iso) - 1]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

export function fmtMonthYear(iso: ISODate): string {
  const d = toDate(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function weekdayShort(iso: ISODate): string {
  return WEEKDAYS[isoWeekday(iso) - 1];
}

export function clamp(n: number, lo = 0, hi = 100): number {
  return Math.min(hi, Math.max(lo, n));
}

export function uid(prefix = "id"): string {
  const rnd =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rnd}`;
}
