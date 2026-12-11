"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer } from "recharts";
import { PILLAR_META, type GoalEval } from "@/lib/pace";
import type { GoalKind } from "@/lib/types";
import { Delta, EmptyState, Ring, Segmented, StatusBadge, STATUS_COLOR } from "./ui";

export const TAB_FOR_KIND: Record<GoalKind, string> = {
  peds: "/trackers?tab=peds",
  step1_read: "/trackers?tab=step1",
  step1_exam: "/trackers?tab=step1",
  body: "/trackers?tab=body",
  spanish: "/trackers?tab=spanish",
  cv: "/trackers?tab=cv",
  custom: "/settings#goals",
};

export function PillarGrid({ evals }: { evals: GoalEval[] }) {
  const router = useRouter();
  const [view, setView] = useState<"rings" | "radar">("rings");
  if (!evals.length)
    return (
      <EmptyState>
        Your goals show up here with live pace: progress vs where you need to be by today. Tap the mic and tell APEX your goals, or add them in Settings.
      </EmptyState>
    );
  return (
    <div>
      <div className="mb-3 flex items-center justify-between px-1">
        <div className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-dim">Pillar Radar · {evals.length} goals</div>
        <Segmented
          size="sm"
          value={view}
          onChange={setView}
          options={[
            { value: "rings", label: "Rings" },
            { value: "radar", label: "Radar" },
          ]}
        />
      </div>

      {view === "radar" ? (
        <div className="card px-2 py-3">
          <div className="h-[300px] w-full">
            <ResponsiveContainer>
              <RadarChart data={evals.map((e) => ({ k: PILLAR_META[e.goal.kind].short === "Goal" ? e.goal.title.slice(0, 12) : PILLAR_META[e.goal.kind].short, actual: Math.round(e.pct), required: Math.round(e.expected) }))} outerRadius="72%">
                <PolarGrid stroke="rgba(255,255,255,0.08)" />
                <PolarAngleAxis dataKey="k" tick={{ fill: "#9a99a3", fontSize: 11 }} />
                <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                <Radar name="Required pace" dataKey="required" stroke="#9a99a3" strokeDasharray="4 4" fill="transparent" />
                <Radar name="Actual" dataKey="actual" stroke="#ece6d6" fill="#ece6d6" fillOpacity={0.18} strokeWidth={2} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex justify-center gap-5 pb-1 text-[11px] text-mute">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-accent" /> Actual
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-[2px] w-3 border-t border-dashed border-mute" /> Required pace
            </span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {evals.map((e, i) => {
            const meta = PILLAR_META[e.goal.kind];
            return (
              <button
                key={e.goal.id}
                onClick={() => router.push(TAB_FOR_KIND[e.goal.kind])}
                className="card animate-rise flex flex-col p-3.5 text-left transition active:scale-[0.98]"
                style={{ animationDelay: `${i * 40}ms`, borderRadius: 20 }}
              >
                <div className="flex items-start justify-between">
                  <Ring value={e.pct} marker={e.expected} size={54} stroke={5} color={meta.color}>
                    <span className="num text-[13px] font-semibold">{Math.round(e.pct)}</span>
                  </Ring>
                  <div className="flex flex-col items-end gap-1">
                    <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[e.status], boxShadow: `0 0 10px ${STATUS_COLOR[e.status]}` }} />
                    <Delta value={e.delta} />
                  </div>
                </div>
                <div className="mt-2.5 line-clamp-1 text-[13.5px] font-semibold tracking-[-0.01em]">{e.goal.kind === "custom" ? e.goal.title : meta.short}</div>
                <div className="mt-0.5 text-[10.5px] text-dim">{e.goal.horizon}</div>
                <StatusBadge status={e.status} className="mt-2 self-start" />
                <div className="mt-2 line-clamp-2 text-[11.5px] leading-snug text-mute">→ {e.nextAction}</div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
