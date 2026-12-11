"use client";

import { useState } from "react";
import { authenticate, type Health } from "@/lib/client/api";
import { PrimaryButton, cx, inputCls } from "./ui";

type Mode = "login" | "signup";

export function AuthScreen({ health, onAuthed }: { health: Health | null; onAuthed: () => void }) {
  const [mode, setMode] = useState<Mode>("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [invite, setInvite] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const offline = health === null;
  const accountsOff = health !== null && !health.accounts;
  const signup = mode === "signup";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await authenticate(mode, { email: email.trim(), password, ...(signup ? { name: name.trim(), invite: invite.trim() } : {}) });
      onAuthed();
    } catch (x) {
      setErr((x as Error).message || "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pt-safe mx-auto flex min-h-dvh max-w-[420px] flex-col justify-center px-6 pb-10">
      <svg viewBox="0 0 64 64" className="mb-7 h-11 w-11" aria-hidden>
        <path d="M32 8 L56 54 H44 L32 30 L20 54 H8 Z" fill="var(--color-accent)" />
      </svg>
      <h1 className="text-[28px] font-semibold tracking-[-0.02em]">{signup ? "Create your account" : "Welcome back"}</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-mute">
        {signup
          ? "APEX starts empty. After you sign up, tap the mic and tell your mentor what you're working toward — it sets everything up."
          : "Sign in to pick up where you left off on any device."}
      </p>

      {offline && <p className="mt-6 rounded-2xl bg-off/10 px-4 py-3 text-[13px] text-off">Can&apos;t reach the server. Check your connection and reopen the app.</p>}
      {accountsOff && <p className="mt-6 rounded-2xl bg-watch/10 px-4 py-3 text-[13px] text-watch">Accounts need Supabase configured on the server.</p>}

      <div className="mt-7 grid grid-cols-2 gap-1 rounded-2xl bg-white/[0.04] p-1 ring-1 ring-line" role="tablist">
        {(["signup", "login"] as Mode[]).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => {
              setMode(m);
              setErr(null);
            }}
            className={cx("rounded-xl py-2 text-[13px] font-medium transition", mode === m ? "bg-white/[0.08] text-fg" : "text-mute")}
          >
            {m === "signup" ? "Sign up" : "Sign in"}
          </button>
        ))}
      </div>

      <form className="mt-5 flex flex-col gap-3" onSubmit={submit}>
        {signup && (
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Your first name" autoComplete="given-name" aria-label="First name" />
        )}
        <input
          className={inputCls}
          type="email"
          inputMode="email"
          autoCapitalize="none"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email"
          autoComplete="email"
          aria-label="Email"
          required
        />
        <input
          className={inputCls}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={signup ? "Password (8+ characters)" : "Password"}
          autoComplete={signup ? "new-password" : "current-password"}
          aria-label="Password"
          minLength={signup ? 8 : undefined}
          required
        />
        {signup && health?.inviteRequired && (
          <input
            className={inputCls}
            value={invite}
            onChange={(e) => setInvite(e.target.value)}
            placeholder="Invite code"
            autoCapitalize="none"
            autoComplete="off"
            aria-label="Invite code"
            required
          />
        )}
        {err && <p className="text-[13px] text-off">{err}</p>}
        <PrimaryButton type="submit" className="mt-1" disabled={busy || offline || accountsOff || !email || !password}>
          {busy ? (signup ? "Creating account…" : "Signing in…") : signup ? "Create account" : "Sign in"}
        </PrimaryButton>
      </form>
      {signup && health?.inviteRequired && <p className="mt-4 text-[12px] leading-relaxed text-dim">APEX is invite-only. Ask the person who runs this app for the code.</p>}
    </div>
  );
}
