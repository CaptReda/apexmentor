"use client";

import { Lock } from "lucide-react";
import { useState } from "react";
import { PrimaryButton, inputCls } from "./ui";

export function LockScreen({ onUnlock }: { onUnlock: (key: string) => Promise<boolean> }) {
  const [key, setKey] = useState("");
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto flex min-h-dvh max-w-[420px] flex-col justify-center px-6">
      <div className="mb-8 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.06] ring-1 ring-line">
        <Lock size={20} className="text-accent" />
      </div>
      <h1 className="text-[28px] font-semibold tracking-[-0.02em]">APEX is locked</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-mute">Enter the access key you set as APEX_ACCESS_KEY on the server. It&apos;s stored only on this device.</p>
      <form
        className="mt-8"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const ok = await onUnlock(key.trim());
          setBusy(false);
          setErr(!ok);
        }}
      >
        <input
          type="password"
          autoComplete="current-password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="Access key"
          className={inputCls}
          aria-label="Access key"
        />
        {err && <p className="mt-2 text-[13px] text-off">That key was rejected.</p>}
        <PrimaryButton type="submit" className="mt-4" disabled={!key || busy}>
          {busy ? "Checking…" : "Unlock"}
        </PrimaryButton>
      </form>
    </div>
  );
}
