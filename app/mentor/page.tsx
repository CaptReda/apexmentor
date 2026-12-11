"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { CallScreen } from "@/components/CallScreen";

function Mentor() {
  const params = useSearchParams();
  return <CallScreen initialSparring={params.get("sparring") === "1"} />;
}

export default function MentorPage() {
  return (
    <Suspense>
      <Mentor />
    </Suspense>
  );
}
