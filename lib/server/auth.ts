import "server-only";
import { timingSafeEqual } from "node:crypto";

// Personal-app access gate. When APEX_ACCESS_KEY is set, every API route
// requires the matching `x-apex-key` header (the app stores it on-device after
// you enter it once). This keeps your Gemini quota and data private on a public
// Vercel URL without a full auth system.

export function accessRequired(): boolean {
  return !!process.env.APEX_ACCESS_KEY;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function hasAccess(req: Request): boolean {
  const key = process.env.APEX_ACCESS_KEY;
  if (!key) return true;
  const given = req.headers.get("x-apex-key") ?? "";
  return safeEqual(given, key);
}

/** Returns a 401 Response when access is denied, otherwise null. */
export function guard(req: Request): Response | null {
  if (hasAccess(req)) return null;
  return Response.json({ error: "unauthorized" }, { status: 401 });
}

export function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`);
}
