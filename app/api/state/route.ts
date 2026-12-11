import { requireUser } from "@/lib/server/auth";
import { applyDiff, loadState, supabaseConfigured } from "@/lib/server/db";
import type { StateDiff } from "@/lib/sync";
import { COLLECTIONS } from "@/lib/types";

export async function GET(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  if (!supabaseConfigured()) return Response.json({ error: "Supabase not configured" }, { status: 501 });
  try {
    return Response.json({ state: await loadState(user.id) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}

function validDiff(d: unknown): d is StateDiff {
  if (!d || typeof d !== "object") return false;
  const x = d as StateDiff;
  if (typeof x.upserts !== "object" || typeof x.deletes !== "object") return false;
  const keys = [...Object.keys(x.upserts), ...Object.keys(x.deletes)];
  if (!keys.every((k) => (COLLECTIONS as readonly string[]).includes(k))) return false;
  for (const rows of Object.values(x.upserts)) {
    if (!Array.isArray(rows) || !rows.every((r) => r && typeof r === "object" && typeof (r as { id?: unknown }).id === "string")) return false;
  }
  for (const ids of Object.values(x.deletes)) {
    if (!Array.isArray(ids) || !ids.every((i) => typeof i === "string")) return false;
  }
  if (x.settings && (x.settings as { id?: string }).id !== "me") return false;
  return true;
}

export async function PUT(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  if (!supabaseConfigured()) return Response.json({ error: "Supabase not configured" }, { status: 501 });
  const body = (await req.json().catch(() => null)) as { diff?: unknown } | null;
  if (!body || !validDiff(body.diff)) return Response.json({ error: "Invalid diff" }, { status: 400 });
  try {
    await applyDiff(user.id, body.diff);
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
