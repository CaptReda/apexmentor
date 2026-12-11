"use client";

import type {
  FunctionCall,
  FunctionResponse,
  LiveConnectConfig,
  LiveServerMessage,
  Session,
} from "@google/genai";
import {
  CheckCircle2,
  ChevronLeft,
  MessageSquareText,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Send,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api } from "@/lib/client/api";
import { AudioEngine } from "@/lib/client/audio";
import { fmtShort, uid } from "@/lib/dates";
import { buildBriefing } from "@/lib/directive";
import { useStore } from "@/lib/store";
import { applyTool } from "@/lib/tools";
import type { AppState, MentorCall, TranscriptLine } from "@/lib/types";
import { Sheet, cx } from "./ui";

type Phase = "idle" | "connecting" | "live" | "ended" | "error";
interface Line extends TranscriptLine {
  id: string;
}
interface ActionItem {
  id: string;
  ok: boolean;
  tool: string;
  text: string;
}

const TOOL_LABEL: Record<string, string> = {
  update_subject_status: "Study",
  log_workout: "Workout",
  log_spanish_session: "Spanish",
  update_course_status: "Course",
  set_weekly_directive: "Directive",
  log_daily_checkin: "Check-in",
  log_body_metrics: "Body",
  log_lift_pr: "PR",
  log_questions: "Qbank",
  log_nbme: "NBME",
  update_goal: "Goal",
  set_week_mode: "Week mode",
  update_spanish_level: "CEFR",
  get_dashboard: "Dashboard",
  find_entries: "Lookup",
  delete_entry: "Deleted",
  edit_entry: "Fixed",
  manage_subject: "Subjects",
  update_profile: "Profile",
  set_floors: "Floors",
  set_targets: "Targets",
  update_mentor: "Mentor",
  set_call_schedule: "Calls",
  clear_directive: "Directive",
};

const SPANISH = "#F9A8D4";

