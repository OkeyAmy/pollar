"use client";

import { useParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { AgentWorkspace } from "@/components/console/agent-workspace";

export default function CardPage() {
  const params = useParams<{ id: string }>();
  const cardId = typeof params?.id === "string" ? params.id : Array.isArray(params?.id) ? params.id[0] : null;

  return (
    <AppShell>
      <AgentWorkspace cardId={cardId ?? undefined} />
    </AppShell>
  );
}
