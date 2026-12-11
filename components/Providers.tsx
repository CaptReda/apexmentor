"use client";

import { useEffect, type ReactNode } from "react";
import { StoreProvider } from "@/lib/store";
import { BottomNav } from "./BottomNav";
import { AuthScreen } from "./AuthScreen";

function Splash() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5">
      <div className="relative h-16 w-16">
        <div className="animate-apex-pulse absolute inset-0 rounded-full bg-accent/20 blur-xl" />
        <svg viewBox="0 0 64 64" className="relative h-16 w-16">
          <path d="M32 8 L56 54 H44 L32 30 L20 54 H8 Z" fill="var(--color-accent)" />
        </svg>
      </div>
      <div className="text-[11px] font-semibold uppercase tracking-[0.3em] text-dim">APEX Mentor</div>
    </div>
  );
}

function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      /* offline shell is a progressive enhancement */
    });
  }, []);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <StoreProvider fallback={<Splash />} auth={({ health, onAuthed }) => <AuthScreen health={health} onAuthed={onAuthed} />}>
      <ServiceWorkerRegistrar />
      <main className="pb-nav mx-auto w-full max-w-[520px] px-4">{children}</main>
      <BottomNav />
    </StoreProvider>
  );
}