export function CallScreen({
  initialSparring,
  incomingId,
}: {
  initialSparring: boolean;
  incomingId?: string | null;
}) {
  const { state, today, dispatch, adoptServerState, health } = useStore();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("idle");
  // A scheduled call from APEX: show Answer / Decline until the user picks up.
  const [ringing, setRinging] = useState(!!incomingId);
  const answered = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sparring, setSparring] = useState(
    initialSparring || state.settings.sparringDefault,
  );
  const [muted, setMuted] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [actions, setActions] = useState<ActionItem[]>([]);
  const [drawer, setDrawer] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [draft, setDraft] = useState("");
  const [viewCall, setViewCall] = useState<MentorCall | null>(null);

  const engineRef = useRef<AudioEngine | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const stateRef = useRef<AppState>(state);
  const liveState = useRef<AppState | null>(null);
  const linesRef = useRef<Line[]>([]);
  const actionsRef = useRef<ActionItem[]>([]);
  const turnDone = useRef(true);
  const toolChain = useRef<Promise<void>>(Promise.resolve());
  const startedAt = useRef<string>("");
  const callId = useRef("");
  const userEnded = useRef(false);
  const sparringRef = useRef(sparring);
  const wakeLock = useRef<{ release: () => Promise<void> } | null>(null);
  useLayoutEffect(() => {
    stateRef.current = state;
    sparringRef.current = sparring;
  }, [state, sparring]);

  const briefing = useMemo(() => buildBriefing(state, today), [state, today]);

  // ── transcript helpers
  const pushLine = useCallback((role: Line["role"], chunk: string) => {
    const arr = linesRef.current;
    const last = arr[arr.length - 1];
    if (last && last.role === role && !turnDone.current) {
      linesRef.current = [
        ...arr.slice(0, -1),
        { ...last, text: last.text + chunk },
      ];
    } else {
      linesRef.current = [
        ...arr,
        {
          id: uid("ln"),
          role,
          text: chunk.trimStart(),
          at: new Date().toISOString(),
        },
      ];
    }
    turnDone.current = false;
    setLines(linesRef.current);
  }, []);

  const addAction = useCallback((a: ActionItem) => {
    actionsRef.current = [a, ...actionsRef.current];
    setActions(actionsRef.current);
  }, []);

  // ── tool execution: server route (validates + persists), local fallback offline
  const runTool = useCallback(
    async (fc: FunctionCall): Promise<FunctionResponse> => {
      const name = fc.name ?? "";
      const st = liveState.current ?? stateRef.current;
      let res: { ok: boolean; message: string; data: unknown; state: AppState };
      try {
        res = await api("/api/mentor/tools", {
          method: "POST",
          json: { name, args: fc.args ?? {}, state: st, today },
        });
      } catch {
        const r = applyTool(st, name, fc.args ?? {}, today);
        res = {
          ok: r.ok,
          message: r.message,
          data: r.data ?? null,
          state: r.state,
        };
      }
      if (res.ok && name !== "get_dashboard") {
        liveState.current = res.state;
        adoptServerState(res.state);
      }
      if (name !== "get_dashboard")
        addAction({
          id: uid("act"),
          ok: res.ok,
          tool: name,
          text: res.message,
        });
      return {
        id: fc.id,
        name,
        response: res.data
          ? { ok: res.ok, message: res.message, data: res.data }
          : { ok: res.ok, message: res.message },
      };
    },
    [today, adoptServerState, addAction],
  );

  const releaseWakeLock = () => {
    void wakeLock.current?.release().catch(() => undefined);
    wakeLock.current = null;
  };

  const finish = useCallback(async () => {
    sessionRef.current = null;
    const engine = engineRef.current;
    engineRef.current = null;
    await engine?.close().catch(() => undefined);
    releaseWakeLock();
    if (startedAt.current) {
      const endedAt = new Date().toISOString();
      const mins = Math.max(
        1,
        Math.round(
          (Date.parse(endedAt) - Date.parse(startedAt.current)) / 60000,
        ),
      );
      const okActions = actionsRef.current
        .filter((a) => a.ok)
        .map((a) => a.text)
        .reverse();
      dispatch(
        {
          type: "call/save",
          call: {
            id: callId.current,
            startedAt: startedAt.current,
            endedAt,
            sparring: sparringRef.current,
            transcript: linesRef.current.map(({ role, text, at }) => ({
              role,
              text,
              at,
            })),
            actions: okActions,
          },
        },
        "mentor",
      );
      dispatch(
        {
          type: "activity/log",
          event: {
            date: today,
            pillar: sparringRef.current ? "spanish" : "system",
            kind: "system",
            text: `Mentor call${sparringRef.current ? " (sparring)" : ""} · ${mins} min · ${okActions.length} update${okActions.length === 1 ? "" : "s"}`,
            source: "mentor",
          },
        },
        "mentor",
      );
      startedAt.current = "";
    }
    liveState.current = null;
    setPhase((p) => (p === "error" ? "error" : "ended"));
  }, [dispatch, today]);

  const onMessage = useCallback(
    (m: LiveServerMessage) => {
      const engine = engineRef.current;
      const sc = m.serverContent;
      if (sc?.interrupted) engine?.interrupt();
      for (const part of sc?.modelTurn?.parts ?? []) {
        const d = part.inlineData;
        if (d?.data && (d.mimeType ?? "").startsWith("audio/"))
          engine?.play(d.data, d.mimeType);
      }
      if (sc?.inputTranscription?.text)
        pushLine("you", sc.inputTranscription.text);
      if (sc?.outputTranscription?.text)
        pushLine("mentor", sc.outputTranscription.text);
      if (sc?.turnComplete) turnDone.current = true;
      const calls = m.toolCall?.functionCalls;
      if (calls?.length) {
        toolChain.current = toolChain.current.then(async () => {
          const responses: FunctionResponse[] = [];
          for (const fc of calls) responses.push(await runTool(fc));
          sessionRef.current?.sendToolResponse({
            functionResponses: responses,
          });
        });
      }
      if (m.goAway)
        setNotice("The session will end shortly — wrap up or call back.");
    },
    [pushLine, runTool],
  );

  const start = useCallback(async () => {
    if (phase === "connecting" || phase === "live") return;
    // Inside the native iPhone app the call runs natively (CallKit), so it
    // keeps going with the screen locked. The app injects window.apexNative.
    const native = (window as Window & { apexNative?: { call?: (o: { sparring: boolean }) => void } }).apexNative;
    if (native?.call) {
      setRinging(false);
      native.call({ sparring: sparringRef.current });
      return;
    }
    setRinging(false);
    setError(null);
    setNotice(null);
    linesRef.current = [];
    actionsRef.current = [];
    setLines([]);
    setActions([]);
    setElapsed(0);
    setMuted(false);
    userEnded.current = false;
    turnDone.current = true;

    let engine: AudioEngine;
    try {
      engine = new AudioEngine(); // must run synchronously in the tap (iOS)
    } catch {
      setError("This browser can't run real-time audio.");
      setPhase("error");
      return;
    }
    engineRef.current = engine;
    setPhase("connecting");

    try {
      await engine.startMic((chunk) =>
        sessionRef.current?.sendRealtimeInput({
          audio: { data: chunk, mimeType: "audio/pcm;rate=16000" },
        }),
      );
    } catch {
      await engine.close().catch(() => undefined);
      engineRef.current = null;
      setError(
        "Microphone access was blocked. Allow it in Settings → Safari (or for this Home Screen app) and try again.",
      );
      setPhase("error");
      return;
    }

    try {
      let incoming: { label: string; reason: string } | null = null;
      if (incomingId && !answered.current) {
        answered.current = true;
        incoming = await api<{ label: string; reason: string }>("/api/calls", {
          method: "POST",
          json: { action: "answer", id: incomingId },
        }).catch(() => null);
      }
      const sess = await api<{
        token: string;
        model: string;
        config: LiveConnectConfig;
      }>("/api/mentor/session", {
        method: "POST",
        json: {
          state: stateRef.current,
          today,
          sparring: sparringRef.current,
          incoming,
        },
      });
      const { GoogleGenAI } = await import("@google/genai");
      const ai = new GoogleGenAI({
        apiKey: sess.token,
        httpOptions: { apiVersion: "v1alpha" },
      });
      const session = await ai.live.connect({
        model: sess.model,
        config: sess.config,
        callbacks: {
          onmessage: onMessage,
          onerror: (e: ErrorEvent) => setError(e.message || "Connection error"),
          onclose: (e: CloseEvent) => {
            if (userEnded.current) return;
            if (e.code !== 1000)
              setError(
                e.reason
                  ? `Session closed: ${e.reason}`
                  : "The session closed unexpectedly.",
              );
            void finish();
          },
        },
      });
      sessionRef.current = session;
      startedAt.current = new Date().toISOString();
      callId.current = uid("call");
      setPhase("live");
      session.sendClientContent({
        turns: [
          {
            role: "user",
            parts: [
              {
                text: sparringRef.current
                  ? "[Call connected — Spanish sparring mode ON. Greet me in Spanish and start a short clinical role play at my level.]"
                  : "[Call connected. Greet me and open with the single most important gap on my dashboard.]",
              },
            ],
          },
        ],
        turnComplete: true,
      });
      const nav = navigator as Navigator & {
        wakeLock?: {
          request: (t: "screen") => Promise<{ release: () => Promise<void> }>;
        };
      };
      wakeLock.current =
        (await nav.wakeLock?.request("screen").catch(() => null)) ?? null;
    } catch (e) {
      setError((e as Error).message || "Could not connect to the mentor.");
      setPhase("error");
      await engine.close().catch(() => undefined);
      engineRef.current = null;
      sessionRef.current = null;
    }
  }, [phase, today, onMessage, finish, incomingId]);

  const end = useCallback(async () => {
    userEnded.current = true;
    try {
      sessionRef.current?.close();
    } catch {
      /* already closed */
    }
    await toolChain.current.catch(() => undefined);
    await finish();
  }, [finish]);

  // Hang up cleanly if the screen unmounts mid-call.
  useEffect(
    () => () => {
      if (sessionRef.current) {
        userEnded.current = true;
        try {
          sessionRef.current.close();
        } catch {
          /* noop */
        }
        void finish();
      }
    },
    [finish],
  );

  useEffect(() => {
    if (phase !== "live") return;
    const iv = setInterval(
      () =>
        setElapsed(
          Math.round((Date.now() - Date.parse(startedAt.current)) / 1000),
        ),
      1000,
    );
    return () => clearInterval(iv);
  }, [phase]);

  const toggleMute = () => {
    const v = !muted;
    setMuted(v);
    if (engineRef.current) engineRef.current.muted = v;
    if (v) sessionRef.current?.sendRealtimeInput({ audioStreamEnd: true });
  };

  const toggleSparring = () => {
    const v = !sparring;
    setSparring(v);
    if (phase === "live") {
      sessionRef.current?.sendClientContent({
        turns: [
          {
            role: "user",
            parts: [{ text: `[MODE] Spanish sparring ${v ? "ON" : "OFF"}` }],
          },
        ],
        turnComplete: true,
      });
      pushLine("system", `Spanish sparring ${v ? "on" : "off"}`);
      turnDone.current = true;
    }
  };

  const sendText = () => {
    const t = draft.trim();
    if (!t || !sessionRef.current) return;
    turnDone.current = true;
    pushLine("you", t);
    turnDone.current = true;
    sessionRef.current.sendClientContent({
      turns: [{ role: "user", parts: [{ text: t }] }],
      turnComplete: true,
    });
    setDraft("");
  };

  const mm = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  const live = phase === "live";
  const accent = sparring ? SPANISH : "var(--color-accent)";
  const statusText =
    phase === "connecting"
      ? "Connecting…"
      : live
        ? muted
          ? "Muted"
          : "Live"
        : phase === "ended"
          ? "Call ended"
          : phase === "error"
            ? "Couldn't connect"
            : "Ready";

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-ink">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(80% 50% at 50% 38%, color-mix(in srgb, ${accent} 10%, transparent), transparent 70%)`,
        }}
      />

      {/* Top bar */}
      <div className="pt-safe relative flex items-center justify-between px-4 pb-2">
        {live || phase === "connecting" ? (
          <span className="w-9" />
        ) : (
          <Link
            href="/"
            aria-label="Back to Command Center"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.06] ring-1 ring-line"
          >
            <ChevronLeft size={18} />
          </Link>
        )}
        <div className="text-center">
          <div className="text-[13px] font-semibold tracking-[0.18em]">
            APEX · MENTOR
          </div>
          <div className="mt-0.5 flex items-center justify-center gap-1.5 text-[11px] text-mute">
            <span
              className={cx(
                "h-1.5 w-1.5 rounded-full",
                live
                  ? "bg-on"
                  : phase === "connecting"
                    ? "bg-watch"
                    : phase === "error"
                      ? "bg-off"
                      : "bg-dim",
              )}
            />
            {statusText}
            {live && <span className="num">· {mm}</span>}
          </div>
        </div>
        <button
          onClick={() => setDrawer(true)}
          aria-label="Open transcript"
          className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.06] ring-1 ring-line"
        >
          <MessageSquareText size={16} />
          {lines.length > 0 && (
            <span className="num absolute -right-1 -top-1 rounded-full bg-accent px-1.5 text-[9px] font-bold text-accent-ink">
              {lines.length}
            </span>
          )}
        </button>
      </div>

      {/* Visualizer */}
      <div className="relative flex flex-1 flex-col items-center justify-center px-6">
        <Visualizer engineRef={engineRef} active={live} color={accent} />
        <div className="mt-8 min-h-[72px] max-w-[440px] text-center">
          {phase === "idle" && ringing && (
            <>
              <div className="text-[12px] font-semibold uppercase tracking-[0.2em] text-on">
                Incoming call
              </div>
              <div className="mt-2 text-[24px] font-semibold tracking-[-0.01em]">
                APEX Mentor
              </div>
              <p className="mt-2 text-[13.5px] leading-relaxed text-mute">
                Tap Answer — your mentor is waiting on the line.
              </p>
            </>
          )}
          {phase === "idle" && !ringing && (
            <>
              <div className="text-[20px] font-semibold tracking-[-0.01em]">
                {sparring ? "Práctica en español" : "Talk to your mentor"}
              </div>
              <p className="mt-2 text-[13.5px] leading-relaxed text-mute">
                APEX already knows your numbers. Report progress out loud — it
                logs everything live.
              </p>
            </>
          )}
          {phase === "connecting" && (
            <div className="text-[14px] text-mute">
              Loading your dashboard into the mentor…
            </div>
          )}
          {live && (
            <p className="line-clamp-3 text-[15px] leading-relaxed text-fg/90">
              {[...lines].reverse().find((l) => l.role === "mentor")?.text ||
                "Listening…"}
            </p>
          )}
          {phase === "ended" && (
            <div className="text-[14px] text-mute">
              Call saved · {actions.filter((a) => a.ok).length} updates logged
              to your dashboard.
            </div>
          )}
          {error && (
            <div className="mt-2 rounded-xl bg-off/10 px-3 py-2 text-[13px] text-off ring-1 ring-off/30">
              {error}
            </div>
          )}
          {notice && (
            <div className="mt-2 text-[12px] text-watch">{notice}</div>
          )}
        </div>

        {/* Action log */}
        {actions.length > 0 && (
          <div className="mt-4 w-full max-w-[440px] space-y-1.5">
            {actions.slice(0, 3).map((a) => (
              <div
                key={a.id}
                className="animate-rise flex items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2 text-[12.5px] ring-1 ring-line"
              >
                {a.ok ? (
                  <CheckCircle2 size={14} className="shrink-0 text-on" />
                ) : (
                  <XCircle size={14} className="shrink-0 text-off" />
                )}
                <span className="shrink-0 font-semibold text-mute">
                  {TOOL_LABEL[a.tool] ?? a.tool}
                </span>
                <span className="truncate">{a.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pre-call context + controls */}
      <div
        className="relative px-5"
        style={{ paddingBottom: "calc(var(--safe-bottom) + 22px)" }}
      >
        {!ringing &&
          (phase === "idle" || phase === "ended" || phase === "error") && (
            <div className="mx-auto mb-4 max-w-[440px]">
              {health && !health.gemini ? (
                <div className="rounded-2xl bg-watch/10 px-4 py-3 text-[12.5px] leading-relaxed text-watch ring-1 ring-watch/30">
                  Voice mentor is offline: set{" "}
                  <code className="font-mono">GEMINI_API_KEY</code> on the
                  server (see README). Everything else works locally.
                </div>
              ) : (
                <div className="rounded-2xl bg-white/[0.03] px-4 py-3 ring-1 ring-line">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-dim">
                    Mentor will open with
                  </div>
                  <div className="mt-1 line-clamp-2 text-[13px] text-fg/90">
                    {briefing.mentorDirective?.headline ?? briefing.headline}
                  </div>
                </div>
              )}
            </div>
          )}

        {ringing && phase === "idle" ? (
          <div className="mx-auto flex max-w-[440px] items-center justify-around pb-2">
            <div className="flex flex-col items-center gap-2">
              <button
                onClick={() => {
                  setRinging(false);
                  router.replace("/mentor");
                }}
                aria-label="Decline call"
                className="flex h-[76px] w-[76px] items-center justify-center rounded-full bg-off text-white transition active:scale-95"
              >
                <PhoneOff size={28} />
              </button>
              <span className="text-[12px] text-mute">Decline</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <button
                onClick={() => void start()}
                disabled={!!health && !health.gemini}
                aria-label="Answer call"
                className="animate-apex-pulse flex h-[76px] w-[76px] items-center justify-center rounded-full bg-on text-white transition active:scale-95 disabled:opacity-30"
              >
                <Phone size={28} />
              </button>
              <span className="text-[12px] text-mute">Answer</span>
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-[440px] items-center justify-between">
            <button
              onClick={toggleSparring}
              className={cx(
                "flex h-14 w-[76px] flex-col items-center justify-center rounded-2xl text-[10.5px] font-semibold ring-1 transition active:scale-95",
                sparring
                  ? "text-accent-ink ring-transparent"
                  : "bg-white/[0.05] text-mute ring-line",
              )}
              style={sparring ? { background: SPANISH } : undefined}
              aria-pressed={sparring}
            >
              <span className="text-[15px]">ES</span>
              Sparring
            </button>

            {live || phase === "connecting" ? (
              <button
                onClick={() => void end()}
                aria-label="End call"
                className="flex h-[76px] w-[76px] items-center justify-center rounded-full bg-off text-white shadow-[0_10px_40px_rgba(255,93,98,0.35)] transition active:scale-95"
              >
                <PhoneOff size={28} />
              </button>
            ) : (
              <button
                onClick={() => void start()}
                disabled={!!health && !health.gemini}
                aria-label="Start call"
                className="flex h-[76px] w-[76px] items-center justify-center rounded-full text-accent-ink shadow-[0_10px_40px_rgba(236,230,214,0.28)] transition active:scale-95 disabled:opacity-30"
                style={{ background: accent }}
              >
                <Mic size={30} />
              </button>
            )}

            <button
              onClick={toggleMute}
              disabled={!live}
              className={cx(
                "flex h-14 w-[76px] flex-col items-center justify-center rounded-2xl text-[10.5px] font-semibold ring-1 transition active:scale-95 disabled:opacity-30",
                muted
                  ? "bg-fg text-ink ring-transparent"
                  : "bg-white/[0.05] text-mute ring-line",
              )}
              aria-pressed={muted}
            >
              {muted ? <MicOff size={17} /> : <Mic size={17} />}
              {muted ? "Unmute" : "Mute"}
            </button>
          </div>
        )}

        {!ringing &&
          (phase === "idle" || phase === "ended") &&
          state.calls.length > 0 && (
            <div className="mx-auto mt-5 max-w-[440px]">
              <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-dim">
                Recent calls
              </div>
              <div className="scroll-x -mx-5 flex gap-2 px-5">
                {state.calls.slice(0, 6).map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setViewCall(c)}
                    className="shrink-0 rounded-xl bg-white/[0.04] px-3 py-2 text-left ring-1 ring-line"
                  >
                    <div className="text-[12px] font-medium">
                      {fmtShort(c.startedAt.slice(0, 10))}
                      {c.sparring ? " · ES" : ""}
                    </div>
                    <div className="text-[10.5px] text-dim">
                      {c.actions.length} updates
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
      </div>

      {/* Transcript drawer */}
      <Sheet
        open={drawer}
        onClose={() => setDrawer(false)}
        title="Live transcript"
      >
        <Transcript lines={lines} />
        {actions.length > 0 && (
          <div className="mt-4 border-t border-line pt-3">
            <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-dim">
              Action log
            </div>
            <ul className="space-y-1.5">
              {actions.map((a) => (
                <li key={a.id} className="flex gap-2 text-[12.5px]">
                  {a.ok ? (
                    <CheckCircle2
                      size={14}
                      className="mt-0.5 shrink-0 text-on"
                    />
                  ) : (
                    <XCircle size={14} className="mt-0.5 shrink-0 text-off" />
                  )}
                  <span>
                    <span className="font-semibold text-mute">
                      {TOOL_LABEL[a.tool] ?? a.tool} ·{" "}
                    </span>
                    {a.text}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {live && (
          <form
            className="sticky bottom-0 mt-4 flex gap-2 bg-panel-2 pt-2"
            onSubmit={(e) => {
              e.preventDefault();
              sendText();
            }}
          >
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Type to your mentor…"
              className="h-11 flex-1 rounded-xl bg-white/[0.05] px-3.5 text-[16px] ring-1 ring-line outline-none"
            />
            <button
              type="submit"
              aria-label="Send"
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-accent-ink"
            >
              <Send size={16} />
            </button>
          </form>
        )}
      </Sheet>

      <Sheet
        open={!!viewCall}
        onClose={() => setViewCall(null)}
        title={
          viewCall
            ? `Call · ${fmtShort(viewCall.startedAt.slice(0, 10))}`
            : "Call"
        }
      >
        {viewCall && (
          <>
            {viewCall.actions.length > 0 && (
              <ul className="mb-4 space-y-1.5">
                {viewCall.actions.map((a, i) => (
                  <li key={i} className="flex gap-2 text-[12.5px]">
                    <CheckCircle2
                      size={14}
                      className="mt-0.5 shrink-0 text-on"
                    />
                    {a}
                  </li>
                ))}
              </ul>
            )}
            <Transcript
              lines={viewCall.transcript.map((l, i) => ({
                ...l,
                id: String(i),
              }))}
            />
          </>
        )}
      </Sheet>
    </div>
  );
}

function Transcript({ lines }: { lines: Line[] }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView({ block: "end" }), [lines]);
  if (!lines.length)
    return (
      <div className="py-8 text-center text-[13px] text-dim">
        Nothing said yet.
      </div>
    );
  return (
    <div className="space-y-3">
      {lines.map((l) =>
        l.role === "system" ? (
          <div key={l.id} className="text-center text-[11px] text-dim">
            — {l.text} —
          </div>
        ) : (
          <div
            key={l.id}
            className={cx(
              "flex",
              l.role === "you" ? "justify-end" : "justify-start",
            )}
          >
            <div
              className={cx(
                "max-w-[85%] rounded-2xl px-3.5 py-2 text-[14px] leading-relaxed",
                l.role === "you"
                  ? "bg-accent text-accent-ink"
                  : "bg-white/[0.06] text-fg ring-1 ring-line",
              )}
            >
              {l.text}
            </div>
          </div>
        ),
      )}
      <div ref={end} />
    </div>
  );
}

function Visualizer({
  engineRef,
  active,
  color,
}: {
  engineRef: React.RefObject<AudioEngine | null>;
  active: boolean;
  color: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const orb = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const g = cv.getContext("2d");
    if (!g) return;
    const scratch = new Uint8Array(512);
    const BARS = 44;
    const levels = new Array(BARS).fill(0);
    let raf = 0;
    let t = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      t += 0.016;
      const dpr = window.devicePixelRatio || 1;
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (cv.width !== w * dpr) {
        cv.width = w * dpr;
        cv.height = h * dpr;
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const e = engineRef.current;
      const inL = e ? AudioEngine.level(e.inAnalyser, scratch) : 0;
      const outL = e ? AudioEngine.level(e.outAnalyser, scratch) : 0;
      const lvl = active
        ? Math.max(inL, outL)
        : 0.04 + Math.sin(t * 1.4) * 0.02;
      if (orb.current) orb.current.style.transform = `scale(${1 + lvl * 0.35})`;
      const css = getComputedStyle(cv).color;
      for (let i = 0; i < BARS; i++) {
        const center = 1 - Math.abs(i - (BARS - 1) / 2) / (BARS / 2);
        const wobble = 0.5 + 0.5 * Math.sin(t * 3.2 + i * 0.55);
        const target =
          (0.08 + lvl * (0.35 + 0.65 * wobble)) * (0.35 + 0.65 * center);
        levels[i] += (target - levels[i]) * 0.25;
        const bh = Math.max(3, levels[i] * h);
        const bw = (w / BARS) * 0.5;
        const x = (i + 0.25) * (w / BARS);
        g.fillStyle = css;
        g.globalAlpha = 0.35 + 0.65 * center;
        g.beginPath();
        g.roundRect(x, (h - bh) / 2, bw, bh, bw / 2);
        g.fill();
      }
      g.globalAlpha = 1;
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [engineRef, active]);

  return (
    <div className="relative flex w-full max-w-[440px] flex-col items-center">
      <div className="relative mb-6 h-40 w-40">
        <div
          className="animate-apex-pulse absolute inset-0 rounded-full blur-2xl"
          style={{
            background: `color-mix(in srgb, ${color} 30%, transparent)`,
          }}
        />
        <div
          ref={orb}
          className="absolute inset-4 rounded-full transition-transform duration-75"
          style={{
            background: `radial-gradient(circle at 35% 30%, #fff 0%, ${color} 38%, color-mix(in srgb, ${color} 30%, #07070a) 100%)`,
            boxShadow: `0 0 60px color-mix(in srgb, ${color} 45%, transparent)`,
          }}
        />
      </div>
      <canvas
        ref={canvas}
        className="h-16 w-full"
        style={{ color }}
        aria-hidden
      />
    </div>
  );
}
