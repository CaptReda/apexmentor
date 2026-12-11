"use client";

import { Archive, ArchiveRestore, Bell, BellOff, Cloud, Download, HardDrive, LogOut, Mic, Phone, Plus, RotateCcw, Trash2, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Card, EmptyState, Field, GhostButton, PageHeader, PrimaryButton, SectionHeader, Segmented, Sheet, Stepper, StatusBadge, cx, inputCls } from "@/components/ui";
import { api } from "@/lib/client/api";
import { addDays, fmtShort, uid, weekStart } from "@/lib/dates";
import { FLOOR_LABEL, PILLAR_META, evaluateGoals } from "@/lib/pace";
import { useStore } from "@/lib/store";
import { COLLECTIONS, type AppState, type CallSlot, type Floors, type Goal, type GoalKind, type WeekMode } from "@/lib/types";

const VOICES = ["Orus", "Charon", "Fenrir", "Puck", "Kore", "Aoede", "Leda", "Zephyr"];

export default function SettingsPage() {
  const { state, dispatch } = useStore();
  const s = state.settings;
  return (
    <div>
      <PageHeader eyebrow="Configuration" title="Settings" />

      <Card className="p-4">
        <Field label="What should the mentor call you?">
          <input className={inputCls} defaultValue={s.displayName} onBlur={(e) => e.target.value.trim() && dispatch({ type: "settings/update", patch: { displayName: e.target.value.trim() } })} />
        </Field>
        <Field label="Units">
          <Segmented size="sm" value={s.units} onChange={(units) => dispatch({ type: "settings/update", patch: { units } })} options={[{ value: "lb", label: "lb" }, { value: "kg", label: "kg" }]} />
        </Field>
        <label className="flex items-center justify-between py-1">
          <span className="text-[14px]">Start calls in Spanish Sparring Mode</span>
          <input type="checkbox" className="h-5 w-5 accent-[var(--color-accent)]" checked={s.sparringDefault} onChange={(e) => dispatch({ type: "settings/update", patch: { sparringDefault: e.target.checked } })} />
        </label>
      </Card>

      <MentorSection />
      <GoalsSection />
      <FloorsSection />
      <TargetsSection />
      <CallsSection />
      <NotificationsSection />
      <AccountSection />
      <IntegrationsSection />
      <DataSection />
      <p className="mt-8 text-center text-[11px] text-dim">APEX Mentor · everything here can also be changed by voice — just tell your mentor.</p>
    </div>
  );
}

