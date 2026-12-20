"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { Card } from "@tally/shared";
import { useConsoleUI } from "@/components/console-ui";
import { useTally } from "@/components/tally-store";
import { AgentDemoPanel } from "@/components/agent-demo";
import { ApprovalPanel, ChargesTable } from "@/components/charges";
import { BudgetMeter, PhysicalCard, PolicyGate } from "@/components/card";
import { Dialog, EmptyState, ErrorBox, SignatureBadge } from "@/components/ui";
import { CopyButton } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { budgetLeft, relativeTime, usd } from "@/lib/format";

function statusWord(status: Card["status"]): string {
  switch (status) {
    case "ACTIVE":
      return "Open";
    case "PAUSED":
      return "Paused";
    case "REVOKED":
      return "Revoked";
    case "EXPIRED":
      return "Expired";
    case "EXHAUSTED":
      return "Spent";
    default:
      return status;
  }
}

export function AgentWorkspace({ agentId, cardId }: { agentId?: string; cardId?: string }) {
  const {
    agents,
    cards,
    charges,
    loading,
    dataError,
    selectedCardId,
    selectCard,
    refresh,
    pauseCard,
    resumeCard,
    revokeCard,
    rotateAgentKey,
    signatureGate,
    toast,
  } = useTally();
  const { openTab, openReceipt } = useConsoleUI();
  const router = useRouter();

  const resolvedAgentId = useMemo(() => {
    if (agentId) return agentId;
    if (cardId) return cards.find((card) => card.id === cardId)?.agentId ?? null;
    return null;
  }, [agentId, cardId, cards]);

  const agent = agents.find((item) => item.id === resolvedAgentId) ?? null;
  const ownCards = useMemo(
    () => cards.filter((card) => card.agentId === resolvedAgentId),
    [cards, resolvedAgentId],
  );

  const card = useMemo(() => {
    if (cardId) return ownCards.find((item) => item.id === cardId) ?? ownCards[0] ?? null;
    return (
      ownCards.find((item) => item.id === selectedCardId) ?? ownCards.find((item) => item.status === "ACTIVE") ?? ownCards[0] ?? null
    );
  }, [cardId, ownCards, selectedCardId]);

  useEffect(() => {
    if (card && card.id !== selectedCardId) selectCard(card.id);
  }, [card, selectedCardId, selectCard]);

  const cardCharges = useMemo(() => {
    if (!card) return [];
    return charges
      .filter((charge) => charge.cardId === card.id)
      .slice()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [charges, card]);

  const pending = cardCharges.filter((charge) => charge.status === "AWAITING_APPROVAL");

  const [revokeOpen, setRevokeOpen] = useState(false);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokeError, setRevokeError] = useState<{ code: string; message: string } | null>(null);
  const [actionBusy, setActionBusy] = useState<"pause" | "resume" | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const [keyBusy, setKeyBusy] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);

  const togglePause = async () => {
    if (!card) return;
    const action = card.status === "PAUSED" ? "resume" : "pause";
    setActionBusy(action);
    try {
      if (action === "pause") await pauseCard(card.id);
      else await resumeCard(card.id);
    } catch (error) {
      const err =
        error instanceof ApiError
          ? { code: error.code, message: error.sentence }
          : { code: "UNEXPECTED", message: error instanceof Error ? error.message : "Unknown error." };
      toast(`${err.code}: ${err.message}`, "error");
    } finally {
      setActionBusy(null);
    }
  };

  const confirmRevoke = async () => {
    if (!card) return;
    setRevokeBusy(true);
    setRevokeError(null);
    try {
      await revokeCard(card.id);
      setRevokeOpen(false);
    } catch (error) {
      setRevokeError(
        error instanceof ApiError
          ? { code: error.code, message: error.sentence }
          : { code: "UNEXPECTED", message: error instanceof Error ? error.message : "Unknown error." },
      );
    } finally {
      setRevokeBusy(false);
    }
  };

  const rotate = async () => {
    if (!agent) return;
    setKeyBusy(true);
    setKeyError(null);
    setNewKey(null);
    try {
      const key = await rotateAgentKey(agent.id);
      setNewKey(key);
      setKeyOpen(true);
    } catch (error) {
      setKeyError(
        error instanceof ApiError ? error.sentence : error instanceof Error ? error.message : "The key could not be rotated.",
      );
    } finally {
      setKeyBusy(false);
    }
  };

  if (!agent && loading) {
    return (
      <div className="main-body">
        <div className="skeleton" style={{ height: 56, width: "42%" }} />
        <div className="skeleton" style={{ height: 220 }} />
      </div>
    );
  }

  if (!agent) {
    return (
      <div className="main-body">
        <EmptyState
          title={cardId ? "That card isn't on this account." : "That agent isn't on this account."}
          body={
            cardId
              ? "The rail lists every card the API returned for this verified session. The link may come from another session, or the demo data was reset."
              : "The rail lists every agent the API returned for this verified session. The link may come from another session, or the demo data was reset."
          }
          action={
            <Link className="btn btn-sm btn-primary" href="/app">
              Back to all agents
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="main-body">
      <div className="workspace-head">
        <Link className="back-link" href="/app">
          ← All agents
        </Link>
        <div className="agent-hero">
          <span className="agent-hero-mark" aria-hidden="true">
            {agent.emoji || "◈"}
          </span>
          <div className="agent-hero-copy">
            <h1>{agent.name}</h1>
            <p>
              {agent.description || "No note yet"} ·{" "}
              <span className="mono" style={{ fontSize: 10 }}>
                {agent.keyPrefix}…
              </span>
            </p>
          </div>
          <div className="agent-hero-actions">
            <SignatureBadge compact />
            <button
              className="btn btn-sm btn-quiet"
              onClick={() => void rotate()}
              disabled={keyBusy}
              aria-busy={keyBusy}
            >
              {keyBusy ? "Rotating…" : "Rotate key"}
            </button>
            <button className="btn btn-sm btn-primary" onClick={() => openTab(agent.id)}>
              Issue a card
            </button>
          </div>
        </div>
        {keyError ? <p className="field-error">{keyError}</p> : null}
      </div>

      {dataError ? <ErrorBox error={dataError} onRetry={() => void refresh()} /> : null}

      {!card ? (
        <EmptyState
          title={`${agent.name} has no card yet.`}
          body="A card is the budget, the per-purchase cap, the daily cap, the approval line, the merchant list and an expiry. Create one and the agent can start asking."
          action={
            <button className="btn btn-sm btn-primary" onClick={() => openTab(agent.id)}>
              Issue {agent.name} a card
            </button>
          }
        />
      ) : (
        <>
          {ownCards.length > 1 ? (
            <div className="card-switcher" role="group" aria-label="Cards for this agent">
              {ownCards.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={item.id === card.id}
                  onClick={() => {
                    selectCard(item.id);
                    router.replace(`/app/cards/${item.id}`);
                  }}
                >
                  <b>{item.label}</b>
                  <span className="mono">{usd(budgetLeft(item))} left</span>
                </button>
              ))}
            </div>
          ) : null}

          <div className="workspace-grid">
            <div className="card-stack">
              <PhysicalCard card={card} agentName={agent.name} />
              <div className="card-caption">
                <span>{card.maskedNumber}</span>
                <span>{statusWord(card.status)} · {card.chain} · {card.asset}</span>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  className="btn btn-sm btn-quiet"
                  onClick={() => void togglePause()}
                  disabled={
                    actionBusy !== null ||
                    (card.status !== "ACTIVE" && card.status !== "PAUSED")
                  }
                  aria-busy={actionBusy !== null}
                >
                  {actionBusy === "pause"
                    ? "Pausing…"
                    : actionBusy === "resume"
                      ? "Resuming…"
                      : card.status === "PAUSED"
                        ? "Resume card"
                        : "Pause card"}
                </button>
                <button
                  className="btn btn-sm btn-danger"
                  onClick={() => {
                    setRevokeError(null);
                    setRevokeOpen(true);
                  }}
                  disabled={card.status === "REVOKED"}
                >
                  Revoke
                </button>
              </div>
              <p className="signer-note">
                {signatureGate.label}. {signatureGate.detail}
              </p>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <BudgetMeter card={card} />
              <PolicyGate card={card} charges={charges} />
            </div>
          </div>

          {pending.length > 0 ? (
            <section aria-label="Waiting for you">
              <div className="panel-head" style={{ marginBottom: 10 }}>
                <h2 style={{ fontSize: 18, fontWeight: 800 }}>Waiting for you</h2>
                <span className="chip chip-red">{pending.length} above the line</span>
              </div>
              <ApprovalPanel
                charges={pending}
                agents={agents}
                approveUnder={card.limits.autoApproveUnder}
                onOpenReceipt={openReceipt}
              />
            </section>
          ) : null}

          <AgentDemoPanel card={card} agent={agent} firstRun={cardCharges.length === 0} />

          <section aria-label="Recent charges">
            <div className="panel-head" style={{ marginBottom: 10 }}>
              <h2 style={{ fontSize: 18, fontWeight: 800 }}>Recent charges</h2>
              <span className="mono">
                {cardCharges.length} on this card · {charges.length} total
              </span>
            </div>
            {loading && cardCharges.length === 0 ? (
              <div className="skeleton" style={{ height: 90 }} />
            ) : (
              <ChargesTable
                charges={cardCharges}
                agents={agents}
                onOpenReceipt={openReceipt}
                emptyTitle="No purchases yet."
                emptyBody="Use Try it as the agent above — no key needed — or let Claude/MCP ask for a charge. Every decision lands here with a named reason."
              />
            )}
          </section>

          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <Link className="link-cta" href="/app/ledger">
              Full ledger →
            </Link>
            <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
              Last update {relativeTime(new Date().toISOString())} · auto-refresh 4s
            </span>
          </div>
        </>
      )}

      <Dialog
        open={revokeOpen}
        onClose={() => {
          if (revokeBusy) return;
          setRevokeOpen(false);
        }}
        eyebrow="Kill switch"
        title={`Revoke ${card?.label ?? "this card"}?`}
        footer={
          <>
            <button className="btn btn-quiet" onClick={() => setRevokeOpen(false)} disabled={revokeBusy}>
              Keep it
            </button>
            <button
              className="btn btn-danger"
              onClick={() => void confirmRevoke()}
              disabled={revokeBusy}
              aria-busy={revokeBusy}
            >
              {revokeBusy ? "Revoking…" : "Revoke card"}
            </button>
          </>
        }
      >
        <p className="signer-note" style={{ fontSize: 13 }}>
          Every outstanding charge token dies immediately. The agent&apos;s next request fails with{" "}
          <span className="mono">CARD_REVOKED</span>. Queued payments are cancelled and held money is
          released. This cannot be undone.
        </p>
        {revokeError ? (
          <div className="error-box" role="alert">
            <div style={{ display: "grid", gap: 4 }}>
              <span className="code">{revokeError.code}</span>
              <p>{revokeError.message}</p>
            </div>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={keyOpen}
        onClose={() => {
          setKeyOpen(false);
          setNewKey(null);
        }}
        eyebrow="Agent key"
        title="Store this key now"
        footer={
          <button
            className="btn btn-primary"
            onClick={() => {
              setKeyOpen(false);
              setNewKey(null);
            }}
          >
            Done
          </button>
        }
      >
        <div className="key-reveal">
          <span className="micro">New agent API key · shown once</span>
          <code>{newKey}</code>
          <p>
            The previous key stops working immediately. This key can request charges inside this
            agent&apos;s cards; it can never touch the wallet or sign a payment.
          </p>
          {newKey ? <CopyButton value={newKey} label="Copy key" className="btn btn-sm btn-primary" /> : null}
        </div>
      </Dialog>
    </div>
  );
}
