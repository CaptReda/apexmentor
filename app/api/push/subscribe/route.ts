import { requireUser } from "@/lib/server/auth";
import { deletePushSubscription, savePushSubscription, supabaseConfigured } from "@/lib/server/db";

function parseSub(raw: unknown): { endpoint: string; keys: { p256dh: string; auth: string } } | null {
  const s = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  if (!s || typeof s.endpoint !== "string" || !s.endpoint.startsWith("https://")) return null;
  if (typeof s.keys?.p256dh !== "string" || typeof s.keys?.auth !== "string") return null;
  return { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
}

export async function POST(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  if (!supabaseConfigured()) return Response.json({ error: "Push requires Supabase to store subscriptions" }, { status: 501 });
  const sub = parseSub(await req.json().catch(() => null));
  if (!sub) return Response.json({ error: "Invalid subscription" }, { status: 400 });
  await savePushSubscription(user.id, sub);
  return Response.json({ ok: true });
}

export async function DELETE(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  if (!supabaseConfigured()) return Response.json({ ok: true });
  const body = (await req.json().catch(() => null)) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint === "string") await deletePushSubscription(body.endpoint, user.id);
  return Response.json({ ok: true });
}
