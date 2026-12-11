import { APPEND_ONLY, COLLECTIONS, type AppState, type CollectionKey, type Settings } from "./types";

type Row = { id: string };

export interface StateDiff {
  settings?: Settings;
  upserts: Partial<Record<CollectionKey, Row[]>>;
  deletes: Partial<Record<CollectionKey, string[]>>;
}

/**
 * Reference-equality diff. The reducer only replaces the records it touches,
 * so changed/added rows are exactly the ones whose object identity differs.
 */
export function diffState(prev: AppState | null, next: AppState): StateDiff {
  const diff: StateDiff = { upserts: {}, deletes: {} };
  if (!prev || prev.settings !== next.settings) diff.settings = next.settings;
  for (const key of COLLECTIONS) {
    const a = (prev?.[key] ?? []) as Row[];
    const b = next[key] as Row[];
    if (prev && a === b) continue;
    const before = new Map(a.map((r) => [r.id, r]));
    const ups = b.filter((r) => before.get(r.id) !== r);
    if (ups.length) diff.upserts[key] = ups;
    if (prev && !APPEND_ONLY.includes(key)) {
      const after = new Set(b.map((r) => r.id));
      const dels = a.filter((r) => !after.has(r.id)).map((r) => r.id);
      if (dels.length) diff.deletes[key] = dels;
    }
  }
  return diff;
}

export function isEmptyDiff(d: StateDiff): boolean {
  return !d.settings && !Object.keys(d.upserts).length && !Object.keys(d.deletes).length;
}

/** Full upload (first cloud sync). */
export function fullDiff(state: AppState): StateDiff {
  return diffState(null, state);
}
