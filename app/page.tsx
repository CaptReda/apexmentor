"use client";

import { Cloud, CloudOff, Flame, HardDrive, Languages, Utensils } from "lucide-react";
import { useMemo } from "react";
import { ActivityFeed } from "@/components/ActivityFeed";
import { CheckIn } from "@/components/CheckIn";
import { Countdowns } from "@/components/Countdowns";
import { MentorBriefing } from "@/components/MentorBriefing";
import { PillarGrid } from "@/components/PillarGrid";
import { WeekLoad } from "@/components/WeekLoad";
import { Eyebrow, SectionHeader } from "@/components/ui";
import { fmtLong } from "@/lib/dates";
import { buildBriefing } from "@/lib/directive";
import { streaks } from "@/lib/pace";
import { useStore } from "@/lib/store";

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Still up" : h < 12 ? "Morning" : h < 17 ? "Afternoon" : "Evening";
}

export default function CommandCenter() {
  const { state, today, sync } = useStore();
  const briefing = useMemo(() => buildBriefing(state, today), [state, today]);
  const st = useMemo(() => streaks(state, today), [state, today]);

  const SyncIcon = sync.mode === "local" ? HardDrive : sync.status === "error" || sync.status === "offline" ? CloudOff : Cloud;

  return (
    <div>
      <header className="pt-safe flex items-start justify-between px-1 pb-4">
        <div>
          <Eyebrow className="mb-1">{fmtLong(today)}</Eyebrow>
          <h1 className="text-[28px] font-semibold leading-none tracking-[-0.02em]">
            {greeting()}
            {state.settings.displayName ? `, ${state.settings.displayName}` : ""}.
          </h1>
        </div>
        <div
          className="mt-1 flex items-center gap-1.5 rounded-full bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-mute ring-1 ring-line"
          title={sync.error ?? undefined}
        >
          <SyncIcon size={13} className={sync.status === "error" ? "text-off" : sync.status === "saving" ? "text-watch" : "text-mute"} />
          {sync.mode === "local" ? "Local" : sync.status === "saving" ? "Syncing" : sync.status === "idle" ? "Synced" : "Retrying"}
        </div>
      </header>

      <Countdowns />

      <div className="mt-4">
        <MentorBriefing briefing={briefing} />
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <Streak icon={<Languages size={14} />} value={st.spanish} label="Spanish streak" unit="d" />
        <Streak icon={<Utensils size={14} />} value={st.nutrition} label="Nutrition" unit="d" />
        <Streak icon={<Flame size={14} />} value={st.workoutWeeks} label="Training floor" unit="wk" />
      </div>

      <SectionHeader title="Pace engine" />
      <PillarGrid evals={briefing.evals} />

      <SectionHeader title="Today" />
      <CheckIn />

      <SectionHeader title="This week · Minimum viable floors" />
      <WeekLoad floors={briefing.floors} heavy={briefing.heavyWeek} />

      <SectionHeader title="Activity log" />
      <ActivityFeed />
    </div>
  );
}

function Streak({ icon, value, label, unit }: { icon: React.ReactNode; value: number; label: string; unit: string }) {
  return (
    <div className="card px-3 py-2.5" style={{ borderRadius: 16 }}>
      <div className="flex items-center gap-1.5 text-accent">{icon}</div>
      <div className="num mt-1 text-[20px] font-semibold leading-none tracking-[-0.02em]">
        {value}
        <span className="ml-0.5 text-[11px] font-normal text-mute">{unit}</span>
      </div>
      <div className="mt-1 truncate text-[10.5px] text-dim">{label}</div>
    </div>
  );
}
