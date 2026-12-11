"use client";

import { AlertTriangle, ChevronDown, Mic, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { fmtShort, weekStart } from "@/lib/dates";
import type { Briefing } from "@/lib/directive";
import { useStore } from "@/lib/store";
import { STATUS_COLOR, StatusBadge, cx } from "./ui";

export function MentorBriefing({ briefing }: { briefing: Briefing }) {
  const { today, dispatch } = useStore();
  const [open, setOpen] = useState(false);
  const d = briefing.mentorDirective;
  const tone = STATUS_COLOR[briefing.tone];
  const priorities = d ? d.priorities : briefing.priorities.map((p) => p.text);

  return (
    <section
      className="card animate-rise relative overflow-hidden px-5 pb-5 pt-4"
      style={{ boxShadow: `inset 0 1px 0 0 color-mix(in srgb, ${tone} 35%, transparent), 0 20px 60px -30px color-mix(in srgb, ${tone} 45%, transparent)` }}
    >
      <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full blur-3xl" style={{ background: `color-mix(in srgb, ${tone} 16%, transparent)` }} />
      <div className="relative flex items-center justify-between">
        <div className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-dim">Mentor Directive · Wk of {fmtShort(weekStart(today))}</div>
        {(briefing.evals.length > 0 || briefing.floors.length > 0) && <StatusBadge status={briefing.tone} />}
      </div>

      {d && (
        <div className="relative mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/[0.05] px-2.5 py-1 text-[11px] text-mute ring-1 ring-line">
          <Sparkles size={12} className="text-accent" /> Set by your mentor on a call
        </div>
      )}
      <h2 className="relative mt-3 text-[19px] font-semibold leading-[1.28] tracking-[-0.015em]">{d ? d.headline : briefing.headline}</h2>
      {d?.note && <p className="relative mt-1.5 text-[13px] text-mute">{d.note}</p>}

      <ol className="relative mt-4 space-y-2.5">
        {priorities.map((p, i) => (
          <li key={i} className="flex gap-3">
            <span className="num mt-[1px] flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-accent text-[11.5px] font-bold text-accent-ink">{i + 1}</span>
            <span className="text-[14.5px] leading-snug text-fg/95">{p}</span>
          </li>
        ))}
      </ol>

      {briefing.callouts.length > 0 && (
        <div className="relative mt-4">
          <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between rounded-xl bg-white/[0.035] px-3 py-2.5 text-left ring-1 ring-line">
            <span className="flex items-center gap-2 text-[12.5px] font-medium text-fg/90">
              <AlertTriangle size={14} style={{ color: tone }} />
              {briefing.callouts.length} drift alert{briefing.callouts.length > 1 ? "s" : ""}
            </span>
            <ChevronDown size={16} className={cx("text-mute transition", open && "rotate-180")} />
          </button>
          {open && (
            <ul className="mt-2 space-y-1.5 px-1">
              {briefing.callouts.map((c, i) => (
                <li key={i} className="text-[12.5px] leading-relaxed text-mute">
                  — {c}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="relative mt-4 flex gap-2.5">
        <Link
          href="/mentor"
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-accent text-[15px] font-semibold text-accent-ink transition active:scale-[0.98]"
        >
          <Mic size={18} /> Call Mentor
        </Link>
        {d && (
          <button
            onClick={() => dispatch({ type: "directive/clear", weekStart: weekStart(today) })}
            className="h-12 rounded-2xl bg-white/[0.04] px-4 text-[13px] text-mute ring-1 ring-line"
          >
            Use auto
          </button>
        )}
      </div>
    </section>
  );
}
