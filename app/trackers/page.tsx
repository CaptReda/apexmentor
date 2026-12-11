"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { BodyTracker } from "@/components/BodyTracker";
import { CoursesPipeline } from "@/components/CoursesPipeline";
import { SpanishLab } from "@/components/SpanishLab";
import { StudyTracker } from "@/components/StudyTracker";
import { PageHeader, cx } from "@/components/ui";

const TABS = [
  { id: "step1", label: "Step 1" },
  { id: "peds", label: "Peds" },
  { id: "body", label: "Body" },
  { id: "spanish", label: "Spanish" },
  { id: "cv", label: "CV" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function toTab(t: string | null): Tab {
  return (TABS.find((x) => x.id === t)?.id ?? "step1") as Tab;
}

export default function TrackersPage() {
  return (
    <Suspense>
      <Trackers />
    </Suspense>
  );
}

function Trackers() {
  const params = useSearchParams();
  const urlTab = toTab(params.get("tab"));
  const [tab, setTab] = useState<Tab>(urlTab);
  const [seenUrlTab, setSeenUrlTab] = useState<Tab>(urlTab);
  if (urlTab !== seenUrlTab) {
    // A deep link (e.g. from the Pillar grid) changed the query — follow it.
    setSeenUrlTab(urlTab);
    setTab(urlTab);
  }

  const select = (t: Tab) => {
    setTab(t);
    window.history.replaceState(null, "", `/trackers?tab=${t}`);
    window.scrollTo({ top: 0 });
  };

  return (
    <div>
      <PageHeader eyebrow="Deep trackers" title="Trackers" />
      <div className="sticky top-0 z-30 -mx-4 bg-ink/85 px-4 pb-3 pt-1 backdrop-blur-xl" style={{ paddingTop: "max(var(--safe-top), 4px)" }}>
        <div className="flex rounded-full bg-white/[0.05] p-1 ring-1 ring-line">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => select(t.id)}
              className={cx("flex-1 rounded-full py-2 text-[12.5px] font-medium transition", tab === t.id ? "bg-accent text-accent-ink" : "text-mute")}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div key={tab} className="animate-rise">
        {tab === "step1" && <StudyTracker track="step1" />}
        {tab === "peds" && <StudyTracker track="peds" />}
        {tab === "body" && <BodyTracker />}
        {tab === "spanish" && <SpanishLab />}
        {tab === "cv" && <CoursesPipeline />}
      </div>
    </div>
  );
}
