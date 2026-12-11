import { GoogleGenAI, Modality, type FunctionDeclaration, type LiveConnectConfig } from "@google/genai";
import { buildSystemInstruction } from "@/lib/mentor-context";
import { requireUser } from "@/lib/server/auth";
import { parseClientState, parseToday } from "@/lib/server/validate";
import { MENTOR_TOOL_DECLARATIONS } from "@/lib/tools";

// Mints a single-use, short-lived Gemini Live ephemeral token whose session
// config (system instruction with your live dashboard, tools, voice) is LOCKED
// server-side. The long-lived GEMINI_API_KEY never reaches the browser.

const VOICES = new Set(["Orus", "Charon", "Fenrir", "Puck", "Kore", "Aoede", "Leda", "Zephyr"]);

export async function POST(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return Response.json({ error: "GEMINI_API_KEY is not configured on the server." }, { status: 503 });

  const body = (await req.json().catch(() => null)) as { state?: unknown; today?: unknown; sparring?: unknown; incoming?: unknown } | null;
  const state = parseClientState(body?.state);
  const today = parseToday(body?.today);
  if (!state || !today) return Response.json({ error: "Invalid state payload" }, { status: 400 });

  const model = process.env.GEMINI_LIVE_MODEL || "gemini-3.8-live";
  const voiceName = VOICES.has(state.settings.mentorVoice) ? state.settings.mentorVoice : process.env.GEMINI_VOICE || "Orus";
  const sparring = body?.sparring === true;
  const inc = body?.incoming as { label?: unknown; reason?: unknown } | null | undefined;
  const incoming =
    inc && typeof inc.label === "string" && typeof inc.reason === "string" ? { label: inc.label.slice(0, 80), reason: inc.reason.slice(0, 400) } : null;

  const config: LiveConnectConfig = {
    responseModalities: [Modality.AUDIO],
    systemInstruction: buildSystemInstruction(state, today, { sparring, incoming }),
    tools: [{ functionDeclarations: MENTOR_TOOL_DECLARATIONS as unknown as FunctionDeclaration[] }],
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    contextWindowCompression: { slidingWindow: {} },
  };

  try {
    const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1alpha" } });
    const now = Date.now();
    const expireTime = new Date(now + 30 * 60_000).toISOString();
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime,
        newSessionExpireTime: new Date(now + 2 * 60_000).toISOString(),
        liveConnectConstraints: { model, config },
        httpOptions: { apiVersion: "v1alpha" },
      },
    });
    if (!token.name) throw new Error("Token service returned no token");
    // `setup` is the raw BidiGenerateContent setup message for clients that
    // speak the Live WebSocket protocol directly (the native iPhone app).
    const setup = {
      model: `models/${model}`,
      generationConfig: { responseModalities: config.responseModalities, speechConfig: config.speechConfig },
      systemInstruction: { parts: [{ text: config.systemInstruction as string }] },
      tools: config.tools,
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      contextWindowCompression: config.contextWindowCompression,
    };
    return Response.json({ token: token.name, model, config, setup, expireTime, sparring });
  } catch (e) {
    return Response.json({ error: `Could not start a Gemini Live session: ${(e as Error).message}` }, { status: 502 });
  }
}
