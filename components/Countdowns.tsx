"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { horizonsFromGoals } from "@/lib/horizons";
import { useStore } from "@/lib/store";

function parts(targetISO: string, now: number) {
  const [y, m, d] = targetISO.split("-").map(Number);
  const target = new Date(y, m - 1, d).getTime(); // local midnight
  const ms = Math.max(0, target - now);
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  const mins = Math.floor((ms % 3_600_000) / 60_000);
  return { days, hours, mins, weeks: (ms / 604_800_000).toFixed(1) };
}

export function Countdowns() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(iv);
  }, []);
  const { state, today } = useStore();
  const horizons = useMemo(() => horizonsFromGoals(state.goals, today), [state.goals, today]);
  if (!horizons.length)
    return (
      <Link href="/settings#goals" className="card block px-4 py-3.5 text-[13px] text-mute" style={{ borderRadius: 18 }}>
        <span className="font-medium text-fg">No deadlines yet.</span> Add a goal, or tap the mic and tell APEX what you&apos;re working toward.
      </Link>
    );
  return (
    <div className="scroll-x -mx-4 flex gap-2.5 px-4 pb-1">
      {horizons.map((h, i) => {
        const p = parts(h.date, now);
        return (
          <div key={h.id} className="card min-w-[150px] flex-1 px-3.5 py-3" style={{ borderRadius: 18 }}>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-dim">{h.tag.split(" · ")[0]}</span>
              <span className="text-[10.5px] text-mute">{h.short}</span>
            </div>
            <div className="num mt-1.5 flex items-baseline gap-1">
              <span className="text-[26px] font-semibold leading-none tracking-[-0.03em]" style={{ color: i === 0 ? "var(--color-accent)" : undefined }}>
                {p.days}
              </span>
              <span className="text-[12px] text-mute">d</span>
              <span className="ml-1 text-[14px] font-medium text-fg/80">{String(p.hours).padStart(2, "0")}</span>
              <span className="text-[11px] text-mute">h</span>
              <span className="ml-0.5 text-[14px] font-medium text-fg/60">{String(p.mins).padStart(2, "0")}</span>
              <span className="text-[11px] text-mute">m</span>
            </div>
            <div className="mt-1 truncate text-[11px] text-dim">{h.tag.split(" · ")[1]} · {p.weeks} wk</div>
          </div>
        );
      })}
    </div>
  );
}
