"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { Card } from "@tally/shared";
import { fromUnits, toUnits } from "@tally/shared";
import { useTally } from "@/components/tally-store";
import { useConsoleUI } from "@/components/console-ui";
import { Brand } from "@/components/site/site-shell";
import { WalletStrip } from "@/components/console/wallet-strip";
import { budgetLeft, usd } from "@/lib/format";

const NAV = [
  { href: "/app", label: "Agents", n: "01" },
  { href: "/app/ledger", label: "Ledger", n: "02" },
  { href: "/app/setup", label: "Setup", n: "03" },
];

function cardsOf(agentId: string, cards: Card[]): Card[] {
  return cards.filter((card) => card.agentId === agentId);
}

function totalLeft(cards: Card[]): string {
  let units = 0n;
  for (const card of cards) units += toUnits(budgetLeft(card));
  return fromUnits(units);
}

export function Rail() {
  const pathname = usePathname();
  const router = useRouter();
  const { agents, cards, user, signOut, health } = useTally();
  const { openAgent } = useConsoleUI();

  const activeAgentId =
    pathname.startsWith("/app/agents/")
      ? pathname.split("/")[3] ?? null
      : pathname.startsWith("/app/cards/")
        ? cards.find((card) => card.id === pathname.split("/")[3])?.agentId ?? null
        : null;

  return (
    <nav className="rail" aria-label="Console">
      <div className="rail-brand">
        <Brand />
        <span className="chip chip-quiet mono">{health?.mode === "mainnet" ? "mainnet" : "devnet"}</span>
        <label className="icon-btn rail-close" htmlFor="rail-toggle" aria-label="Close navigation">
          ×
        </label>
      </div>

      <div className="rail-nav">
        {NAV.map((item) => {
          const active = item.href === "/app" ? pathname === "/app" : pathname === item.href;
          return (
            <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
              <span>{item.label}</span>
              <span className="n">{item.n}</span>
            </Link>
          );
        })}
      </div>

      <div className="rail-section" style={{ flex: 1, minHeight: 0 }}>
        <div className="rail-section-head">
          <span className="micro">Agents · {agents.length}</span>
          <button className="rail-add" onClick={openAgent}>
            + New
          </button>
        </div>
        <div className="rail-agents">
          {agents.length === 0 ? (
            <p className="signer-note" style={{ padding: "4px" }}>
              No agents. Create one to get a key.
            </p>
          ) : (
            agents.map((agent) => {
              const own = cardsOf(agent.id, cards);
              const count = own.length;
              const left = totalLeft(own);
              return (
                <button
                  key={agent.id}
                  className="rail-agent"
                  aria-current={agent.id === activeAgentId ? "page" : undefined}
                  onClick={() => router.push(`/app/agents/${agent.id}`)}
                >
                  <span className="rail-agent-mark" aria-hidden="true">
                    {agent.emoji || "◈"}
                  </span>
                  <span className="rail-agent-copy">
                    <span className="rail-agent-name">{agent.name}</span>
                    <span className="rail-agent-budget">
                      {count === 0 ? "no card" : `${usd(left)} left`}
                    </span>
                  </span>
                  <span className="count">{count}</span>
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="rail-foot">
        <WalletStrip />
        <div className="rail-user">
          <b>{user?.name ?? user?.email ?? "Signed in"}</b>
          <span>{user?.email ?? "no email"}</span>
        </div>
        <button
          className="btn btn-sm btn-quiet"
          onClick={async () => {
            await signOut();
            router.replace("/");
          }}
        >
          Sign out
        </button>
      </div>
    </nav>
  );
}
