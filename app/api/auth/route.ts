import type { Session } from "@supabase/supabase-js";
import { accountsEnabled, authClient, inviteCode, safeEqual } from "@/lib/server/auth";
import { db } from "@/lib/server/db";

// POST /api/auth  { action: "signup" | "login" | "refresh", ... }
// Email + password accounts on Supabase Auth. Sign-up confirms the email
// immediately (no mail server needed) and, when an invite code is configured,
// requires it so strangers can't spend your Gemini quota.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sessionOut(s: Session) {
  const meta = (s.user.user_metadata ?? {}) as { name?: unknown };
  return {
    accessToken: s.access_token,
    refreshToken: s.refresh_token,
    expiresAt: s.expires_at ?? Math.floor(Date.now() / 1000) + (s.expires_in ?? 3600),
    user: { id: s.user.id, email: s.user.email ?? "", name: typeof meta.name === "string" ? meta.name : "" },
  };
}

const bad = (error: string, status = 400) => Response.json({ error }, { status });

export async function POST(req: Request) {
  if (!accountsEnabled()) return bad("Accounts need Supabase to be configured on the server.", 501);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const action = body?.action;
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (action === "signup") {
    const name = typeof body?.name === "string" ? body.name.trim().slice(0, 60) : "";
    const code = inviteCode();
    if (code && !safeEqual(typeof body?.invite === "string" ? body.invite.trim() : "", code)) return bad("That invite code isn't valid.", 403);
    if (!EMAIL_RE.test(email)) return bad("Enter a valid email address.");
    if (password.length < 8) return bad("Use a password of at least 8 characters.");
    const { error: createErr } = await db().auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
    if (createErr) {
      const exists = /already|registered|exists/i.test(createErr.message);
      return bad(exists ? "An account with that email already exists. Sign in instead." : createErr.message, exists ? 409 : 400);
    }
    const { data, error } = await authClient().auth.signInWithPassword({ email, password });
    if (error || !data.session) return bad(error?.message ?? "Account created, but sign-in failed. Try signing in.", 500);
    return Response.json(sessionOut(data.session));
  }

  if (action === "login") {
    if (!email || !password) return bad("Enter your email and password.");
    const { data, error } = await authClient().auth.signInWithPassword({ email, password });
    if (error || !data.session) return bad("Wrong email or password.", 401);
    return Response.json(sessionOut(data.session));
  }

  if (action === "refresh") {
    const refreshToken = typeof body?.refreshToken === "string" ? body.refreshToken : "";
    if (!refreshToken) return bad("Missing refresh token.", 401);
    const { data, error } = await authClient().auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.session) return bad("Session expired. Sign in again.", 401);
    return Response.json(sessionOut(data.session));
  }

  return bad("Unknown action.");
}
