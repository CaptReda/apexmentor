"use client";

import { Flame, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { weekStart, weekdayShort } from "@/lib/dates";
import { FLOOR_LABEL, type FloorCheck } from "@/lib/pace";
import { useStore } from "@/lib/store";
import type { WeekMode } from "@/lib/types";
import { Bar, Field, PrimaryButton, Segmented, Sheet, inputCls } from "./ui";

const ROTATIONS = ["Pediatrics", "Emergency Medicine", "OB/GYN", "Internal Medicine", "Surgery", "Psychiatry", "Family Medicine", "Neurology"];

export function WeekLoad({ floors, heavy }: { floors: FloorCheck[]; heavy: boolean }) {
  const { state, today, dispatch } = useStore();
  const [edit, setEdit] = useState(false);
  const [rotation, setRotation] = useState(state.settings.rotation);
  const ws = weekStart(today);

  const setMode = (mode: WeekMode) => dispatch({ type: "settings/weekMode", weekStart: ws, mode });

  return (
    <section className="card p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[15px] font-semibold tracking-[-0.01em]">
            {heavy ? <Flame size={15} className="text-watch" /> : <ShieldCheck size={15} className="text-on" />}
            {heavy ? "Heavy Clinical Shift Week" : "Standard Week"}
          </div>
          <button onClick={() => setEdit(true)} className="mt-0.5 truncate text-[12px] text-mute underline decoration-dim underline-offset-2">
            Rotation: {state.settings.rotation}
          </button>
        </div>
        <Segmented<WeekMode>
          size="sm"
          className="w-[150px] shrink-0"
          value={heavy ? "heavy" : "standard"}
          onChange={setMode}
          options={[
            { value: "standard", label: "Standard" },
            { value: "heavy", label: "Heavy" },
          ]}
        />
      </div>

      <div className="mt-4 space-y-3.5">
        {!floors.length && (
          <p className="text-[12.5px] leading-relaxed text-mute">
            No weekly minimums set. Tell APEX what you&apos;ll commit to each week (study blocks, workouts, Spanish minutes, nutrition days) or set them in Settings.
          </p>
        )}
        {floors.map((f) => {
          const meta = FLOOR_LABEL[f.key];
          const pct = f.floor ? (f.actual / f.floor) * 100 : 100;
          const marker = f.floor ? (f.proRated / f.floor) * 100 : undefined;
          const color = f.met ? "var(--color-on)" : f.behind ? "var(--color-off)" : "var(--color-accent)";
          return (
            <div key={f.key}>
              <div className="mb-1.5 flex items-baseline justify-between">
                <span className="text-[12.5px] text-fg/90">{meta.label}</span>
                <span className="num text-[12.5px]">
                  <span className="font-semibold" style={{ color: f.met ? "var(--color-on)" : undefined }}>
                    {f.actual}
                  </span>
                  <span className="text-dim"> / {f.floor} {meta.unit}</span>
                </span>
              </div>
              <Bar value={pct} marker={f.met ? undefined : marker} color={color} />
            </div>
          );
        })}
      </div>
      <div className="mt-3 text-[11px] text-dim">Tick = where you should be by {weekdayShort(today)}. Heavy weeks lower floors so streaks survive.</div>

      <Sheet open={edit} onClose={() => setEdit(false)} title="Current rotation">
        <div className="mb-4 flex flex-wrap gap-2">
          {ROTATIONS.map((r) => (
            <button
              key={r}
              onClick={() => setRotation(r)}
              className={rotation === r ? "rounded-full bg-accent px-3 py-1.5 text-[13px] font-medium text-accent-ink" : "rounded-full bg-white/[0.05] px-3 py-1.5 text-[13px] ring-1 ring-line"}
            >
              {r}
            </button>
          ))}
        </div>
        <Field label="Or type it">
          <input className={inputCls} value={rotation} onChange={(e) => setRotation(e.target.value)} />
        </Field>
        <PrimaryButton
          onClick={() => {
            dispatch({ type: "settings/update", patch: { rotation: rotation.trim() || state.settings.rotation } });
            setEdit(false);
          }}
        >
          Save rotation
        </PrimaryButton>
      </Sheet>
    </section>
  );
}
