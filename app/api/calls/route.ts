import { accountsEnabled, requireUser } from "@/lib/server/auth";
import { answerCall, registerCallDevice, testCall } from "@/lib/server/calls";

// POST /api/calls
//   { action: "answer", id }               → mark a scheduled call answered; returns { label, reason }
//   { action: "register", token, sandbox } → store the iPhone app's VoIP push token
//   { action: "test" }                     → ring your devices now

export async function POST(req: Request) {
  if (!accountsEnabled()) return Response.json({ error: "Calls need Supabase" }, { status: 501 });
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    switch (body?.action) {
      case "answer": {
        const id = typeof body.id === "string" ? body.id : "";
        const call = id ? await answerCall(user.id, id) : null;
        return call ? Response.json(call) : Response.json({ error: "Call not found" }, { status: 404 });
      }
      case "register": {
        const token = typeof body.token === "string" ? body.token.trim() : "";
        if (!/^[0-9a-f]{32,200}$/i.test(token)) return Response.json({ error: "Invalid device token" }, { status: 400 });
        await registerCallDevice(user.id, token, body.sandbox === true);
        return Response.json({ ok: true });
      }
      case "test":
        return Response.json(await testCall(user.id));
      default:
        return Response.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
