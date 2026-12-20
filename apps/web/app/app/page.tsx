"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Overview } from "@/components/console/overview";

function ConsoleRoute() {
  const params = useSearchParams();
  const charge = params.get("charge");
  // Deep links from the agent/CLI open the charge drawer on the overview; the
  // receipt is still readable without changing the selected agent.
  return (
    <AppShell>
      <Overview focusChargeId={charge} />
    </AppShell>
  );
}

function Loading() {
  return (
    <div className="app">
      <main id="main" className="main">
        <div className="skeleton" style={{ height: 48, width: "40%", marginBottom: 20 }} />
        <div className="skeleton" style={{ height: 180 }} />
      </main>
    </div>
  );
}

export default function ConsolePage() {
  return (
    <Suspense fallback={<Loading />}>
      <ConsoleRoute />
    </Suspense>
  );
}
