"use client";

import { Beef, BookOpen, Check, Dumbbell, Languages, Undo2 } from "lucide-react";
import { useStore } from "@/lib/store";
import type { DailyCheckin, Nutrition } from "@/lib/types";
import { Segmented, Stepper, cx } from "./ui";

export function CheckIn() {
  const { state, today, dispatch } = useStore();
  const checkin = state.checkins.find((c) => c.id === today);
  const trainedToday = state.workouts.filter((w) => w.date === today);
  const checkinWorkout = trainedToday.find((w) => w.source === "checkin");
  const spanishToday = state.spanishSessions.filter((s) => s.date === today);
  const spanishMin = spanishToday.reduce((a, s) => a + s.minutes, 0);
  const lastQuick = [...spanishToday].reverse().find((s) => s.source === "checkin");
  const logged = !!checkin && (checkin.studyBlocks > 0 || checkin.nutrition != null);

  const set = (patch: Partial<Omit<DailyCheckin, "id" | "date">>) => dispatch({ type: "checkin/set", date: today, patch });

  return (
    <section id="checkin" className="card scroll-mt-6 p-4">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <div className="text-[15px] font-semibold tracking-[-0.01em]">30-Second Check-In</div>
          <div className="text-[12px] text-mute">Autosaves. Unlogged days don&apos;t count.</div>
        </div>
        <span
          className={cx(
            "flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold",
            logged ? "bg-on/15 text-on" : "bg-white/[0.05] text-dim",
          )}
        >
          {logged ? <Check size={12} /> : null}
          {logged ? "Logged" : "Pending"}
        </span>
      </div>

      <Row icon={<BookOpen size={17} />} label="Study blocks" sub="90-min deep work">
        <Stepper value={checkin?.studyBlocks ?? 0} max={12} onChange={(v) => set({ studyBlocks: v })} />
      </Row>

      <Row icon={<Dumbbell size={17} />} label="Trained today" sub={trainedToday.length ? `${trainedToday.length} session${trainedToday.length > 1 ? "s" : ""} logged` : "Strength or conditioning"}>
        <button
          onClick={() => dispatch({ type: "workout/toggleToday", date: today })}
          disabled={trainedToday.length > 0 && !checkinWorkout}
          className={cx(
            "flex h-11 min-w-[96px] items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-semibold ring-1 transition active:scale-95",
            trainedToday.length ? "bg-on/15 text-on ring-on/30" : "bg-white/[0.04] text-fg ring-line",
          )}
        >
          {trainedToday.length ? (
            <>
              <Check size={15} /> Done
            </>
          ) : (
            "Mark done"
          )}
        </button>
      </Row>

      <Row icon={<Beef size={17} />} label="Nutrition" sub={checkin?.proteinHit ? "Protein target hit" : "Plan adherence"}>
        <div className="flex flex-col items-end gap-2">
          <Segmented<Nutrition | "none">
            size="sm"
            value={checkin?.nutrition ?? "none"}
            onChange={(v) => v !== "none" && set({ nutrition: v, proteinHit: v === "on" ? true : (checkin?.proteinHit ?? false) })}
            options={[
              { value: "on", label: "On" },
              { value: "partial", label: "Partial" },
              { value: "off", label: "Off" },
            ]}
          />
          <button onClick={() => set({ proteinHit: !checkin?.proteinHit })} className={cx("text-[11.5px] font-medium", checkin?.proteinHit ? "text-on" : "text-dim")}>
            {checkin?.proteinHit ? "✓ Protein hit" : "+ Protein hit"}
          </button>
        </div>
      </Row>

      <Row icon={<Languages size={17} />} label="Spanish speaking" sub={`${spanishMin} min today`} last>
        <div className="flex items-center gap-1.5">
          {lastQuick && (
            <button aria-label="Undo last Spanish log" onClick={() => dispatch({ type: "spanish/remove", id: lastQuick.id })} className="flex h-9 w-9 items-center justify-center rounded-full text-mute ring-1 ring-line active:bg-white/10">
              <Undo2 size={14} />
            </button>
          )}
          {[10, 15, 30].map((m) => (
            <button
              key={m}
              onClick={() => dispatch({ type: "spanish/add", session: { date: today, minutes: m, type: "speaking", source: "checkin" } })}
              className="num h-9 rounded-full bg-white/[0.05] px-3 text-[12.5px] font-semibold ring-1 ring-line transition active:scale-95 active:bg-accent active:text-accent-ink"
            >
              +{m}
            </button>
          ))}
        </div>
      </Row>
    </section>
  );
}

function Row({ icon, label, sub, children, last }: { icon: React.ReactNode; label: string; sub: string; children: React.ReactNode; last?: boolean }) {
  return (
    <div className={cx("flex items-center justify-between gap-3 py-3", !last && "border-b border-line")}>
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-accent ring-1 ring-line">{icon}</span>
        <div className="min-w-0">
          <div className="text-[14px] font-medium">{label}</div>
          <div className="truncate text-[11.5px] text-dim">{sub}</div>
        </div>
      </div>
      {children}
    </div>
  );
}
