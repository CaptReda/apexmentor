"use client";

import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { STATUS_LABEL } from "@/lib/pace";
import type { PaceStatus } from "@/lib/types";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export const STATUS_COLOR: Record<PaceStatus, string> = {
  on_track: "var(--color-on)",
  watch: "var(--color-watch)",
  off_track: "var(--color-off)",
  complete: "var(--color-done)",
};

export function StatusBadge({ status, className }: { status: PaceStatus; className?: string }) {
  const c = STATUS_COLOR[status];
  return (
    <span
      className={cx("inline-flex items-center gap-1.5 rounded-full px-2 py-[3px] text-[10px] font-semibold tracking-[0.08em]", className)}
      style={{ color: c, background: `color-mix(in srgb, ${c} 13%, transparent)`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${c} 28%, transparent)` }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: c, boxShadow: `0 0 8px ${c}` }} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function Ring({
  value,
  size = 64,
  stroke = 6,
  color = "var(--color-accent)",
  track = "rgb(255 255 255 / 0.07)",
  marker,
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
  /** Optional required-pace marker (0–100) drawn as a tick on the ring. */
  marker?: number;
  children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  const m = marker != null ? Math.max(0, Math.min(100, marker)) : null;
  const angle = m != null ? (m / 100) * 2 * Math.PI - Math.PI / 2 : 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="block">
        <circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: "stroke-dashoffset 700ms cubic-bezier(.2,.8,.2,1)" }}
        />
        {m != null && (
          <line
            x1={size / 2 + (r - stroke / 1.2) * Math.cos(angle)}
            y1={size / 2 + (r - stroke / 1.2) * Math.sin(angle)}
            x2={size / 2 + (r + stroke / 1.2) * Math.cos(angle)}
            y2={size / 2 + (r + stroke / 1.2) * Math.sin(angle)}
            stroke="var(--color-fg)"
            strokeWidth={1.6}
            strokeLinecap="round"
            opacity={0.75}
          />
        )}
      </svg>
      {children && <div className="absolute inset-0 flex items-center justify-center">{children}</div>}
    </div>
  );
}

export function Bar({ value, marker, color = "var(--color-accent)", h = 6 }: { value: number; marker?: number; color?: string; h?: number }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="relative w-full overflow-visible rounded-full bg-white/[0.06]" style={{ height: h }}>
      <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${v}%`, background: color }} />
      {marker != null && (
        <div className="absolute -top-[3px] w-[2px] rounded-full bg-fg/70" style={{ left: `calc(${Math.max(0, Math.min(100, marker))}% - 1px)`, height: h + 6 }} />
      )}
    </div>
  );
}

export function Card({ children, className, onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  const Comp = onClick ? "button" : "div";
  return (
    <Comp onClick={onClick} className={cx("card block w-full text-left", onClick && "transition active:scale-[0.985]", className)}>
      {children}
    </Comp>
  );
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("text-[10.5px] font-semibold uppercase tracking-[0.16em] text-dim", className)}>{children}</div>;
}

export function SectionHeader({ title, right, className }: { title: string; right?: ReactNode; className?: string }) {
  return (
    <div className={cx("mb-2.5 mt-7 flex items-end justify-between px-1", className)}>
      <Eyebrow>{title}</Eyebrow>
      {right}
    </div>
  );
}

export function PageHeader({ eyebrow, title, right }: { eyebrow?: string; title: string; right?: ReactNode }) {
  return (
    <header className="pt-safe flex items-end justify-between px-1 pb-4">
      <div>
        {eyebrow && <Eyebrow className="mb-1">{eyebrow}</Eyebrow>}
        <h1 className="text-[28px] font-semibold leading-none tracking-[-0.02em]">{title}</h1>
      </div>
      {right}
    </header>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = "md",
  className,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <div className={cx("flex rounded-full bg-white/[0.05] p-1 ring-1 ring-line", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "flex-1 whitespace-nowrap rounded-full font-medium transition",
            size === "sm" ? "px-2.5 py-1.5 text-[12px]" : "px-3 py-2 text-[13px]",
            value === o.value ? "bg-accent text-accent-ink shadow-[0_1px_8px_rgba(236,230,214,0.18)]" : "text-mute active:text-fg",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Stepper({ value, onChange, min = 0, max = 99, step = 1, suffix }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; suffix?: string }) {
  return (
    <div className="flex items-center gap-1 rounded-full bg-white/[0.05] p-1 ring-1 ring-line">
      <button aria-label="Decrease" onClick={() => onChange(Math.max(min, value - step))} className="h-9 w-9 rounded-full text-lg text-mute active:bg-white/10">
        −
      </button>
      <div className="num min-w-[44px] text-center text-[15px] font-semibold">
        {value}
        {suffix && <span className="ml-0.5 text-[11px] font-normal text-mute">{suffix}</span>}
      </div>
      <button aria-label="Increase" onClick={() => onChange(Math.min(max, value + step))} className="h-9 w-9 rounded-full text-lg text-mute active:bg-white/10">
        +
      </button>
    </div>
  );
}

export function Pill({ children, active, onClick, className }: { children: ReactNode; active?: boolean; onClick?: () => void; className?: string }) {
  return (
    <button
      onClick={onClick}
      className={cx(
        "rounded-full px-3 py-1.5 text-[12.5px] font-medium ring-1 transition active:scale-95",
        active ? "bg-accent text-accent-ink ring-accent" : "bg-white/[0.04] text-fg ring-line",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function PrimaryButton({ children, onClick, className, disabled, type = "button" }: { children: ReactNode; onClick?: () => void; className?: string; disabled?: boolean; type?: "button" | "submit" }) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent text-[15px] font-semibold text-accent-ink transition active:scale-[0.98] disabled:opacity-40",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function GhostButton({ children, onClick, className, danger }: { children: ReactNode; onClick?: () => void; className?: string; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={cx(
        "flex h-11 items-center justify-center gap-2 rounded-2xl px-4 text-[14px] font-medium ring-1 ring-line transition active:scale-[0.98]",
        danger ? "text-off" : "text-fg",
        "bg-white/[0.04]",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <button aria-label="Close" className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={onClose} />
      <div className="animate-sheet relative max-h-[88dvh] w-full max-w-[520px] overflow-y-auto rounded-t-[28px] border-t border-line-2 bg-panel-2 px-5 pt-3 shadow-2xl" style={{ paddingBottom: "calc(var(--safe-bottom) + 20px)" }}>
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15" />
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[17px] font-semibold tracking-[-0.01em]">{title}</h2>
          <button aria-label="Close" onClick={onClose} className="rounded-full bg-white/[0.06] p-2 text-mute active:bg-white/10">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="mb-3.5 block">
      <div className="mb-1.5 text-[12px] font-medium text-mute">{label}</div>
      {children}
      {hint && <div className="mt-1 text-[11.5px] text-dim">{hint}</div>}
    </label>
  );
}

export const inputCls =
  "h-11 w-full rounded-xl bg-white/[0.05] px-3.5 text-[16px] text-fg ring-1 ring-line outline-none placeholder:text-dim focus:ring-accent/60";

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-line-2 px-4 py-6 text-center text-[13px] text-mute">{children}</div>;
}

export function Delta({ value, className }: { value: number; className?: string }) {
  const pos = value >= 0;
  return (
    <span className={cx("num text-[12px] font-medium", className)} style={{ color: pos ? "var(--color-on)" : value >= -4 ? "var(--color-watch)" : "var(--color-off)" }}>
      {pos ? "+" : "−"}
      {Math.abs(value).toFixed(1)}
    </span>
  );
}
