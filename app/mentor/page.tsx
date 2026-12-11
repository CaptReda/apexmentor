"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { CallScreen } from "@/components/CallScreen";

function Mentor() {
  const params = useSearchParams();
  return <CallScreen key={params.get("incoming") ?? "manual"} initialSparring={params.get("sparring") === "1"} incomingId={params.get("incoming")} />;
}

export default function MentorPage() {
  return (
    <Suspense>
      <Mentor />
    </Suspense>
  );
}
