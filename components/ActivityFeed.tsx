"use client";

import { Activity, AlertCircle, Cog, Mic, Trophy } from "lucide-react";
import { daysBetween, fmtShort } from "@/lib/dates";
import { useStore } from "@/lib/store";
import type { ActivityEvent } from "@/lib/types";
import { EmptyState } from "./ui";

const ICON: Record<ActivityEvent["kind"], typeof Trophy> = { win: Trophy, log: Activity, setback: AlertCircle, system: Cog };
const COLOR: Record<ActivityEvent["kind"], string> = {
  win: "var(--color-on)",
  log: "var(--color-accent)",
  setback: "var(--color-off)",
  system: "var(--color-mute)",
};

export function ActivityFeed({ limit = 6 }: { limit?: number }) {
  const { state, today } = useStore();
  const items = state.activity.slice(0, limit);
  if (!items.length) return <EmptyState>Nothing logged yet. Check in or call your mentor.</EmptyState>;
  return (
    <ul className="card divide-y divide-line px-4">
      {items.map((a) => {
        const Icon = ICON[a.kind];
        const d = daysBetween(a.date, today);
        return (
          <li key={a.id} className="flex items-center gap-3 py-3">
            <Icon size={15} style={{ color: COLOR[a.kind] }} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate text-[13px] text-fg/90">{a.text}</span>
            {a.source === "mentor" && <Mic size={12} className="shrink-0 text-accent" aria-label="Logged by mentor" />}
            <span className="shrink-0 text-[11px] text-dim">{d === 0 ? "Today" : d === 1 ? "Yesterday" : fmtShort(a.date)}</span>
          </li>
        );
      })}
    </ul>
  );
}
