"use client";

import { ClipboardCheck, Gauge, LayoutGrid, Mic, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

const TABS = [
  { href: "/", label: "Command", icon: Gauge },
  { href: "/trackers", label: "Trackers", icon: LayoutGrid },
  { href: "/mentor", label: "Mentor", icon: Mic, center: true },
  { href: "/audit", label: "Audit", icon: ClipboardCheck },
  { href: "/settings", label: "Settings", icon: SlidersHorizontal },
];

export function BottomNav() {
  const path = usePathname();
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink/80 backdrop-blur-xl"
      style={{ paddingBottom: "max(var(--safe-bottom), 8px)" }}
      aria-label="Primary"
    >
      <div className="mx-auto grid max-w-[520px] grid-cols-5 items-end px-2 pt-2">
        {TABS.map(({ href, label, icon: Icon, center }) => {
          const active = href === "/" ? path === "/" : path.startsWith(href);
          if (center)
            return (
              <Link key={href} href={href} className="flex flex-col items-center" aria-label="Talk to Mentor">
                <span
                  className={cx(
                    "-mt-6 flex h-[58px] w-[58px] items-center justify-center rounded-full bg-accent text-accent-ink shadow-[0_8px_30px_rgba(236,230,214,0.25)] ring-4 ring-ink transition active:scale-95",
                  )}
                >
                  <Mic size={24} strokeWidth={2.2} />
                </span>
                <span className={cx("mt-1 text-[10.5px] font-medium", active ? "text-fg" : "text-dim")}>{label}</span>
              </Link>
            );
          return (
            <Link key={href} href={href} className="flex flex-col items-center gap-1 py-1" aria-current={active ? "page" : undefined}>
              <Icon size={21} strokeWidth={active ? 2.2 : 1.7} className={active ? "text-fg" : "text-dim"} />
              <span className={cx("text-[10.5px] font-medium", active ? "text-fg" : "text-dim")}>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
