import { requireUser } from "@/lib/server/auth";
import { applyDiff, supabaseConfigured } from "@/lib/server/db";
import { parseClientState, parseToday } from "@/lib/server/validate";
import { diffState, isEmptyDiff } from "@/lib/sync";
import { TOOL_NAMES, applyTool } from "@/lib/tools";

// Executes a mentor function call: validates args, applies it to the state
// through the shared reducer, persists the resulting row-level diff to
// Supabase (when configured), and returns the new state to the call screen.

export async function POST(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const body = (await req.json().catch(() => null)) as { name?: unknown; args?: unknown; state?: unknown; today?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name : "";
  if (!TOOL_NAMES.includes(name)) return Response.json({ error: `Unknown tool ${name}` }, { status: 400 });
  const state = parseClientState(body?.state);
  const today = parseToday(body?.today);
  if (!state || !today) return Response.json({ error: "Invalid state payload" }, { status: 400 });

  const result = applyTool(state, name, body?.args ?? {}, today);
  let persisted = false;
  if (result.ok && supabaseConfigured() && user.id !== "local") {
    const diff = diffState(state, result.state);
    if (!isEmptyDiff(diff)) {
      try {
        await applyDiff(user.id, diff);
        persisted = true;
      } catch (e) {
        // The client still adopts the new state and its sync loop retries.
        console.error("[mentor/tools] persist failed:", (e as Error).message);
      }
    }
  }
  return Response.json({ ok: result.ok, message: result.message, data: result.data ?? null, state: result.state, persisted });
}