function MentorSection() {
  const { state, dispatch } = useStore();
  const s = state.settings;
  return (
    <>
      <SectionHeader title="Your mentor" />
      <Card className="p-4">
        <Field label="Voice" hint="Takes effect on your next call.">
          <select className={inputCls} value={s.mentorVoice} onChange={(e) => dispatch({ type: "settings/update", patch: { mentorVoice: e.target.value } })}>
            {VOICES.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </Field>
        <Field label="How should APEX talk to you?" hint="e.g. “Be calmer and more encouraging”, “Speak faster, no small talk”, “Call me Doc”. You can also just say it on a call.">
          <textarea
            className={cx(inputCls, "min-h-[88px] py-2.5")}
            defaultValue={s.mentorStyle}
            key={`style-${s.mentorStyle}`}
            maxLength={1500}
            placeholder="Default: direct, relentless, concise."
            onBlur={(e) => e.target.value !== s.mentorStyle && dispatch({ type: "settings/update", patch: { mentorStyle: e.target.value.trim() } })}
          />
        </Field>
        <Field label="What APEX should always know about you" hint="School, schedule, constraints, preferences. The mentor adds to this when you say “remember that…”.">
          <textarea
            className={cx(inputCls, "min-h-[88px] py-2.5")}
            defaultValue={s.aboutMe}
            key={`about-${s.aboutMe}`}
            maxLength={3000}
            placeholder="e.g. 3rd-year med student, gym at 6am, exams in September."
            onBlur={(e) => e.target.value !== s.aboutMe && dispatch({ type: "settings/update", patch: { aboutMe: e.target.value.trim() } })}
          />
        </Field>
      </Card>
    </>
  );
}

function GoalsSection() {
  const { state, today } = useStore();
  const [edit, setEdit] = useState<Goal | null>(null);
  const [adding, setAdding] = useState(false);
  const evals = evaluateGoals(state, today);
  const archived = state.goals.filter((g) => g.archived);
  return (
    <>
      <SectionHeader
        title="Goals & horizons"
        right={
          <button onClick={() => setAdding(true)} className="flex items-center gap-1 text-[12px] font-semibold text-accent">
            <Plus size={13} /> New goal
          </button>
        }
      />
      {!evals.length && (
        <div id="goals" className="scroll-mt-6">
          <EmptyState>No goals yet. Tap the mic and tell APEX what you&apos;re working toward, or add one here.</EmptyState>
        </div>
      )}
      <div id={evals.length ? "goals" : undefined} className={cx("card scroll-mt-6 divide-y divide-line", !evals.length && "hidden")}>
        {evals.map((e) => (
          <button key={e.goal.id} onClick={() => setEdit(e.goal)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PILLAR_META[e.goal.kind].color }} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium">{e.goal.title}</span>
              <span className="block text-[11.5px] text-dim">
                {e.goal.horizon} · due {fmtShort(e.goal.deadline)} · {Math.round(e.pct)}%
              </span>
            </span>
            <StatusBadge status={e.status} />
          </button>
        ))}
      </div>
      {archived.length > 0 && (
        <div className="mt-2 card divide-y divide-line">
          {archived.map((g) => (
            <button key={g.id} onClick={() => setEdit(g)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-dim">
              <Archive size={13} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate text-[13px]">{g.title}</span>
              <span className="text-[11px]">Archived</span>
            </button>
          ))}
        </div>
      )}
      <p className="mt-2 px-1 text-[11px] text-dim">Tell your mentor about new goals on a call and they appear here automatically.</p>
      {edit && <GoalSheet key={edit.id} goal={edit} onClose={() => setEdit(null)} />}
      {adding && <GoalSheet onClose={() => setAdding(false)} />}
    </>
  );
}

function GoalSheet({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const { today, dispatch } = useStore();
  const [title, setTitle] = useState(goal?.title ?? "");
  const [deadline, setDeadline] = useState(goal?.deadline ?? addDays(today, 90));
  const [startDate, setStartDate] = useState(goal?.startDate ?? today);
  const [horizon, setHorizon] = useState(goal?.horizon ?? "Custom");
  const [progress, setProgress] = useState(goal?.manualProgress ?? 0);
  const [curve, setCurve] = useState(goal?.paceExponent ?? 1);
  const [notes, setNotes] = useState(goal?.notes ?? "");
  const [kind, setKind] = useState<GoalKind>(goal?.kind ?? "custom");
  const isCustom = kind === "custom";
  return (
    <Sheet open onClose={onClose} title={goal ? "Edit goal" : "New goal"}>
      <Field label="Title">
        <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Submit case report" />
      </Field>
      {!goal && (
        <Field label="How is progress measured?" hint={isCustom ? "You (or the mentor) set the % yourself." : `Computed automatically: ${PILLAR_META[kind].formula}.`}>
          <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as GoalKind)}>
            <option value="custom">Manually (any goal)</option>
            {(Object.keys(PILLAR_META) as GoalKind[])
              .filter((k) => k !== "custom")
              .map((k) => (
                <option key={k} value={k}>
                  {PILLAR_META[k].label} tracker
                </option>
              ))}
          </select>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Start">
          <input type="date" className={inputCls} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="Deadline">
          <input type="date" className={inputCls} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </Field>
      </div>
      <Field label="Horizon label">
        <input className={inputCls} value={horizon} onChange={(e) => setHorizon(e.target.value)} />
      </Field>
      <Field label="Required pace curve" hint="Back-loaded suits exam prep that ramps in a dedicated period.">
        <Segmented
          size="sm"
          value={String(curve)}
          onChange={(v) => setCurve(Number(v))}
          options={[
            { value: "0.8", label: "Front-loaded" },
            { value: "1", label: "Linear" },
            { value: "1.8", label: "Back-loaded" },
          ]}
        />
      </Field>
      {isCustom ? (
        <Field label={`Progress · ${progress}%`}>
          <input type="range" min={0} max={100} value={progress} onChange={(e) => setProgress(Number(e.target.value))} className="w-full" />
        </Field>
      ) : (
        <p className="mb-3 text-[12px] text-dim">Progress is computed from the tracker: {PILLAR_META[kind].formula}.</p>
      )}
      <Field label="Notes / next action">
        <input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <div className="flex gap-2">
        {goal && (
          <GhostButton
            danger
            onClick={() => {
              if (confirm(`Delete "${goal.title}" and its history? This can't be undone.`)) {
                dispatch({ type: "record/remove", key: "goals", id: goal.id, label: `goal: ${goal.title}` });
                onClose();
              }
            }}
          >
            <Trash2 size={15} />
          </GhostButton>
        )}
        {goal && (
          <GhostButton
            onClick={() => {
              if (goal.archived) dispatch({ type: "goal/update", id: goal.id, patch: { archived: false } });
              else if (confirm(`Archive "${goal.title}"? It stops counting toward pace.`)) dispatch({ type: "goal/update", id: goal.id, patch: { archived: true } });
              else return;
              onClose();
            }}
          >
            {goal.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
          </GhostButton>
        )}
        <PrimaryButton
          className="flex-1"
          disabled={!title.trim() || deadline <= startDate}
          onClick={() => {
            const patch = { title: title.trim(), deadline, startDate, horizon, paceExponent: curve, notes, manualProgress: progress };
            if (goal) dispatch({ type: "goal/update", id: goal.id, patch });
            else dispatch({ type: "goal/add", goal: { ...patch, kind } });
            onClose();
          }}
        >
          {goal ? "Save" : "Track goal"}
        </PrimaryButton>
      </div>
    </Sheet>
  );
}

function FloorsSection() {
  const { state, today, dispatch } = useStore();
  const [mode, setMode] = useState<WeekMode>("standard");
  const f = state.settings.floors[mode];
  return (
    <>
      <SectionHeader title="Weekly minimum viable floors" />
      <Card className="p-4">
        <Segmented<WeekMode> size="sm" value={mode} onChange={setMode} options={[{ value: "standard", label: "Standard week" }, { value: "heavy", label: "Heavy shift week" }]} />
        <div className="mt-3 divide-y divide-line">
          {(Object.keys(f) as (keyof Floors)[]).map((k) => (
            <div key={k} className="flex items-center justify-between py-2.5">
              <span className="text-[13.5px]">{FLOOR_LABEL[k].label}</span>
              <Stepper value={f[k]} step={k === "spanishMinutes" ? 15 : 1} max={k === "spanishMinutes" ? 900 : k === "nutritionDays" ? 7 : 40} onChange={(v) => dispatch({ type: "settings/floors", mode, patch: { [k]: v } })} />
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11.5px] text-dim">
          0 = not tracked. This week is a <b className="text-mute">{state.settings.weekModes[weekStart(today)] === "heavy" ? "heavy" : "standard"}</b> week — toggle it from the Command Center.
        </p>
      </Card>
    </>
  );
}

function NumField({ label, value, onCommit, step = 1 }: { label: string; value: number; onCommit: (n: number) => void; step?: number }) {
  return (
    <Field label={label}>
      <input
        type="number"
        inputMode="decimal"
        step={step}
        className={inputCls}
        defaultValue={value}
        onBlur={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n) && n !== value) onCommit(n);
        }}
      />
    </Field>
  );
}

function TargetsSection() {
  const { state, dispatch } = useStore();
  const g = state.settings.bodyGoal;
  const p = state.settings.examPrep;
  const u = state.settings.units;
  const setBody = (patch: Partial<typeof g>) => dispatch({ type: "settings/update", patch: { bodyGoal: { ...g, ...patch } } });
  return (
    <>
      <SectionHeader title="Targets" />
      <Card className="p-4">
        <div className="mb-2 text-[13px] font-semibold">Body</div>
        <div className="grid grid-cols-2 gap-3">
          <NumField label={`Start weight (${u})`} value={g.startWeight} step={0.1} onCommit={(n) => setBody({ startWeight: n })} />
          <NumField label={`Goal weight (${u})`} value={g.goalWeight} step={0.1} onCommit={(n) => setBody({ goalWeight: n })} />
          <NumField label="Start body fat %" value={g.startBodyFat} step={0.1} onCommit={(n) => setBody({ startBodyFat: n })} />
          <NumField label="Goal body fat %" value={g.goalBodyFat} step={0.1} onCommit={(n) => setBody({ goalBodyFat: n })} />
        </div>
        <div className="mb-2 mt-2 text-[13px] font-semibold">Question banks & NBME</div>
        <div className="grid grid-cols-2 gap-3">
          <NumField label="Step 1 Qbank total" value={p.step1QbankTotal} onCommit={(n) => dispatch({ type: "prep/update", patch: { step1QbankTotal: n } })} />
          <NumField label="Step 1 Qs done" value={p.step1QbankDone} onCommit={(n) => dispatch({ type: "prep/update", patch: { step1QbankDone: n } })} />
          <NumField label="Peds Q total" value={p.pedsQTotal} onCommit={(n) => dispatch({ type: "prep/update", patch: { pedsQTotal: n } })} />
          <NumField label="Peds Qs done" value={p.pedsQDone} onCommit={(n) => dispatch({ type: "prep/update", patch: { pedsQDone: n } })} />
          <NumField label="NBME target score" value={p.nbmeTarget} onCommit={(n) => dispatch({ type: "prep/update", patch: { nbmeTarget: n } })} />
        </div>
      </Card>
    </>
  );
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function NotificationsSection() {
  const { state, today, health } = useStore();
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const supported = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const standalone =
    typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

  useEffect(() => {
    if (!supported) return;
    navigator.serviceWorker.getRegistration().then(async (reg) => setSubscribed(!!(await reg?.pushManager.getSubscription())));
  }, [supported]);

  const enable = async () => {
    setBusy(true);
    setMsg(null);
    try {
      if (!health?.vapidPublicKey) throw new Error("Server push keys are missing.");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") throw new Error("Notifications were not allowed.");
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(health.vapidPublicKey) });
      await api("/api/push/subscribe", { method: "POST", json: sub.toJSON() });
      setSubscribed(true);
      setMsg("Daily briefings are on.");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await api("/api/push/subscribe", { method: "DELETE", json: { endpoint: sub.endpoint } }).catch(() => undefined);
      await sub.unsubscribe();
    }
    setSubscribed(false);
  };

  const sendNow = async () => {
    setBusy(true);
    try {
      const r = await api<{ sent: number }>("/api/push/send-now", { method: "POST", json: { state, today } });
      setMsg(`Sent to ${r.sent} device${r.sent === 1 ? "" : "s"}.`);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SectionHeader title="Notifications" />
      <Card className="p-4">
        <p className="text-[13px] leading-relaxed text-mute">Morning: today&apos;s Mentor Directive. Evening: a nudge only if your check-in is missing or floors are slipping.</p>
        {!health?.push ? (
          <p className="mt-3 rounded-xl bg-white/[0.04] px-3 py-2.5 text-[12.5px] text-dim ring-1 ring-line">Push needs Supabase + VAPID keys on the server (see README).</p>
        ) : !supported ? (
          <p className="mt-3 text-[12.5px] text-dim">This browser doesn&apos;t support web push.</p>
        ) : !standalone && /iPhone|iPad/.test(navigator.userAgent) ? (
          <p className="mt-3 rounded-xl bg-white/[0.04] px-3 py-2.5 text-[12.5px] text-mute ring-1 ring-line">
            On iPhone, first tap Share → <b>Add to Home Screen</b>, open APEX from the Home Screen, then enable notifications here.
          </p>
        ) : (
          <div className="mt-3 flex gap-2">
            {subscribed ? (
              <>
                <GhostButton onClick={disable} className="flex-1">
                  <BellOff size={15} /> Turn off
                </GhostButton>
                <PrimaryButton onClick={sendNow} disabled={busy} className="flex-1">
                  Send briefing now
                </PrimaryButton>
              </>
            ) : (
              <PrimaryButton onClick={enable} disabled={busy}>
                <Bell size={16} /> Enable daily briefings
              </PrimaryButton>
            )}
          </div>
        )}
        {msg && <p className="mt-2 text-[12.5px] text-mute">{msg}</p>}
      </Card>
    </>
  );
}

function IntegrationsSection() {
  const { health, sync, refreshHealth } = useStore();
  const row = (label: string, ok: boolean | undefined, detail: string) => (
    <div className="flex items-center justify-between py-2.5">
      <span className="text-[13.5px]">{label}</span>
      <span className={cx("text-[12px] font-medium", ok ? "text-on" : "text-dim")}>{ok ? detail : "Not configured"}</span>
    </div>
  );
  return (
    <>
      <SectionHeader title="Integrations" right={<button onClick={() => void refreshHealth().catch(() => undefined)} className="text-[12px] text-accent">Recheck</button>} />
      <Card className="divide-y divide-line px-4">
        {row("Supabase sync", health?.supabase, sync.status === "idle" ? "Synced" : sync.status === "saving" ? "Syncing…" : sync.error ?? sync.status)}
        {row("Gemini Live voice", health?.gemini, health?.model ?? "")}
        {row("Push notifications", health?.push, "Ready")}
        <div className="flex items-center gap-2 py-2.5 text-[12px] text-dim">
          {sync.mode === "cloud" ? <Cloud size={13} /> : <HardDrive size={13} />}
          {sync.mode === "cloud" ? "Cloud mode: this device caches locally and syncs to Supabase." : "Local mode: data lives in this browser only. Export regularly."}
        </div>
        <div className="flex items-center gap-2 py-2.5 text-[12px] text-dim">
          <Mic size={13} /> Voice uses single-use ephemeral tokens; your API key never leaves the server.
        </div>
      </Card>
    </>
  );
}

function DataSection() {
  const { state, adoptServerState, eraseAll } = useStore();
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `apex-mentor-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = async (f: File) => {
    try {
      const parsed = JSON.parse(await f.text()) as AppState;
      if (parsed?.version !== 1 || !parsed.settings || !COLLECTIONS.every((k) => Array.isArray(parsed[k]))) throw new Error("Not an APEX export");
      if (!confirm("Replace all current data with this backup?")) return;
      adoptServerState(parsed);
      setMsg("Backup restored.");
    } catch (e) {
      setMsg(`Import failed: ${(e as Error).message}`);
    }
  };

  return (
    <>
      <SectionHeader title="Data" />
      <Card className="grid grid-cols-2 gap-2 p-4">
        <GhostButton onClick={exportJson}>
          <Download size={15} /> Export
        </GhostButton>
        <GhostButton onClick={() => file.current?.click()}>
          <Upload size={15} /> Import
        </GhostButton>
        <input ref={file} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && void importJson(e.target.files[0])} />
        <GhostButton
          danger
          className="col-span-2"
          onClick={() => {
            if (!confirm("Erase ALL your goals, logs, settings and mentor history and start from scratch? This can't be undone. Export first if you want a backup.")) return;
            eraseAll().then(
              () => setMsg("Everything erased. Fresh start."),
              (e: Error) => setMsg(`Erase failed: ${e.message}`),
            );
          }}
        >
          <RotateCcw size={15} /> Erase all my data
        </GhostButton>
        {msg && <p className="col-span-2 text-[12.5px] text-mute">{msg}</p>}
      </Card>
    </>
  );
}

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

function CallsSection() {
  const { state, dispatch, health } = useStore();
  const cs = state.settings.callSchedule;
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = (patch: Partial<typeof cs>) => dispatch({ type: "settings/update", patch: { callSchedule: { ...cs, ...patch } } });
  const setSlot = (id: string, patch: Partial<CallSlot>) => save({ slots: cs.slots.map((x) => (x.id === id ? { ...x, ...patch } : x)) });

  const test = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ voip: number; push: number }>("/api/calls", { method: "POST", json: { action: "test" } });
      setMsg(r.voip + r.push ? `Ringing ${r.voip + r.push} device${r.voip + r.push === 1 ? "" : "s"}…` : "No devices to ring yet. Turn on notifications below (or install the iPhone app).");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SectionHeader title="Mentor calls" />
      <Card className="p-4">
        <label className="flex items-center justify-between py-1">
          <span className="text-[14px] font-medium">APEX calls me on a schedule</span>
          <input type="checkbox" className="h-5 w-5 accent-[var(--color-accent)]" checked={cs.enabled} onChange={(e) => save({ enabled: e.target.checked })} />
        </label>
        <p className="mt-1 text-[12px] leading-relaxed text-dim">
          At each time your phone gets an incoming call from APEX ({state.settings.timezone}). The mentor opens with why it&apos;s calling. Unanswered calls are logged as missed.
        </p>
        <div className={cx("mt-3 divide-y divide-line", !cs.enabled && "opacity-50")}>
          {!cs.slots.length && <p className="text-[12.5px] leading-relaxed text-mute">No call times yet. Add one below, or tell APEX on a call: &ldquo;call me every weekday at 7.&rdquo;</p>}
          {cs.slots.map((slot) => (
            <div key={slot.id} className="py-2.5">
              <div className="flex items-center gap-2">
                <input type="time" className={cx(inputCls, "w-[118px]")} value={slot.time} onChange={(e) => e.target.value && setSlot(slot.id, { time: e.target.value })} aria-label="Call time" />
                <input className={cx(inputCls, "flex-1")} defaultValue={slot.label} onBlur={(e) => setSlot(slot.id, { label: e.target.value.trim() || "Scheduled call" })} aria-label="Call label" />
                <button onClick={() => save({ slots: cs.slots.filter((x) => x.id !== slot.id) })} className="p-2 text-dim" aria-label="Remove call time">
                  <X size={16} />
                </button>
              </div>
              <div className="mt-2 flex gap-1">
                {WEEKDAYS.map((d, i) => {
                  const day = i + 1;
                  const on = !slot.days.length || slot.days.includes(day);
                  return (
                    <button
                      key={day}
                      onClick={() => {
                        const cur = slot.days.length ? slot.days : [1, 2, 3, 4, 5, 6, 7];
                        const next = on ? cur.filter((x) => x !== day) : [...cur, day].sort();
                        if (next.length) setSlot(slot.id, { days: next.length === 7 ? [] : next });
                      }}
                      className={cx("h-7 w-7 rounded-full text-[11px] font-semibold ring-1", on ? "bg-accent/15 text-accent ring-accent/30" : "text-dim ring-line")}
                      aria-pressed={on}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <button
          onClick={() => save({ slots: [...cs.slots, { id: uid("slot"), time: "12:00", label: "Check-in call", days: [] }] })}
          className="mt-2 flex items-center gap-1 text-[12.5px] font-semibold text-accent"
        >
          <Plus size={13} /> Add call time
        </button>
        <label className="mt-3 flex items-center justify-between border-t border-line pt-3">
          <span className="text-[13.5px]">Surprise call at 7:30 PM if I&apos;m slipping</span>
          <input type="checkbox" className="h-5 w-5 accent-[var(--color-accent)]" checked={cs.nudgeCalls} onChange={(e) => save({ nudgeCalls: e.target.checked })} />
        </label>
        {health?.push && (
          <GhostButton onClick={test} className="mt-3 w-full">
            <Phone size={15} /> {busy ? "Calling…" : "Test call now"}
          </GhostButton>
        )}
        {msg && <p className="mt-2 text-[12.5px] text-mute">{msg}</p>}
      </Card>
    </>
  );
}

function AccountSection() {
  const { user, health, signOut } = useStore();
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  if (!health?.accounts) return null;
  const changePassword = async () => {
    try {
      await api("/api/account", { method: "POST", json: { action: "password", password: pw } });
      setPw("");
      setMsg("Password changed.");
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const deleteAccount = async () => {
    if (!confirm("Delete your account and ALL of its data permanently? This can't be undone.")) return;
    if (prompt('Type DELETE to confirm.') !== "DELETE") return;
    try {
      await api("/api/account", { method: "DELETE" });
      signOut();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <>
      <SectionHeader title="Account" />
      <Card className="p-4">
        <div className="text-[13px] text-mute">
          Signed in as <span className="font-medium text-fg">{user?.email ?? health.user?.email}</span>
        </div>
        <div className="mt-3 flex gap-2">
          <input
            type="password"
            className={cx(inputCls, "flex-1")}
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            placeholder="New password"
            autoComplete="new-password"
            aria-label="New password"
          />
          <GhostButton onClick={changePassword} className={cx(pw.length < 8 && "pointer-events-none opacity-40")}>
            Change
          </GhostButton>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <GhostButton onClick={signOut}>
            <LogOut size={15} /> Sign out
          </GhostButton>
          <GhostButton danger onClick={deleteAccount}>
            <Trash2 size={15} /> Delete account
          </GhostButton>
        </div>
        {msg && <p className="mt-2 text-[12.5px] text-mute">{msg}</p>}
      </Card>
    </>
  );
}
