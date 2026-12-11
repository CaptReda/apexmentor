"use client";

import { ChevronRight, Plus, Target, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { fmtShort } from "@/lib/dates";
import { PILLAR_META, evaluateGoals, latestNbme } from "@/lib/pace";
import { useStore } from "@/lib/store";
import { STUDY_STATUSES, STUDY_STATUS_LABEL, type StudyItem, type StudyStatus, type StudyTrack } from "@/lib/types";
import { Bar, Card, Delta, EmptyState, Field, GhostButton, PrimaryButton, Ring, SectionHeader, Segmented, Sheet, StatusBadge, inputCls } from "./ui";

export const STUDY_COLOR: Record<StudyStatus, string> = {
  not_started: "#5f5e68",
  first_read: "#8fb7ff",
  reviewed: "#c4b5fd",
  mastered: "#3ddc97",
};

const SHORT: Record<StudyStatus, string> = { not_started: "Not started", first_read: "First read", reviewed: "Reviewed", mastered: "Mastered" };

export function StudyTracker({ track }: { track: StudyTrack }) {
  const { state, today, dispatch } = useStore();
  const [editing, setEditing] = useState<StudyItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [qSheet, setQSheet] = useState(false);
  const [nbmeSheet, setNbmeSheet] = useState(false);

  const items = useMemo(() => state.studyItems.filter((i) => i.track === track).sort((a, b) => a.sortOrder - b.sortOrder), [state.studyItems, track]);
  const evals = useMemo(() => evaluateGoals(state, today), [state, today]);
  const main = evals.find((e) => e.goal.kind === (track === "step1" ? "step1_read" : "peds"));
  const exam = track === "step1" ? evals.find((e) => e.goal.kind === "step1_exam") : undefined;
  const counts = STUDY_STATUSES.map((s) => ({ s, n: items.filter((i) => i.status === s).length }));
  const p = state.settings.examPrep;
  const qDone = track === "step1" ? p.step1QbankDone : p.pedsQDone;
  const qTotal = track === "step1" ? p.step1QbankTotal : p.pedsQTotal;
  const qPct = track === "step1" ? p.step1CorrectPct : p.pedsCorrectPct;
  const nb = latestNbme(state);

  const advance = (i: StudyItem) => {
    const idx = STUDY_STATUSES.indexOf(i.status);
    if (idx < STUDY_STATUSES.length - 1) dispatch({ type: "study/setStatus", id: i.id, status: STUDY_STATUSES[idx + 1] });
  };

  return (
    <div>
      {main && (
        <Card className="p-4">
          <div className="flex items-center gap-4">
            <Ring value={main.pct} marker={main.expected} size={84} stroke={7} color={PILLAR_META[main.goal.kind].color}>
              <div className="text-center">
                <div className="num text-[20px] font-semibold leading-none">{Math.round(main.pct)}%</div>
              </div>
            </Ring>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold tracking-[-0.01em]">{main.goal.title}</div>
              <div className="mt-1 flex items-center gap-2">
                <StatusBadge status={main.status} />
                <Delta value={main.delta} />
              </div>
              <div className="mt-1.5 text-[12px] text-mute">
                Required today: <span className="num text-fg">{main.expected.toFixed(1)}%</span> · {main.daysLeft} days left
              </div>
              <div className="mt-0.5 text-[11.5px] text-dim">{main.rateNote}</div>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-4 gap-1.5">
            {counts.map(({ s, n }) => (
              <div key={s} className="rounded-xl bg-white/[0.035] px-2 py-2 text-center ring-1 ring-line">
                <div className="num text-[17px] font-semibold" style={{ color: STUDY_COLOR[s] }}>
                  {n}
                </div>
                <div className="text-[10px] text-dim">{SHORT[s]}</div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="mt-3 grid grid-cols-1 gap-3">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[14px] font-semibold">{track === "step1" ? "Step 1 Qbank" : "Peds question blocks"}</div>
              <div className="num mt-0.5 text-[12px] text-mute">
                {qDone.toLocaleString()} / {qTotal.toLocaleString()} · {qPct}% correct
              </div>
            </div>
            <button onClick={() => setQSheet(true)} className="flex h-9 items-center gap-1 rounded-full bg-accent px-3.5 text-[12.5px] font-semibold text-accent-ink active:scale-95">
              <Plus size={14} /> Log block
            </button>
          </div>
          <div className="mt-3">
            <Bar value={qTotal ? (qDone / qTotal) * 100 : 0} color={track === "step1" ? PILLAR_META.step1_exam.color : PILLAR_META.peds.color} />
          </div>
        </Card>

        {exam && (
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2 text-[14px] font-semibold">
                  <Target size={15} className="text-accent" /> Exam readiness
                </div>
                <div className="mt-0.5 text-[12px] text-mute">
                  {Math.round(exam.pct)}% vs {Math.round(exam.expected)}% required · {exam.goal.horizon}
                </div>
              </div>
              <StatusBadge status={exam.status} />
            </div>
            <div className="mt-3 flex items-center justify-between rounded-xl bg-white/[0.035] px-3 py-2.5 ring-1 ring-line">
              <div className="text-[12.5px]">
                <span className="text-mute">Latest NBME: </span>
                {nb ? (
                  <span className="num font-semibold">
                    {nb.name} · {nb.score}
                  </span>
                ) : (
                  <span className="text-dim">none yet</span>
                )}
                <span className="text-dim"> · target {p.nbmeTarget}</span>
              </div>
              <button onClick={() => setNbmeSheet(true)} className="text-[12px] font-semibold text-accent">
                + Add
              </button>
            </div>
            {state.nbme.length > 1 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[...state.nbme]
                  .sort((a, b) => (a.date < b.date ? -1 : 1))
                  .map((n) => (
                    <span key={n.id} className="num rounded-full bg-white/[0.04] px-2.5 py-1 text-[11px] text-mute ring-1 ring-line">
                      {fmtShort(n.date)} · {n.score}
                    </span>
                  ))}
              </div>
            )}
          </Card>
        )}
      </div>

      <SectionHeader
        title={track === "step1" ? `Systems & disciplines · ${items.length}` : `Core modules · ${items.length}`}
        right={
          <button onClick={() => setAdding(true)} className="flex items-center gap-1 text-[12px] font-semibold text-accent">
            <Plus size={13} /> Add
          </button>
        }
      />
      {items.length === 0 ? (
        <EmptyState>No items yet.</EmptyState>
      ) : (
        <ul className="card divide-y divide-line">
          {items.map((i) => {
            const pct = i.status === "not_started" ? i.firstReadPct : 100;
            return (
              <li key={i.id} className="flex items-center gap-3 px-4 py-3">
                <button onClick={() => setEditing(i)} className="min-w-0 flex-1 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[14px] font-medium">{i.name}</span>
                    <span className="shrink-0 text-[11px] font-semibold" style={{ color: STUDY_COLOR[i.status] }}>
                      {i.status === "not_started" && i.firstReadPct > 0 ? `${i.firstReadPct}% read` : SHORT[i.status]}
                    </span>
                  </div>
                  <div className="mt-2 flex gap-1">
                    {STUDY_STATUSES.slice(1).map((s, idx) => {
                      const reached = STUDY_STATUSES.indexOf(i.status) >= idx + 1;
                      const partial = idx === 0 && i.status === "not_started" ? pct : reached ? 100 : 0;
                      return (
                        <div key={s} className="h-[5px] flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                          <div className="h-full rounded-full" style={{ width: `${partial}%`, background: STUDY_COLOR[s] }} />
                        </div>
                      );
                    })}
                  </div>
                </button>
                <button
                  aria-label={`Advance ${i.name}`}
                  disabled={i.status === "mastered"}
                  onClick={() => advance(i)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-mute ring-1 ring-line transition active:scale-90 active:bg-accent active:text-accent-ink disabled:opacity-30"
                >
                  <ChevronRight size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-2 px-1 text-[11px] text-dim">Tap a row to edit. › advances Not Started → First Read → Reviewed → Mastered.</p>

      <ItemSheet item={editing} onClose={() => setEditing(null)} />
      <AddItemSheet open={adding} track={track} onClose={() => setAdding(false)} />
      <QuestionSheet open={qSheet} track={track} onClose={() => setQSheet(false)} />
      <NbmeSheet open={nbmeSheet} onClose={() => setNbmeSheet(false)} />
    </div>
  );
}

function ItemSheet({ item, onClose }: { item: StudyItem | null; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const live = item ? state.studyItems.find((i) => i.id === item.id) : null;
  if (!live) return null;
  return (
    <Sheet open onClose={onClose} title={live.name}>
      <Field label="Status">
        <Segmented<StudyStatus>
          size="sm"
          value={live.status}
          onChange={(s) => dispatch({ type: "study/setStatus", id: live.id, status: s })}
          options={STUDY_STATUSES.map((s) => ({ value: s, label: SHORT[s] }))}
        />
      </Field>
      {live.status === "not_started" && (
        <Field label={`First-read progress · ${live.firstReadPct}%`} hint="Hitting 100% auto-promotes to First Read.">
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={live.firstReadPct}
            onChange={(e) => dispatch({ type: "study/setPct", id: live.id, pct: Number(e.target.value) })}
            className="w-full"
          />
        </Field>
      )}
      <div className="mt-2 flex gap-2">
        <GhostButton
          danger
          onClick={() => {
            if (confirm(`Remove ${live.name}?`)) {
              dispatch({ type: "study/remove", id: live.id });
              onClose();
            }
          }}
        >
          <Trash2 size={15} /> Remove
        </GhostButton>
        <PrimaryButton onClick={onClose} className="flex-1">
          Done — {STUDY_STATUS_LABEL[live.status]}
        </PrimaryButton>
      </div>
    </Sheet>
  );
}

function AddItemSheet({ open, track, onClose }: { open: boolean; track: StudyTrack; onClose: () => void }) {
  const { dispatch } = useStore();
  const [name, setName] = useState("");
  return (
    <Sheet open={open} onClose={onClose} title={track === "step1" ? "Add Step 1 subject" : "Add Peds module"}>
      <Field label="Name">
        <input autoFocus className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder={track === "step1" ? "e.g. Genetics" : "e.g. Dermatology"} />
      </Field>
      <PrimaryButton
        disabled={!name.trim()}
        onClick={() => {
          dispatch({ type: "study/add", track, name });
          setName("");
          onClose();
        }}
      >
        Add
      </PrimaryButton>
    </Sheet>
  );
}

function QuestionSheet({ open, track, onClose }: { open: boolean; track: StudyTrack; onClose: () => void }) {
  const { dispatch } = useStore();
  const [q, setQ] = useState(40);
  const [pct, setPct] = useState(65);
  return (
    <Sheet open={open} onClose={onClose} title={track === "step1" ? "Log Qbank block" : "Log peds questions"}>
      <div className="mb-4 flex flex-wrap gap-2">
        {[10, 20, 40, 80].map((n) => (
          <button key={n} onClick={() => setQ(n)} className={q === n ? "rounded-full bg-accent px-3.5 py-1.5 text-[13px] font-semibold text-accent-ink" : "rounded-full bg-white/[0.05] px-3.5 py-1.5 text-[13px] ring-1 ring-line"}>
            {n} Qs
          </button>
        ))}
      </div>
      <Field label="Questions">
        <input type="number" inputMode="numeric" className={inputCls} value={q} onChange={(e) => setQ(Number(e.target.value))} />
      </Field>
      <Field label={`Percent correct · ${pct}%`}>
        <input type="range" min={0} max={100} value={pct} onChange={(e) => setPct(Number(e.target.value))} className="w-full" />
      </Field>
      <PrimaryButton
        disabled={!q || q < 1}
        onClick={() => {
          dispatch({ type: "prep/addQuestions", track, questions: q, correctPct: pct });
          onClose();
        }}
      >
        Log {q} questions
      </PrimaryButton>
    </Sheet>
  );
}

function NbmeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { today, dispatch } = useStore();
  const [name, setName] = useState("NBME ");
  const [score, setScore] = useState("");
  const [date, setDate] = useState(today);
  return (
    <Sheet open={open} onClose={onClose} title="Add self-assessment">
      <Field label="Assessment">
        <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="NBME 31, UWSA 1, Free 120…" />
      </Field>
      <Field label="Score">
        <input type="number" inputMode="numeric" className={inputCls} value={score} onChange={(e) => setScore(e.target.value)} placeholder="e.g. 212" />
      </Field>
      <Field label="Date">
        <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <PrimaryButton
        disabled={!name.trim() || !score}
        onClick={() => {
          dispatch({ type: "nbme/add", nbme: { name: name.trim(), score: Number(score), date } });
          setScore("");
          onClose();
        }}
      >
        Save score
      </PrimaryButton>
    </Sheet>
  );
}
