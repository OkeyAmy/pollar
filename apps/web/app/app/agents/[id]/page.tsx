"use client";

import { useParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { AgentWorkspace } from "@/components/console/agent-workspace";

export default function AgentPage() {
  const params = useParams<{ id: string }>();
  const agentId = typeof params?.id === "string" ? params.id : Array.isArray(params?.id) ? params.id[0] : null;

  return (
    <AppShell>
      <AgentWorkspace agentId={agentId ?? undefined} />
    </AppShell>
  );
}
