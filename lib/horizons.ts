import { fmtShort } from "./dates";
import type { Goal, ISODate } from "./types";

export interface Horizon {
  id: string;
  date: ISODate;
  short: string;
  /** "Label · detail", e.g. "Apr 1 · Step 1 First Read". */
  tag: string;
}

/** The next (up to) three distinct deadlines among your active goals. */
export function horizonsFromGoals(goals: Goal[], today: ISODate, max = 3): Horizon[] {
  const byDate = new Map<ISODate, Goal[]>();
  for (const g of goals) {
    if (g.archived || g.deadline < today) continue;
    byDate.set(g.deadline, [...(byDate.get(g.deadline) ?? []), g]);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(0, max)
    .map(([date, gs], i) => ({
      id: `h${i + 1}`,
      date,
      short: fmtShort(date),
      tag: `${gs[0].horizon?.split(" · ")[0] || `H${i + 1}`} · ${gs.length === 1 ? gs[0].title : `${gs.length} goals`}`,
    }));
}
