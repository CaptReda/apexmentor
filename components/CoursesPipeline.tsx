"use client";

import { CalendarClock, GraduationCap, Plus, Star, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { daysBetween, fmtShort } from "@/lib/dates";
import { PILLAR_META, evaluateGoals } from "@/lib/pace";
import { useStore } from "@/lib/store";
import { COURSE_STATUS_LABEL, type Course, type CourseCategory, type CourseStatus } from "@/lib/types";
import { Bar, Card, Delta, EmptyState, Field, GhostButton, PrimaryButton, Segmented, Sheet, StatusBadge, cx, inputCls } from "./ui";

const COLS: CourseStatus[] = ["planned", "in_progress", "completed"];
const COL_COLOR: Record<CourseStatus, string> = { planned: "#9a99a3", in_progress: "#f5b544", completed: "#3ddc97" };

export function CoursesPipeline() {
  const { state, today } = useStore();
  const [filter, setFilter] = useState<"all" | CourseCategory>("all");
  const [view, setView] = useState<"board" | "list">("board");
  const [editing, setEditing] = useState<Course | null>(null);
  const [adding, setAdding] = useState(false);
  const ev = useMemo(() => evaluateGoals(state, today).find((e) => e.goal.kind === "cv"), [state, today]);
  const courses = state.courses.filter((c) => filter === "all" || c.category === filter);
  const sorted = [...courses].sort((a, b) => ((a.deadline ?? "9999") < (b.deadline ?? "9999") ? -1 : 1));
  const mand = state.courses.filter((c) => c.category === "mandatory");
  const cv = state.courses.filter((c) => c.category === "cv");
  const pct = (xs: Course[]) => (xs.length ? (xs.filter((c) => c.status === "completed").length / xs.length) * 100 : 0);

  return (
    <div>
      {ev && (
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <div className="text-[15px] font-semibold">CV & Required Courses</div>
            <div className="flex items-center gap-2">
              <Delta value={ev.delta} />
              <StatusBadge status={ev.status} />
            </div>
          </div>
          <div className="mt-4 space-y-3">
            <Split icon={<GraduationCap size={14} />} label="Mandatory (graduation)" xs={mand} pct={pct(mand)} />
            <Split icon={<Star size={14} />} label="CV boosters" xs={cv} pct={pct(cv)} />
          </div>
          <div className="mt-3 text-[11.5px] text-dim">{ev.rateNote}</div>
        </Card>
      )}

      <div className="mb-3 mt-5 flex items-center gap-2">
        <Segmented
          size="sm"
          className="flex-1"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All" },
            { value: "mandatory", label: "Mandatory" },
            { value: "cv", label: "CV Boosters" },
          ]}
        />
        <Segmented
          size="sm"
          value={view}
          onChange={setView}
          options={[
            { value: "board", label: "Board" },
            { value: "list", label: "List" },
          ]}
        />
      </div>

      {courses.length === 0 ? (
        <EmptyState>No courses in this view.</EmptyState>
      ) : view === "board" ? (
        <div className="scroll-x -mx-4 flex snap-x snap-mandatory gap-3 px-4 pb-2">
          {COLS.map((col) => {
            const items = sorted.filter((c) => c.status === col);
            return (
              <div key={col} className="w-[78%] shrink-0 snap-start">
                <div className="mb-2 flex items-center gap-2 px-1">
                  <span className="h-2 w-2 rounded-full" style={{ background: COL_COLOR[col] }} />
                  <span className="text-[12px] font-semibold">{COURSE_STATUS_LABEL[col]}</span>
                  <span className="num text-[11px] text-dim">{items.length}</span>
                </div>
                <div className="space-y-2">
                  {items.map((c) => (
                    <CourseCard key={c.id} c={c} today={today} onClick={() => setEditing(c)} />
                  ))}
                  {items.length === 0 && <div className="rounded-2xl border border-dashed border-line px-3 py-6 text-center text-[12px] text-dim">Empty</div>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2">
          {sorted.map((c) => (
            <CourseCard key={c.id} c={c} today={today} onClick={() => setEditing(c)} showStatus />
          ))}
        </div>
      )}

      <button onClick={() => setAdding(true)} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-line-2 text-[14px] font-medium text-mute active:bg-white/[0.03]">
        <Plus size={16} /> Add course or certification
      </button>

      <CourseSheet course={editing} onClose={() => setEditing(null)} />
      <CourseSheet create open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

function Split({ icon, label, xs, pct }: { icon: React.ReactNode; label: string; xs: Course[]; pct: number }) {
  return (
    <div>
      <div className="mb-1.5 flex justify-between text-[12px]">
        <span className="flex items-center gap-1.5 text-fg/90">
          <span className="text-accent">{icon}</span>
          {label}
        </span>
        <span className="num text-mute">
          <span className="font-semibold text-fg">{xs.filter((c) => c.status === "completed").length}</span>/{xs.length}
        </span>
      </div>
      <Bar value={pct} color={PILLAR_META.cv.color} />
    </div>
  );
}

function CourseCard({ c, today, onClick, showStatus }: { c: Course; today: string; onClick: () => void; showStatus?: boolean }) {
  const days = c.deadline ? daysBetween(today, c.deadline) : null;
  const overdue = days != null && days < 0 && c.status !== "completed";
  const soon = days != null && days >= 0 && days <= 30 && c.status !== "completed";
  return (
    <button onClick={onClick} className="card block w-full p-3.5 text-left transition active:scale-[0.985]" style={{ borderRadius: 18 }}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13.5px] font-medium leading-snug">{c.title}</span>
        {showStatus && (
          <span className="shrink-0 text-[10.5px] font-semibold" style={{ color: COL_COLOR[c.status] }}>
            {COURSE_STATUS_LABEL[c.status]}
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className={cx("rounded-full px-2 py-0.5 font-semibold ring-1", c.category === "mandatory" ? "text-fg ring-line-2" : "text-accent ring-accent/30")}>
          {c.category === "mandatory" ? "Mandatory" : "CV Booster"}
        </span>
        {c.provider && <span className="text-dim">{c.provider}</span>}
        {c.status === "completed" && c.completedAt ? (
          <span className="ml-auto text-on">✓ {fmtShort(c.completedAt)}</span>
        ) : c.deadline ? (
          <span className={cx("ml-auto flex items-center gap-1", overdue ? "text-off" : soon ? "text-watch" : "text-dim")}>
            <CalendarClock size={11} />
            {overdue ? `${-days!}d overdue` : `${fmtShort(c.deadline)} · ${days}d`}
          </span>
        ) : null}
      </div>
    </button>
  );
}

function CourseSheet({ course, create, open, onClose }: { course?: Course | null; create?: boolean; open?: boolean; onClose: () => void }) {
  const { state, today, dispatch } = useStore();
  const live = course ? state.courses.find((c) => c.id === course.id) ?? null : null;
  const isOpen = create ? !!open : !!live;
  const [draft, setDraft] = useState<Omit<Course, "id">>({ title: "", category: "cv", status: "planned", provider: "", deadline: null, completedAt: null, notes: "" });
  const [lastId, setLastId] = useState<string | null>(null);
  if (live && live.id !== lastId) {
    setLastId(live.id);
    setDraft({ ...live });
  }
  if (!isOpen) return null;

  const save = () => {
    if (!draft.title.trim()) return;
    if (create) {
      dispatch({ type: "course/add", course: { ...draft, title: draft.title.trim(), completedAt: draft.status === "completed" ? today : null } });
      setDraft({ title: "", category: "cv", status: "planned", provider: "", deadline: null, completedAt: null, notes: "" });
    } else if (live) {
      dispatch({ type: "course/update", id: live.id, patch: { ...draft, title: draft.title.trim() } });
    }
    setLastId(null);
    onClose();
  };

  return (
    <Sheet open onClose={() => { setLastId(null); onClose(); }} title={create ? "New course" : "Edit course"}>
      <Field label="Title">
        <input className={inputCls} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="e.g. ACLS" />
      </Field>
      <Field label="Type">
        <Segmented<CourseCategory> size="sm" value={draft.category} onChange={(v) => setDraft({ ...draft, category: v })} options={[{ value: "mandatory", label: "Mandatory" }, { value: "cv", label: "CV Booster" }]} />
      </Field>
      <Field label="Status">
        <Segmented<CourseStatus> size="sm" value={draft.status} onChange={(v) => setDraft({ ...draft, status: v })} options={COLS.map((s) => ({ value: s, label: s === "completed" ? "Completed" : COURSE_STATUS_LABEL[s] }))} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Deadline">
          <input type="date" className={inputCls} value={draft.deadline ?? ""} onChange={(e) => setDraft({ ...draft, deadline: e.target.value || null })} />
        </Field>
        <Field label="Provider">
          <input className={inputCls} value={draft.provider} onChange={(e) => setDraft({ ...draft, provider: e.target.value })} placeholder="AHA, University…" />
        </Field>
      </div>
      <Field label="Notes">
        <input className={inputCls} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
      </Field>
      <div className="flex gap-2">
        {!create && live && (
          <GhostButton
            danger
            onClick={() => {
              if (confirm(`Delete ${live.title}?`)) {
                dispatch({ type: "course/remove", id: live.id });
                setLastId(null);
                onClose();
              }
            }}
          >
            <Trash2 size={15} />
          </GhostButton>
        )}
        <PrimaryButton className="flex-1" disabled={!draft.title.trim()} onClick={save}>
          {create ? "Add to pipeline" : "Save"}
        </PrimaryButton>
      </div>
    </Sheet>
  );
}
