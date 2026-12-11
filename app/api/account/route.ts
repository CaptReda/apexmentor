import { accountsEnabled, requireUser } from "@/lib/server/auth";
import { db, eraseState } from "@/lib/server/db";

// Account management for the signed-in user.
//   POST   { action: "password", password }  → change password
//   POST   { action: "erase" }               → delete all data, keep the account
//   DELETE                                   → delete the account and all its data

export async function POST(req: Request) {
  if (!accountsEnabled()) return Response.json({ error: "Accounts are not enabled" }, { status: 501 });
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const body = (await req.json().catch(() => null)) as { action?: unknown; password?: unknown } | null;

  if (body?.action === "password") {
    const password = typeof body.password === "string" ? body.password : "";
    if (password.length < 8) return Response.json({ error: "Use a password of at least 8 characters." }, { status: 400 });
    const { error } = await db().auth.admin.updateUserById(user.id, { password });
    if (error) return Response.json({ error: error.message }, { status: 400 });
    return Response.json({ ok: true });
  }

  if (body?.action === "erase") {
    await eraseState(user.id);
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Unknown action" }, { status: 400 });
}

export async function DELETE(req: Request) {
  if (!accountsEnabled()) return Response.json({ error: "Accounts are not enabled" }, { status: 501 });
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  // Rows reference auth.users with ON DELETE CASCADE; erase first so nothing lingers if that changes.
  await eraseState(user.id);
  await db().from("push_subscriptions").delete().eq("user_id", user.id);
  const { error } = await db().auth.admin.deleteUser(user.id);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}
