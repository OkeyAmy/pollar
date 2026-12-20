"use client";

import { usePollar } from "@pollar/react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo } from "react";
import type { Agent, Card, Charge } from "@tally/shared";
import { fromUnits, toUnits } from "@tally/shared";
import { useConsoleUI } from "@/components/console-ui";
import { useTally } from "@/components/tally-store";
import { StartHereStrip } from "@/components/agent-demo";
import { CopyButton, EmptyState, SignatureBadge } from "@/components/ui";
import { WalletHistory } from "@/components/console/wallet-history";
import { X402Rails } from "@/components/console/x402-rails";
import { budgetLeft, chargeStatusLabel, decisionSentence, relativeTime, shortHash, usd } from "@/lib/format";

function sumMoney(values: string[]): string {
  let total = 0n;
  for (const value of values) total += toUnits(value);
  return fromUnits(total);
}

function agentCards(agent: Agent, cards: Card[]): Card[] {
  return cards.filter((card) => card.agentId === agent.id);
}

function lastCharge(agent: Agent, charges: Charge[]): Charge | null {
  const list = charges
    .filter((charge) => charge.agentId === agent.id)
    .slice()
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return list[0] ?? null;
}

function markClass(index: number): string {
  const classes = ["agent-mark", "agent-mark is-dark", "agent-mark is-pink"];
  return classes[index % classes.length];
}

function AgentCard({
  agent,
  index,
  cards,
  charges,
  onOpen,
}: {
  agent: Agent;
  index: number;
  cards: Card[];
  charges: Charge[];
  onOpen: () => void;
}) {
  const own = agentCards(agent, cards);
  const total = sumMoney(own.map((card) => card.budget.total));
  const left = sumMoney(own.map((card) => budgetLeft(card)));
  const pct =
    Number(toUnits(left)) === 0 && Number(toUnits(total)) === 0
      ? 0
      : Math.min(100, Math.max(0, (Number(toUnits(left)) / Math.max(1, Number(toUnits(total)))) * 100));
  const pending = charges.filter(
    (charge) => charge.agentId === agent.id && charge.status === "AWAITING_APPROVAL",
  ).length;
  const latest = lastCharge(agent, charges);

  return (
    <button className="agent-card" onClick={onOpen} type="button">
      <div className="agent-card-head">
        <span className={markClass(index)} aria-hidden="true">
          {agent.emoji || "◈"}
        </span>
        <div className="agent-card-title">
          <span className="agent-name">{agent.name}</span>
          <span className="agent-desc">{agent.description || "No note yet"}</span>
        </div>
        <span className="agent-card-status">
          <span
            className={`chip ${agent.status === "ACTIVE" ? "chip-ok" : agent.status === "PAUSED" ? "chip-quiet" : "chip-red"}`}
          >
            <span
              className={`dot ${agent.status === "ACTIVE" ? "dot-live" : agent.status === "PAUSED" ? "dot-muted" : "dot-red"}`}
              aria-hidden="true"
            />
            {agent.status === "ACTIVE" ? "Active" : agent.status === "PAUSED" ? "Paused" : "Revoked"}
          </span>
        </span>
      </div>

      <div className="agent-budget">
        <span className="agent-budget-big">
          {own.length === 0 ? "—" : usd(left)}
          <small>{own.length === 0 ? "no card yet" : `of ${usd(total)}`}</small>
        </span>
        <span className="mono" style={{ fontSize: 9, color: "var(--muted)" }}>
          {own.length} {own.length === 1 ? "card" : "cards"}
        </span>
      </div>

      <div className="agent-bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </div>

      <div className="agent-card-foot">
        <span>
          {pending > 0 ? `${pending} waiting on you` : latest ? `${chargeStatusLabel(latest.status)} · ${relativeTime(latest.createdAt)}` : "No charges yet"}
        </span>
        <span>Open →</span>
      </div>
    </button>
  );
}

function ActivityRow({
  charge,
  agent,
  onOpen,
}: {
  charge: Charge;
  agent: Agent | null;
  onOpen: () => void;
}) {
  return (
    <button className="activity-row" onClick={onOpen} type="button">
      <span className="activity-icon" aria-hidden="true">
        {charge.status === "SETTLED"
          ? "✓"
          : charge.status === "AWAITING_APPROVAL"
            ? "!"
            : charge.status === "QUEUED" || charge.status === "SIGNING"
              ? "…"
              : "×"}
      </span>
      <span className="activity-main">
        <b>{charge.merchantName || charge.merchantId}</b>
        <span>
          {agent?.name ?? "agent"} · {decisionSentence(charge)}
          {charge.receipt ? ` · ${shortHash(charge.receipt.hash, 4, 4)}` : ""}
        </span>
      </span>
      <span className="activity-amount">
        {usd(charge.amount)}
        <small>{chargeStatusLabel(charge.status)}</small>
      </span>
    </button>
  );
}

