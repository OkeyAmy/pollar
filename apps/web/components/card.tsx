"use client";

import type { Card, Charge } from "@tally/shared";
import { toUnits } from "@tally/shared";
import { useId } from "react";
import { TallyMark } from "@/components/site/mark";
import {
  budgetLeft,
  budgetUsedPct,
  compactUsd,
  dailyCommitted,
  expiryLabel,
  expiryWords,
  limitLadder,
  usd,
} from "@/lib/format";

/* ── a faint guilloche: the only texture on the card ─────────────────────── */

function Guilloche() {
  const rawId = useId();
  const id = `g${rawId.replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <svg className="card-guilloche" aria-hidden="true" focusable="false">
      <defs>
        <pattern
          id={id}
          width="96"
          height="96"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(24)"
        >
          <g fill="none" stroke="currentColor" strokeWidth="0.7">
            <ellipse cx="48" cy="48" rx="46" ry="22" />
            <ellipse cx="48" cy="48" rx="38" ry="30" />
            <ellipse cx="48" cy="48" rx="22" ry="38" />
            <ellipse cx="48" cy="48" rx="30" ry="46" />
            <circle cx="48" cy="48" r="40" />
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

/* ── the card object ─────────────────────────────────────────────────────── */

export function PhysicalCard({
  card,
  agentName,
  mini = false,
}: {
  card: Card;
  agentName?: string | null;
  mini?: boolean;
}) {
  const paused = card.status === "PAUSED";
  const revoked = card.status === "REVOKED";
  const expired = card.status === "EXPIRED";
  const exhausted = card.status === "EXHAUSTED";
  const band = paused ? "PAUSED" : expired ? "EXPIRED" : exhausted ? "SPENT" : null;
  const holder = agentName ?? card.label;

  return (
    <div
      className={`card-object${mini ? " is-mini" : ""}${revoked ? " is-revoked" : ""}`}
      role="img"
      aria-label={`${card.label}. ${card.maskedNumber}. ${card.status.toLowerCase()}. Expires ${expiryWords(card.expiresAt)}.`}
    >
      <span className="card-rail" aria-hidden="true" />
      <Guilloche />
      <div className="card-face">
        <div className="card-top">
          <div className="card-brand">
            <b>tally</b>
            <span>{mini ? "Agent card" : "Agent spend card"}</span>
          </div>
          <span className="card-chain">
            {card.chain} · {card.allowedAsset === "ANY" ? "USDC/XLM" : card.allowedAsset}
          </span>
        </div>

        <div>
          <div className="card-chip" aria-hidden="true" />
        </div>

        <div className="card-num">{card.maskedNumber}</div>

        <div className="card-bottom">
          <div className="card-holder">
            <span>Cardholder</span>
            <b>{holder}</b>
          </div>
          <div className="card-exp">
            <span>Expires</span>
            <b>{expiryLabel(card.expiresAt)}</b>
          </div>
        </div>
      </div>

      <span className="card-emblem" aria-hidden="true">
        <TallyMark />
      </span>
      <span className="card-dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>

      {band ? (
        <div className="card-status-band">
          <span>{band}</span>
        </div>
      ) : null}
      {revoked ? (
        <div className="card-void">
          <b>VOID</b>
        </div>
      ) : null}
    </div>
  );
}

/* ── budget meter: spent / held / left ───────────────────────────────────── */

export function BudgetMeter({ card }: { card: Card }) {
  const total = toUnits(card.budget.total);
  const spent = toUnits(card.budget.spent);
  const reserved = toUnits(card.budget.reserved);
  const left = budgetLeft(card);

  const pct = (units: bigint) =>
    total === 0n ? 0 : Math.min(100, Math.max(0, Number((units * 10000n) / total) / 100));

  const spentPct = pct(spent);
  const reservedPct = pct(reserved);
  const leftPct = Math.max(0, 100 - spentPct - reservedPct);

  return (
    <div className="meter">
      <div className="meter-top">
        <div className="meter-left">
          <span className="micro">Left to spend</span>
          <div className="meter-big">
            {usd(left)}
            <small>of {usd(card.budget.total)}</small>
          </div>
        </div>
        <div style={{ textAlign: "right", display: "grid", gap: 4 }}>
          <span className="micro">Expires</span>
          <span className="mono" style={{ fontSize: 12 }}>
            {expiryWords(card.expiresAt)}
          </span>
          <span className="mono muted" style={{ fontSize: 10 }}>
            {expiryLabel(card.expiresAt)}
          </span>
        </div>
      </div>

      <div
        className="meter-bar"
        role="img"
        aria-label={`Budget: ${usd(card.budget.spent)} paid, ${usd(card.budget.reserved)} on hold, ${usd(left)} left of ${usd(card.budget.total)}.`}
      >
        <div className="meter-seg spent" style={{ width: `${spentPct}%` }} />
        <div className="meter-seg reserved" style={{ width: `${reservedPct}%` }} />
        <div className="meter-seg left" style={{ width: `${leftPct}%` }} />
      </div>

      <div className="meter-nums">
        <div className="stat">
          <span>Paid</span>
          <b>{usd(card.budget.spent)}</b>
        </div>
        <div className="stat">
          <span>On hold</span>
          <b>{usd(card.budget.reserved)}</b>
        </div>
        <div className="stat">
          <span>Left</span>
          <b>{usd(left)}</b>
        </div>
        <div className="stat">
          <span>Total</span>
          <b>{usd(card.budget.total)}</b>
        </div>
      </div>

      <div className="meter-foot">
        <span>
          {usd(card.budget.spent)} paid · {usd(card.budget.reserved)} on hold · {usd(left)} left
        </span>
        <span className="mono">{budgetUsedPct(card).toFixed(1)}% committed</span>
      </div>
    </div>
  );
}

/* ── the policy ladder: four numbers, four scopes ────────────────────────── */

export function PolicyGate({ card, charges }: { card: Card; charges: Charge[] }) {
  const daily = dailyCommitted(charges, card.id);
  const left = budgetLeft(card);
  const ladder = limitLadder(card);

  return (
    <section className="meter" aria-label="Spending limits">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <span className="micro">What this card can spend</span>
        <span className={ladder.ok ? "chip chip-ok" : "chip chip-red"}>
          {ladder.ok ? "Ladder valid" : "Ladder broken"}
        </span>
      </div>

      <div className="limit-grid">
        <div className="limit-cell">
          <span>Max per purchase</span>
          <b>{usd(card.limits.perCharge)}</b>
          <small>one purchase, hard cap</small>
        </div>
        <div className="limit-cell">
          <span>Daily cap</span>
          <b>{usd(card.limits.daily)}</b>
          <small>
            {usd(daily)} used · last 24h, including holds
          </small>
        </div>
        <div className="limit-cell">
          <span>Card budget</span>
          <b>{usd(card.budget.total)}</b>
          <small>{usd(left)} left</small>
        </div>
        <div className="limit-cell">
          <span>Needs you above</span>
          <b>{usd(card.limits.autoApproveUnder)}</b>
          <small>below it, Tally doesn&apos;t ask — your wallet still signs</small>
        </div>
      </div>

      <div className="ladder-check">
        <span className="chip chip-quiet mono">
          {compactUsd(card.limits.autoApproveUnder)} ≤ {compactUsd(card.limits.perCharge)} ≤{" "}
          {compactUsd(card.limits.daily)} ≤ {compactUsd(card.budget.total)}
        </span>
      </div>

      {!ladder.ok ? (
        <div className="field-error" role="status">
          {ladder.warnings.join(" ")}
        </div>
      ) : null}
    </section>
  );
}
