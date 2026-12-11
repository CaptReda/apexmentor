"use client";

import { Check, ClipboardCopy, Mic, RefreshCw, Share2, Sparkles } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Card, Delta, PageHeader, Pill, PrimaryButton, Ring, SectionHeader, StatusBadge } from "@/components/ui";
import { auditToMarkdown, buildWeeklyAudit } from "@/lib/audit";
import { addDays, fmtShort, weekStart } from "@/lib/dates";
import { FLOOR_LABEL } from "@/lib/pace";
import { useStore } from "@/lib/store";

export default function AuditPage() {
  const { state, today, dispatch } = useStore();
  const [offset, setOffset] = useState(0);
  const [generatedAt, setGeneratedAt] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const ws = addDays(weekStart(today), -7 * offset);
  const audit = useMemo(() => buildWeeklyAudit(state, today, ws), [state, today, ws]);
  const md = useMemo(() => auditToMarkdown(audit, state.settings.displayName), [audit, state.settings.displayName]);
  const scoreColor = audit.score >= 80 ? "var(--color-on)" : audit.score >= 60 ? "var(--color-watch)" : "var(--color-off)";

  const generate = () => {
    dispatch({ type: "snapshot/take", date: today });
    setGeneratedAt(Date.now());
    setCopied(false);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(md);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = md;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  const share = async () => {
    if (navigator.share) await navigator.share({ title: "APEX Weekly Audit", text: md }).catch(() => undefined);
    else await copy();
  };

  return (
    <div>
      <PageHeader eyebrow="Weekly mentor audit" title="Audit" />

      <div className="scroll-x -mx-4 mb-4 flex gap-2 px-4">
        {[0, 1, 2, 3].map((o) => (
          <Pill
            key={o}
            active={offset === o}
            onClick={() => {
              setOffset(o);
              setGeneratedAt(null);
            }}
          >
            {o === 0 ? "This week" : o === 1 ? "Last week" : `${fmtShort(addDays(weekStart(today), -7 * o))}`}
          </Pill>
        ))}
      </div>

      {!generatedAt ? (
        <Card className="animate-rise p-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.06] ring-1 ring-line">
            <Sparkles size={19} className="text-accent" />
          </div>
          <h2 className="mt-4 text-[20px] font-semibold tracking-[-0.015em]">
            Week of {fmtShort(audit.weekStart)} – {fmtShort(audit.weekEnd)}
          </h2>
          <p className="mt-1.5 text-[13.5px] leading-relaxed text-mute">
            Wins, missed floors, pace deltas vs your April, September and December deadlines, and next week&apos;s focus — ready to paste into any AI coaching chat.
          </p>
          <PrimaryButton className="mt-5" onClick={generate}>
            Generate Weekly Audit
          </PrimaryButton>
        </Card>
      ) : (
        <div key={generatedAt} className="animate-rise">
          <Card className="p-5">
            <div className="flex items-center gap-4">
              <Ring value={audit.score} size={92} stroke={8} color={scoreColor}>
                <div className="text-center">
                  <div className="num text-[24px] font-semibold leading-none">{audit.grade}</div>
                  <div className="num mt-0.5 text-[10.5px] text-mute">{audit.score}/100</div>
                </div>
              </Ring>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-dim">
                  {fmtShort(audit.weekStart)} – {fmtShort(audit.weekEnd)}
                  {audit.isCurrent ? " · to date" : ""}
                </div>
                <div className="mt-1 text-[16px] font-semibold leading-snug tracking-[-0.01em]">{audit.verdict}</div>
                <div className="mt-1 text-[12px] text-mute">
                  {audit.mode === "heavy" ? "Heavy Clinical Shift Week" : "Standard Week"} · {audit.rotation}
                </div>
              </div>
            </div>
            <div className="mt-5 flex gap-2">
              <PrimaryButton onClick={copy} className="flex-1">
                {copied ? <Check size={17} /> : <ClipboardCopy size={17} />} {copied ? "Copied" : "Copy report"}
              </PrimaryButton>
              <button onClick={share} aria-label="Share" className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.05] ring-1 ring-line active:scale-95">
                <Share2 size={17} />
              </button>
              <button onClick={generate} aria-label="Regenerate" className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.05] ring-1 ring-line active:scale-95">
                <RefreshCw size={17} />
              </button>
            </div>
          </Card>

          <SectionHeader title="Weekly floors" />
          <Card className="divide-y divide-line px-4">
            {audit.floors.map((f) => (
              <div key={f.key} className="flex items-center justify-between py-3 text-[13.5px]">
                <span className="flex items-center gap-2.5">
                  <span className={f.met ? "text-on" : audit.isCurrent ? "text-watch" : "text-off"}>{f.met ? "✓" : audit.isCurrent ? "…" : "✕"}</span>
                  {FLOOR_LABEL[f.key].label}
                </span>
                <span className="num text-mute">
                  <span className="font-semibold text-fg">{f.actual}</span> / {f.floor} {FLOOR_LABEL[f.key].unit}
                </span>
              </div>
            ))}
          </Card>

          <SectionHeader title="Pace deltas" />
          <Card className="divide-y divide-line px-4">
            {audit.pace.map((p) => (
              <div key={p.goalId} className="py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[13.5px] font-medium">{p.title}</span>
                  <StatusBadge status={p.status} />
                </div>
                <div className="num mt-1 flex items-center gap-3 text-[12px] text-mute">
                  <span>
                    <span className="font-semibold text-fg">{p.end.toFixed(1)}%</span> vs {p.expected.toFixed(1)}%
                  </span>
                  <span>
                    pace <Delta value={p.delta} />
                  </span>
                  <span>
                    week <Delta value={p.change} />
                  </span>
                </div>
              </div>
            ))}
          </Card>

          <SectionHeader title={`Wins · ${audit.wins.length}`} />
          <Card className="px-4 py-2">
            {audit.wins.length ? (
              <ul>
                {audit.wins.map((w, i) => (
                  <li key={i} className="flex gap-2 py-1.5 text-[13px]">
                    <span className="text-on">+</span>
                    {w}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="py-2 text-[13px] text-dim">No wins logged this week.</div>
            )}
          </Card>

          <SectionHeader title={`Missed / setbacks · ${audit.setbacks.length}`} />
          <Card className="px-4 py-2">
            {audit.setbacks.length ? (
              <ul>
                {audit.setbacks.map((w, i) => (
                  <li key={i} className="flex gap-2 py-1.5 text-[13px]">
                    <span className="text-off">−</span>
                    {w}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="py-2 text-[13px] text-dim">{audit.isCurrent ? "Week in progress — misses are judged on Sunday." : "Clean week."}</div>
            )}
          </Card>

          <SectionHeader title="Next week's focus" />
          <Card className="p-4">
            <ol className="space-y-2.5">
              {audit.nextFocus.map((f, i) => (
                <li key={i} className="flex gap-3 text-[14px]">
                  <span className="num flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-accent-ink">{i + 1}</span>
                  {f}
                </li>
              ))}
            </ol>
            <Link href="/mentor" className="mt-4 flex h-11 items-center justify-center gap-2 rounded-2xl bg-white/[0.05] text-[13.5px] font-semibold ring-1 ring-line active:scale-[0.98]">
              <Mic size={15} /> Review this audit with your mentor
            </Link>
          </Card>

          <SectionHeader title="Export preview" />
          <pre className="card overflow-x-auto whitespace-pre-wrap p-4 font-mono text-[11.5px] leading-relaxed text-mute">{md}</pre>
        </div>
      )}
    </div>
  );
}