export function Overview({ focusChargeId }: { focusChargeId?: string | null }) {
  const router = useRouter();
  const { agents, cards, charges, loading, health, signatureGate } = useTally();
  const { openAgent, openTab, openReceipt } = useConsoleUI();
  const { wallet, wallets, walletBalance, appConfig } = usePollar();
  const stellarWallet = wallets.find((item) => item.chain === "STELLAR") ?? null;
  const stellarUsdc =
    walletBalance.step === "loaded"
      ? walletBalance.data.balances.find(
          (record) => record.chain === "STELLAR" && record.code === "USDC",
        )?.balance ?? "0"
      : "—";

  const deepCharge = focusChargeId ? charges.find((charge) => charge.id === focusChargeId) ?? null : null;

  useEffect(() => {
    if (deepCharge) openReceipt(deepCharge);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepCharge?.id]);

  const recent = useMemo(
    () =>
      charges
        .slice()
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 8),
    [charges],
  );

  const agentById = useMemo(() => new Map(agents.map((agent) => [agent.id, agent])), [agents]);
  const pending = charges.filter((charge) => charge.status === "AWAITING_APPROVAL").length;

  return (
    <>
      <header className="main-head">
        <div>
          <span className="micro">Workspace</span>
          <h1>Pick an agent.</h1>
          <div className="sub">
            <span>Each agent gets its own card, budget and rules. Nothing is shared by default.</span>
          </div>
        </div>
        <div className="main-head-actions">
          <SignatureBadge compact />
          <button className="btn btn-sm btn-quiet" onClick={openAgent}>
            New agent
          </button>
          <button className="btn btn-sm btn-primary" onClick={() => openTab(null)}>
            Issue a card
          </button>
        </div>
      </header>

      <div className="main-body">
        {agents.length === 0 ? (
          <>
            <StartHereStrip hasAgent={false} hasCard={false} />
            <EmptyState
              title="No agents yet."
              body="An agent gets a key that can only ask for charges. It never sees your wallet. Create one, then issue it a card with a budget and a store list."
              action={
                <button className="btn btn-sm btn-primary" onClick={openAgent}>
                  Create your first agent
                </button>
              }
            />
          </>
        ) : (
          <div className="agent-grid">
            {agents.map((agent, index) => (
              <AgentCard
                key={agent.id}
                agent={agent}
                index={index}
                cards={cards}
                charges={charges}
                onOpen={() => router.push(`/app/agents/${agent.id}`)}
              />
            ))}
            <button className="new-agent-card" onClick={openAgent} type="button">
              <span className="new-agent-plus" aria-hidden="true">
                +
              </span>
              <b>New agent</b>
              <span>Give another agent its own key and its own budget.</span>
            </button>
          </div>
        )}

        {cards.length === 0 && agents.length > 0 ? (
          <StartHereStrip hasAgent hasCard={false} />
        ) : null}

        <section className="panel" aria-label="Stellar wallet history">
          <div className="panel-head">
            <h2>Stellar wallet history</h2>
            <span className="mono">DEVNET · RPC</span>
          </div>
          <WalletHistory />
        </section>

        <section className="panel" aria-label="x402 rails">
          <div className="panel-head">
            <h2>x402 rails</h2>
            <span className="mono">STELLAR · HOSTED FACILITATORS</span>
          </div>
          <X402Rails />
        </section>

        <div className="overview-grid">
          <section className="panel" aria-label="Recent activity">
            <div className="panel-head">
              <h2>Recent activity</h2>
              <span className="mono">{charges.length} charges</span>
            </div>
            {loading && charges.length === 0 ? (
              <div className="skeleton" style={{ height: 120 }} />
            ) : recent.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>
                Nothing yet. Open an agent, then press one of the demo buttons. Every request lands
                here with a named reason.
              </p>
            ) : (
              <div className="activity-list">
                {recent.map((charge) => (
                  <ActivityRow
                    key={charge.id}
                    charge={charge}
                    agent={agentById.get(charge.agentId) ?? null}
                    onOpen={() => openReceipt(charge)}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="panel" aria-label="Guardrails">
            <div className="panel-head">
              <h2>Guardrails</h2>
              <span className="mono">{health?.mode === "mainnet" ? "mainnet" : "devnet"}</span>
            </div>
            <div className="wallet-address">
              <span className="micro">Stellar wallet · testnet</span>
              <code>{stellarWallet?.address ?? "not provisioned"}</code>
              {stellarWallet ? (
                <CopyButton
                  value={stellarWallet.address}
                  label="Copy address"
                  className="btn btn-sm btn-quiet"
                />
              ) : null}
            </div>
            <div className="guardrail-row">
              <span>Signer</span>
              <b>
                <span className={`dot ${health?.signerOnline ? "dot-live" : "dot-muted"}`} aria-hidden="true" />{" "}
                {health?.signerOnline ? "online" : "not connected"}
              </b>
            </div>
            <div className="guardrail-row">
              <span>Wallet approval</span>
              <b>{signatureGate.label}</b>
            </div>
            <div className="guardrail-row">
              <span>Stellar chain</span>
              <b>
                {appConfig?.application?.chains?.includes("STELLAR")
                  ? "enabled"
                  : appConfig
                    ? "not enabled in Pollar"
                    : "reading…"}
              </b>
            </div>
            <div className="guardrail-row">
              <span>Stellar USDC</span>
              <b className="mono">{stellarUsdc}</b>
            </div>
            <div className="guardrail-row">
              <span>Waiting on you</span>
              <b>{pending === 0 ? "nothing" : `${pending} charge${pending === 1 ? "" : "s"}`}</b>
            </div>
            <div className="guardrail-row">
              <span>Session</span>
              <b className="mono">{wallet ? "this browser" : "waiting for Pollar"}</b>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="btn btn-sm btn-quiet" onClick={() => router.push("/app/ledger")}>
                Open ledger
              </button>
              <button className="btn btn-sm btn-quiet" onClick={() => router.push("/app/setup")}>
                Setup
              </button>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
