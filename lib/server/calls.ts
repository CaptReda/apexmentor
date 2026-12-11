import "server-only";
import { buildBriefing } from "../directive";
import { todayISO, uid } from "../dates";
import { floorChecks } from "../pace";
import type { AppState, CallSlot } from "../types";
import { apnsConfigured, sendVoip } from "./apns";
import { db, listUserIds, loadState } from "./db";
import { pushConfigured, sendToUser } from "./push";

// Scheduled mentor calls.
// A scheduled function hits /api/cron/calls every 5 minutes. For each account
// with calls enabled it "dials" any slot that came due in the last 10 minutes
// (deduped per day+slot in call_dispatches), plus an optional evening nudge
// call when you're behind. Dialing = a VoIP push to the native iPhone app
// (real CallKit ring) and an "incoming call" web push to every other device.
// Calls not answered within 10 minutes become a logged missed call.

const WINDOW_MIN = 10;
const MISSED_AFTER_MIN = 10;
const NUDGE_TIME = "19:30";
const ISO_DAY: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

function localClock(timeZone: string, now: Date) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(now);
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: todayISO(timeZone, now), minutes: Number(get("hour")) * 60 + Number(get("minute")), weekday: ISO_DAY[get("weekday")] ?? 1 };
}

const toMinutes = (hhmm: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
};

const dueNow = (slotMin: number, nowMin: number) => slotMin >= 0 && nowMin - slotMin >= 0 && nowMin - slotMin < WINDOW_MIN;

/** One-line reason the mentor is calling, from live pace data. */
export function callReason(state: AppState, today: string, label: string): string {
  if (!state.goals.some((g) => !g.archived)) return `${label}: let's set up your goals.`;
  const b = buildBriefing(state, today);
  const top = b.priorities[0]?.text;
  return [b.headline, top ? `First: ${top}.` : ""].filter(Boolean).join(" ").slice(0, 400);
}

interface Dispatch {
  id: string;
  label: string;
  reason: string;
}

async function claim(userId: string, key: string, label: string, reason: string): Promise<Dispatch | null> {
  const id = uid("call");
  const { data, error } = await db()
    .from("call_dispatches")
    .upsert({ id, user_id: userId, key, label, reason }, { onConflict: "user_id,key", ignoreDuplicates: true })
    .select("id");
  if (error) throw new Error(`call_dispatches: ${error.message}`);
  return data && data.length ? { id, label, reason } : null; // empty = already dialed
}

async function dial(userId: string, d: Dispatch): Promise<{ voip: number; push: number }> {
  let voip = 0;
  let push = 0;
  if (apnsConfigured()) {
    const { data } = await db().from("call_devices").select("token, sandbox").eq("user_id", userId);
    const devices = (data ?? []) as { token: string; sandbox: boolean }[];
    const results = await sendVoip(devices, { callId: d.id, label: d.label, reason: d.reason, caller: "APEX Mentor" });
    voip = results.filter((r) => r.status === 200).length;
    const dead = results.filter((r) => r.status === 410 || r.reason === "BadDeviceToken" || r.reason === "Unregistered").map((r) => r.token);
    if (dead.length) await db().from("call_devices").delete().eq("user_id", userId).in("token", dead);
  }
  if (pushConfigured()) {
    const r = await sendToUser(userId, {
      title: "📞 APEX Mentor is calling",
      body: `${d.label} — tap to answer.\n${d.reason}`,
      url: `/mentor?incoming=${encodeURIComponent(d.id)}`,
      tag: `apex-call-${d.id}`,
      requireInteraction: true,
    });
    push = r.sent;
  }
  return { voip, push };
}

async function logActivity(userId: string, date: string, text: string) {
  await db()
    .from("activity_log")
    .insert({ user_id: userId, id: uid("act"), at: new Date().toISOString(), date, pillar: "system", kind: "setback", text, source: "app" });
}

export interface TickReport {
  users: number;
  dialed: { label: string; voip: number; push: number }[];
  missed: number;
}

export async function runCallsTick(now = new Date()): Promise<TickReport> {
  const report: TickReport = { users: 0, dialed: [], missed: 0 };
  for (const userId of await listUserIds()) {
    const state = await loadState(userId);
    if (!state?.settings.callSchedule.enabled) continue;
    report.users++;
    const { timezone, callSchedule } = state.settings;
    const clock = localClock(timezone, now);

    const due: { key: string; label: string }[] = callSchedule.slots
      .filter((s: CallSlot) => (!s.days.length || s.days.includes(clock.weekday)) && dueNow(toMinutes(s.time), clock.minutes))
      .map((s) => ({ key: `${clock.date}:${s.id}`, label: s.label || "Scheduled call" }));

    if (callSchedule.nudgeCalls && dueNow(toMinutes(NUDGE_TIME), clock.minutes) && state.goals.some((g) => !g.archived)) {
      const noCheckin = !state.checkins.some((c) => c.date === clock.date);
      const behind = floorChecks(state, clock.date).some((f) => f.behind && !f.met);
      if (noCheckin || behind) due.push({ key: `${clock.date}:nudge`, label: noCheckin ? "No check-in today" : "You're falling behind" });
    }

    for (const slot of due) {
      const d = await claim(userId, slot.key, slot.label, callReason(state, clock.date, slot.label));
      if (!d) continue;
      const r = await dial(userId, d);
      report.dialed.push({ label: d.label, ...r });
    }
  }

  // Missed calls: unanswered after 10 minutes (look back 3 hours at most).
  const cutoff = new Date(now.getTime() - MISSED_AFTER_MIN * 60_000).toISOString();
  const since = new Date(now.getTime() - 3 * 3600_000).toISOString();
  const { data: missed } = await db()
    .from("call_dispatches")
    .select("id, user_id, label")
    .is("answered_at", null)
    .eq("missed_notified", false)
    .not("key", "like", "test:%")
    .lt("created_at", cutoff)
    .gt("created_at", since);
  for (const m of (missed ?? []) as { id: string; user_id: string; label: string }[]) {
    await db().from("call_dispatches").update({ missed_notified: true }).eq("id", m.id);
    const state = await loadState(m.user_id);
    await logActivity(m.user_id, todayISO(state?.settings.timezone, now), `Missed call from APEX: ${m.label}`);
    if (pushConfigured())
      await sendToUser(m.user_id, { title: "Missed call from APEX", body: `${m.label}. Call back when you can — tap to start.`, url: "/mentor", tag: `apex-missed-${m.id}` });
    report.missed++;
  }
  return report;
}

/** Marks a dispatched call answered and returns what it was about (for the mentor's opening line). */
export async function answerCall(userId: string, id: string): Promise<{ label: string; reason: string } | null> {
  const { data, error } = await db()
    .from("call_dispatches")
    .update({ answered_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("id", id)
    .select("label, reason")
    .maybeSingle();
  if (error || !data) return null;
  return data as { label: string; reason: string };
}

export async function registerCallDevice(userId: string, token: string, sandbox: boolean): Promise<void> {
  const { error } = await db()
    .from("call_devices")
    .upsert({ token, user_id: userId, sandbox, platform: "ios-voip", created_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

/** Rings this account's devices right now (Settings → "Test call"). */
export async function testCall(userId: string): Promise<{ voip: number; push: number }> {
  const state = await loadState(userId);
  const today = todayISO(state?.settings.timezone);
  const d = await claim(userId, `test:${Date.now()}`, "Test call", state ? callReason(state, today, "Test call") : "Testing your call setup.");
  return d ? dial(userId, d) : { voip: 0, push: 0 };
}
