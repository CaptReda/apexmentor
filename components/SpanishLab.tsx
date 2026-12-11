"use client";

import { Languages, Mic, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Bar as RBar, BarChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { addDays, fmtShort, weekStart, weekdayShort } from "@/lib/dates";
import { PILLAR_META, evaluateGoals, floorsFor, streaks, weekTotals } from "@/lib/pace";
import { useStore } from "@/lib/store";
import { CEFR_LADDER, type Cefr, type SpanishType } from "@/lib/types";
import { Bar, Card, Delta, EmptyState, Field, PrimaryButton, SectionHeader, Sheet, StatusBadge, cx, inputCls } from "./ui";

const CEFR_DESC: Record<Cefr, string> = {
  A1: "Survival phrases, introductions",
  A2: "Routine exchanges, simple history",
  B1: "Handles most clinical small talk",
  B2: "Fluent HPI, explains plans clearly",
  C1: "Nuanced, professional, spontaneous",
};

const TYPES: SpanishType[] = ["conversation", "tutor", "speaking", "listening", "sparring"];
const COLOR = PILLAR_META.spanish.color;

export function SpanishLab() {
  const { state, today, dispatch } = useStore();
  const [add, setAdd] = useState(false);
  const ev = useMemo(() => evaluateGoals(state, today).find((e) => e.goal.kind === "spanish"), [state, today]);
  const st = useMemo(() => streaks(state, today), [state, today]);
  const ws = weekStart(today);
  const wk = weekTotals(state, ws);
  const floor = floorsFor(state.settings, ws).spanishMinutes;
  const levelIdx = CEFR_LADDER.indexOf(state.settings.cefrLevel);

  const daily = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => {
        const d = addDays(today, i - 13);
        return { d: weekdayShort(d).slice(0, 2), date: d, min: state.spanishSessions.filter((s) => s.date === d).reduce((a, s) => a + s.minutes, 0) };
      }),
    [state.spanishSessions, today],
  );
  const log = [...state.spanishSessions].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 12);

  return (
    <div>
      <Card className="p-4">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 text-[12px] text-mute">
              <Languages size={14} style={{ color: COLOR }} /> Speaking streak
            </div>
            <div className="num mt-1 text-[44px] font-semibold leading-none tracking-[-0.04em]">
              {st.spanish}
              <span className="ml-1 text-[16px] font-normal text-dim">days</span>
            </div>
          </div>
          {ev && (
            <div className="flex flex-col items-end gap-1.5">
              <StatusBadge status={ev.status} />
              <div className="text-[11.5px] text-mute">
                {Math.round(ev.pct)}% · <Delta value={ev.delta} />
              </div>
            </div>
          )}
        </div>
        <div className="mt-4">
          <div className="mb-1.5 flex justify-between text-[12px]">
            <span className="text-fg/90">This week</span>
            <span className="num text-mute">
              <span className="font-semibold text-fg">{wk.spanishMinutes}</span> / {floor} min
            </span>
          </div>
          <Bar value={floor ? (wk.spanishMinutes / floor) * 100 : 0} color={wk.spanishMinutes >= floor ? "var(--color-on)" : COLOR} />
        </div>
        <Link
          href="/mentor?sparring=1"
          className="mt-4 flex h-11 items-center justify-center gap-2 rounded-2xl bg-white/[0.05] text-[14px] font-semibold ring-1 ring-line active:scale-[0.98]"
        >
          <Mic size={16} style={{ color: COLOR }} /> Spar with mentor in Spanish
        </Link>
      </Card>

      <SectionHeader title="CEFR milestone ladder" />
      <Card className="p-4">
        <ol className="relative space-y-1">
          {[...CEFR_LADDER].reverse().map((lvl) => {
            const idx = CEFR_LADDER.indexOf(lvl);
            const done = idx < levelIdx;
            const cur = idx === levelIdx;
            return (
              <li key={lvl}>
                <button
                  onClick={() => {
                    if (!cur && confirm(`Set your current level to ${lvl}?`)) dispatch({ type: "settings/spanishLevel", level: lvl, progress: 0 });
                  }}
                  className={cx("flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition", cur && "bg-white/[0.05] ring-1 ring-line-2")}
                >
                  <span
                    className={cx("num flex h-9 w-11 shrink-0 items-center justify-center rounded-xl text-[13px] font-bold", done ? "text-accent-ink" : cur ? "text-accent-ink" : "bg-white/[0.04] text-dim ring-1 ring-line")}
                    style={done || cur ? { background: cur ? COLOR : "rgba(249,168,212,0.45)" } : undefined}
                  >
                    {lvl === "C1" ? "C1" : lvl}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cx("block text-[13.5px] font-medium", !done && !cur && "text-mute")}>
                      {lvl === "C1" ? "C1 · Fluent" : lvl}
                      {cur && <span className="ml-2 text-[11px] font-semibold" style={{ color: COLOR }}>CURRENT</span>}
                    </span>
                    <span className="block truncate text-[11.5px] text-dim">{CEFR_DESC[lvl]}</span>
                  </span>
                  {done && <span className="text-[11px] text-on">✓</span>}
                </button>
              </li>
            );
          })}
        </ol>
        {levelIdx < CEFR_LADDER.length - 1 && (
          <div className="mt-3 border-t border-line pt-3">
            <Field label={`Progress ${state.settings.cefrLevel} → ${CEFR_LADDER[levelIdx + 1]} · ${state.settings.cefrProgress}%`} hint="Update after tutor assessments or mentor sparring.">
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={state.settings.cefrProgress}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (v >= 100) dispatch({ type: "settings/spanishLevel", level: CEFR_LADDER[levelIdx + 1], progress: 0 });
                  else dispatch({ type: "settings/spanishLevel", level: state.settings.cefrLevel, progress: v });
                }}
                className="w-full"
              />
            </Field>
          </div>
        )}
      </Card>

      <SectionHeader title="Last 14 days · minutes" />
      <Card className="px-2 pb-2 pt-4">
        <div className="h-[150px] w-full">
          <ResponsiveContainer>
            <BarChart data={daily} margin={{ top: 4, right: 8, left: 8, bottom: 0 }}>
              <XAxis dataKey="d" tick={{ fill: "#5f5e68", fontSize: 10 }} axisLine={false} tickLine={false} />
              <Tooltip
                cursor={{ fill: "rgba(255,255,255,0.04)" }}
                contentStyle={{ background: "#15151b", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, fontSize: 12 }}
                labelFormatter={(_, p) => (p?.[0]?.payload?.date ? fmtShort(p[0].payload.date) : "")}
                formatter={(v) => [`${v} min`, "Spanish"]}
              />
              <ReferenceLine y={Math.round(floor / 7)} stroke="#9a99a3" strokeDasharray="3 3" strokeOpacity={0.5} />
              <RBar dataKey="min" fill={COLOR} radius={[5, 5, 2, 2]} maxBarSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="pb-1 text-center text-[10.5px] text-dim">Dashed line = daily average needed to hit the weekly floor</div>
      </Card>

      <SectionHeader
        title="Session log"
        right={
          <button onClick={() => setAdd(true)} className="flex items-center gap-1 text-[12px] font-semibold text-accent">
            <Plus size={13} /> Log session
          </button>
        }
      />
      {log.length === 0 ? (
        <EmptyState>No sessions yet.</EmptyState>
      ) : (
        <ul className="card divide-y divide-line">
          {log.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-3">
              <span className={cx("rounded-full px-2 py-0.5 text-[10.5px] font-semibold capitalize ring-1", s.type === "conversation" || s.type === "tutor" || s.type === "sparring" ? "text-accent-ink ring-transparent" : "text-mute ring-line")} style={s.type === "conversation" || s.type === "tutor" || s.type === "sparring" ? { background: COLOR } : undefined}>
                {s.type}
              </span>
              <span className="min-w-0 flex-1">
                <span className="num text-[13.5px] font-medium">{s.minutes} min</span>
                {(s.partner || s.notes) && <span className="block truncate text-[11.5px] text-dim">{[s.partner, s.notes].filter(Boolean).join(" · ")}</span>}
              </span>
              <span className="text-[11px] text-dim">{fmtShort(s.date)}</span>
              <button aria-label="Delete session" onClick={() => dispatch({ type: "spanish/remove", id: s.id })} className="text-dim active:text-off">
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <SessionSheet open={add} onClose={() => setAdd(false)} />
    </div>
  );
}

function SessionSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { today, dispatch } = useStore();
  const [type, setType] = useState<SpanishType>("conversation");
  const [minutes, setMinutes] = useState(30);
  const [partner, setPartner] = useState("");
  const [notes, setNotes] = useState("");
  const [date, setDate] = useState(today);
  return (
    <Sheet open={open} onClose={onClose} title="Log Spanish session">
      <div className="mb-4 flex flex-wrap gap-2">
        {TYPES.map((t) => (
          <button key={t} onClick={() => setType(t)} className={type === t ? "rounded-full bg-accent px-3 py-1.5 text-[13px] font-semibold capitalize text-accent-ink" : "rounded-full bg-white/[0.05] px-3 py-1.5 text-[13px] capitalize ring-1 ring-line"}>
            {t}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Minutes">
          <input type="number" inputMode="numeric" className={inputCls} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
        </Field>
        <Field label="Date">
          <input type="date" className={inputCls} value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <Field label="Partner / tutor">
        <input className={inputCls} value={partner} onChange={(e) => setPartner(e.target.value)} placeholder="Optional" />
      </Field>
      <Field label="Notes">
        <input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Topic, weak spots…" />
      </Field>
      <PrimaryButton
        disabled={!minutes || minutes < 1}
        onClick={() => {
          dispatch({ type: "spanish/add", session: { date, minutes, type, partner: partner.trim(), notes: notes.trim() } });
          setPartner("");
          setNotes("");
          onClose();
        }}
      >
        Log {minutes} min
      </PrimaryButton>
    </Sheet>
  );
}
