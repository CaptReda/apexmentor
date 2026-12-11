"use client";

import { Plus, Scale, Trash2, Trophy } from "lucide-react";
import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { addDays, fmtShort, weekStart, weekdayShort } from "@/lib/dates";
import { PILLAR_META, evaluateGoals, floorsFor, latestBodyMetric, streaks, weekModeFor } from "@/lib/pace";
import { useStore } from "@/lib/store";
import type { LiftPR } from "@/lib/types";
import { Bar, Card, Delta, EmptyState, Field, PrimaryButton, Ring, SectionHeader, Segmented, Sheet, StatusBadge, cx, inputCls } from "./ui";

const WORKOUT_TYPES = ["Upper Strength", "Lower Strength", "Push", "Pull", "Legs", "Full Body", "Conditioning", "Run", "Mobility"];

export function BodyTracker() {
  const { state, today, dispatch } = useStore();
  const [range, setRange] = useState<"8w" | "all">("8w");
  const [wSheet, setWSheet] = useState(false);
  const [mSheet, setMSheet] = useState(false);
  const [prSheet, setPrSheet] = useState(false);

  const ws = weekStart(today);
  const floor = floorsFor(state.settings, ws).workouts;
  const heavy = weekModeFor(state.settings, ws) === "heavy";
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const thisWeek = state.workouts.filter((w) => w.date >= ws && w.date <= addDays(ws, 6));
  const ev = useMemo(() => evaluateGoals(state, today).find((e) => e.goal.kind === "body"), [state, today]);
  const st = useMemo(() => streaks(state, today), [state, today]);
  const g = state.settings.bodyGoal;
  const units = state.settings.units;
  const w = latestBodyMetric(state, "weight");
  const bf = latestBodyMetric(state, "bodyFat");

  const chart = useMemo(() => {
    const from = range === "8w" ? addDays(today, -56) : "0000-00-00";
    return [...state.bodyMetrics]
      .filter((m) => m.date >= from)
      .sort((a, b) => (a.date < b.date ? -1 : 1))
      .map((m) => ({ date: fmtShort(m.date), weight: m.weight, bf: m.bodyFat }));
  }, [state.bodyMetrics, range, today]);

  const prs = useMemo(() => {
    const best = new Map<string, LiftPR>();
    for (const l of [...state.lifts].sort((a, b) => (a.date < b.date ? 1 : -1))) if (!best.has(l.lift)) best.set(l.lift, l);
    return [...best.values()];
  }, [state.lifts]);

  const last14 = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
  const recent = [...state.workouts].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5);

  return (
    <div>
      {ev && (
        <Card className="p-4">
          <div className="flex items-center gap-4">
            <Ring value={ev.pct} marker={ev.expected} size={84} stroke={7} color={PILLAR_META.body.color}>
              <span className="num text-[20px] font-semibold">{Math.round(ev.pct)}%</span>
            </Ring>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold">Body Transformation</div>
              <div className="mt-1 flex items-center gap-2">
                <StatusBadge status={ev.status} />
                <Delta value={ev.delta} />
              </div>
              <div className="mt-1.5 text-[12px] text-mute">{ev.rateNote}</div>
            </div>
          </div>
          <div className="mt-4 space-y-3">
            <Progress label="Weight" start={g.startWeight} goal={g.goalWeight} cur={w} unit={units} />
            <Progress label="Body fat" start={g.startBodyFat} goal={g.goalBodyFat} cur={bf} unit="%" />
          </div>
        </Card>
      )}

      <SectionHeader
        title={`Training · ${heavy ? "heavy-week" : "standard"} floor ${floor}/wk`}
        right={
          <button onClick={() => setWSheet(true)} className="flex items-center gap-1 text-[12px] font-semibold text-accent">
            <Plus size={13} /> Log workout
          </button>
        }
      />
      <Card className="p-4">
        <div className="flex items-end justify-between">
          <div className="num">
            <span className="text-[40px] font-semibold leading-none tracking-[-0.03em]" style={{ color: thisWeek.length >= floor ? "var(--color-on)" : undefined }}>
              {thisWeek.length}
            </span>
            <span className="text-[18px] text-dim"> / {floor}</span>
          </div>
          <div className="text-right text-[12px] text-mute">
            {st.workoutWeeks} wk floor streak
            <div className="text-[11px] text-dim">{Math.max(0, floor - thisWeek.length)} to go this week</div>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-7 gap-1.5">
          {weekDays.map((d) => {
            const n = thisWeek.filter((x) => x.date === d).length;
            return (
              <div key={d} className="text-center">
                <div
                  className={cx("mx-auto flex h-9 w-full items-center justify-center rounded-xl text-[12px] font-semibold ring-1", n ? "bg-on/15 text-on ring-on/30" : d > today ? "ring-line text-dim/60" : "bg-white/[0.03] text-dim ring-line")}
                >
                  {n ? "✓" : ""}
                </div>
                <div className={cx("mt-1 text-[10px]", d === today ? "font-semibold text-fg" : "text-dim")}>{weekdayShort(d).slice(0, 2)}</div>
              </div>
            );
          })}
        </div>
        {recent.length > 0 && (
          <ul className="mt-4 divide-y divide-line border-t border-line">
            {recent.map((r) => (
              <li key={r.id} className="flex items-center justify-between py-2.5 text-[13px]">
                <span>
                  {r.type}
                  <span className="text-dim"> · {r.durationMin} min</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="text-[11px] text-dim">{fmtShort(r.date)}</span>
                  <button aria-label="Delete workout" onClick={() => dispatch({ type: "workout/remove", id: r.id })} className="text-dim active:text-off">
                    <Trash2 size={14} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <SectionHeader
        title="Weight & body-fat trend"
        right={
          <button onClick={() => setMSheet(true)} className="flex items-center gap-1 text-[12px] font-semibold text-accent">
            <Scale size={13} /> Weigh in
          </button>
        }
      />
      <Card className="px-2 pb-2 pt-3">
        <div className="mb-1 flex justify-end px-2">
          <Segmented
            size="sm"
            value={range}
            onChange={setRange}
            options={[
              { value: "8w", label: "8 wk" },
              { value: "all", label: "All" },
            ]}
          />
        </div>
        {chart.length < 2 ? (
          <div className="p-3">
            <EmptyState>Log at least two weigh-ins to see the trend.</EmptyState>
          </div>
        ) : (
          <div className="h-[210px] w-full">
            <ResponsiveContainer>
              <LineChart data={chart} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: "#5f5e68", fontSize: 10 }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={24} />
                <YAxis yAxisId="w" domain={[(lo: number) => Math.floor(Math.min(lo, g.goalWeight) - 1), (hi: number) => Math.ceil(hi + 1)]} allowDecimals={false} tickCount={5} tickFormatter={(v: number) => String(Math.round(v))} tick={{ fill: "#9a99a3", fontSize: 10 }} axisLine={false} tickLine={false} width={34} />
                <YAxis yAxisId="bf" orientation="right" domain={[(lo: number) => Math.floor(Math.min(lo, g.goalBodyFat) - 1), (hi: number) => Math.ceil(hi + 1)]} allowDecimals={false} tickCount={5} tickFormatter={(v: number) => `${Math.round(v)}%`} tick={{ fill: "#5f5e68", fontSize: 10 }} axisLine={false} tickLine={false} width={34} />
                <Tooltip
                  contentStyle={{ background: "#15151b", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, fontSize: 12 }}
                  labelStyle={{ color: "#9a99a3" }}
                />
                <ReferenceLine yAxisId="w" y={g.goalWeight} stroke="#3ddc97" strokeDasharray="4 4" strokeOpacity={0.6} />
                <Line yAxisId="w" type="monotone" dataKey="weight" name={`Weight (${units})`} stroke={PILLAR_META.body.color} strokeWidth={2.2} dot={false} connectNulls />
                <Line yAxisId="bf" type="monotone" dataKey="bf" name="Body fat %" stroke="#ece6d6" strokeOpacity={0.55} strokeWidth={1.6} dot={false} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        <div className="flex justify-center gap-4 pb-1 text-[11px] text-mute">
          <span className="flex items-center gap-1.5">
            <span className="h-[3px] w-3 rounded" style={{ background: PILLAR_META.body.color }} /> Weight
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-[3px] w-3 rounded bg-accent/60" /> Body fat
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0 w-3 border-t border-dashed border-on" /> Goal
          </span>
        </div>
      </Card>

      <SectionHeader title={`Nutrition · ${st.nutrition}-day streak`} />
      <Card className="p-4">
        <div className="grid grid-cols-14 gap-1" style={{ gridTemplateColumns: "repeat(14, minmax(0, 1fr))" }}>
          {last14.map((d) => {
            const c = state.checkins.find((x) => x.date === d);
            const color = c?.nutrition === "on" ? "var(--color-on)" : c?.nutrition === "partial" ? "var(--color-watch)" : c?.nutrition === "off" ? "var(--color-off)" : "rgba(255,255,255,0.06)";
            return (
              <div key={d} title={`${d}: ${c?.nutrition ?? "not logged"}`} className="aspect-square rounded-[5px]" style={{ background: color, opacity: c?.nutrition ? (c.proteinHit ? 1 : 0.6) : 1 }} />
            );
          })}
        </div>
        <div className="mt-2 flex justify-between text-[10.5px] text-dim">
          <span>{fmtShort(last14[0])}</span>
          <span>On · Partial · Off — dimmed = protein missed</span>
          <span>Today</span>
        </div>
      </Card>

      <SectionHeader
        title="PR log"
        right={
          <button onClick={() => setPrSheet(true)} className="flex items-center gap-1 text-[12px] font-semibold text-accent">
            <Trophy size={13} /> New PR
          </button>
        }
      />
      {prs.length === 0 ? (
        <EmptyState>No PRs yet.</EmptyState>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {prs.map((l) => (
            <Card key={l.id} className="p-3.5">
              <div className="truncate text-[12px] text-mute">{l.lift}</div>
              <div className="num mt-1 text-[20px] font-semibold tracking-[-0.02em]">
                {l.value}
                <span className="text-[12px] font-normal text-dim">
                  {" "}
                  {l.unit} × {l.reps}
                </span>
              </div>
              <div className="mt-0.5 text-[10.5px] text-dim">{fmtShort(l.date)}</div>
            </Card>
          ))}
        </div>
      )}

      <WorkoutSheet open={wSheet} onClose={() => setWSheet(false)} />
      <MetricSheet open={mSheet} onClose={() => setMSheet(false)} />
      <PrSheet open={prSheet} onClose={() => setPrSheet(false)} />
    </div>
  );
}

function Progress({ label, start, goal, cur, unit }: { label: string; start: number; goal: number; cur: number | null; unit: string }) {
  const pct = cur == null || start === goal ? 0 : ((start - cur) / (start - goal)) * 100;
  return (
    <div>
      <div className="mb-1.5 flex justify-between text-[12px]">
        <span className="text-fg/90">{label}</span>
        <span className="num text-mute">
          {start}
          {unit} → <span className="font-semibold text-fg">{cur ?? "—"}</span> → {goal}
          {unit}
        </span>
      </div>
      <Bar value={pct} color={PILLAR_META.body.color} />
    </div>
  );
}

function WorkoutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { today, dispatch } = useStore();
  const [type, setType] = useState(WORKOUT_TYPES[0]);
  const [dur, setDur] = useState(60);
  const [date, setDate] = useState(today);
  return (
    <Sheet open={open} onClose={onClose} title="Log workout">
      <div className="mb-4 flex flex-wrap gap-2">
        {WORKOUT_TYPES.map((t) => (
          <button key={t} onClick={() => setType(t)} className={type === t ? "rounded-full bg-accent px-3 py-1.5 text-[13px] font-semibold text-accent-ink" : "rounded-full bg-white/[0.05] px-3 py-1.5 text-[13px] ring-1 ring-line"}>
            {t}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Minutes">
          <input type="number" inputMode="numeric" className={inputCls} value={dur} onChange={(e) => setDur(Number(e.target.value))} />
        </Field>
        <Field label="Date">
          <input type="date" className={inputCls} value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <PrimaryButton
        onClick={() => {
          dispatch({ type: "workout/add", workout: { date, type, durationMin: dur } });
          onClose();
        }}
      >
        Log {type}
      </PrimaryButton>
    </Sheet>
  );
}

function MetricSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, today, dispatch } = useStore();
  const [w, setW] = useState("");
  const [bf, setBf] = useState("");
  const [date, setDate] = useState(today);
  return (
    <Sheet open={open} onClose={onClose} title="Weigh-in">
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Weight (${state.settings.units})`}>
          <input type="number" inputMode="decimal" step="0.1" className={inputCls} value={w} onChange={(e) => setW(e.target.value)} placeholder={String(latestBodyMetric(state, "weight") ?? "")} />
        </Field>
        <Field label="Body fat %">
          <input type="number" inputMode="decimal" step="0.1" className={inputCls} value={bf} onChange={(e) => setBf(e.target.value)} placeholder={String(latestBodyMetric(state, "bodyFat") ?? "")} />
        </Field>
      </div>
      <Field label="Date">
        <input type="date" className={inputCls} value={date} max={today} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <PrimaryButton
        disabled={!w && !bf}
        onClick={() => {
          dispatch({ type: "body/add", metric: { date, weight: w ? Number(w) : null, bodyFat: bf ? Number(bf) : null } });
          setW("");
          setBf("");
          onClose();
        }}
      >
        Save weigh-in
      </PrimaryButton>
    </Sheet>
  );
}

function PrSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, today, dispatch } = useStore();
  const [lift, setLift] = useState("");
  const [value, setValue] = useState("");
  const [reps, setReps] = useState("5");
  const known = [...new Set(state.lifts.map((l) => l.lift))];
  return (
    <Sheet open={open} onClose={onClose} title="New PR">
      {known.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {known.map((k) => (
            <button key={k} onClick={() => setLift(k)} className={lift === k ? "rounded-full bg-accent px-3 py-1.5 text-[13px] font-semibold text-accent-ink" : "rounded-full bg-white/[0.05] px-3 py-1.5 text-[13px] ring-1 ring-line"}>
              {k}
            </button>
          ))}
        </div>
      )}
      <Field label="Lift / metric">
        <input className={inputCls} value={lift} onChange={(e) => setLift(e.target.value)} placeholder="Back Squat, 5k run…" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Value (${state.settings.units})`}>
          <input type="number" inputMode="decimal" className={inputCls} value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
        <Field label="Reps">
          <input type="number" inputMode="numeric" className={inputCls} value={reps} onChange={(e) => setReps(e.target.value)} />
        </Field>
      </div>
      <PrimaryButton
        disabled={!lift.trim() || !value}
        onClick={() => {
          dispatch({ type: "lift/add", lift: { date: today, lift: lift.trim(), value: Number(value), reps: Math.max(1, Number(reps) || 1), unit: state.settings.units } });
          setValue("");
          onClose();
        }}
      >
        Save PR
      </PrimaryButton>
    </Sheet>
  );
}
