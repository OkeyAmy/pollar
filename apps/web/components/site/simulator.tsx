"use client";

import { useMemo, useState } from "react";

const BUDGET = 25;
const PER_CHARGE = 5;
const DAILY = 10;
const APPROVAL = 3;

const MERCHANTS = [
  { id: "exa", name: "Soroban RPC", detail: "Stellar RPC credits" },
  { id: "firecrawl", name: "Firecrawl", detail: "web data" },
  { id: "other", name: "Somewhere else", detail: "not on the card" },
] as const;

type MerchantId = (typeof MERCHANTS)[number]["id"];

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function Simulator() {
  const [amount, setAmount] = useState("2.50");
  const [merchant, setMerchant] = useState<MerchantId>("exa");

  const cents = useMemo(() => {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.round(n * 100);
  }, [amount]);

  const decision = useMemo(() => {
    if (cents === null) {
      return {
        tone: "blocked" as const,
        verdict: "No charge",
        code: "AMOUNT_INVALID",
        sentence: "Enter an amount above zero. The API rejects everything else.",
        approval: false,
        perCharge: false,
        merchant: false,
        daily: false,
        budget: false,
      };
    }
    const merchantOk = merchant !== "other";
    const perCharge = cents <= PER_CHARGE * 100;
    const daily = cents <= DAILY * 100;
    const budget = cents <= BUDGET * 100;
    if (!merchantOk) {
      return {
        tone: "blocked" as const,
        verdict: "Blocked",
        code: "MERCHANT_NOT_ALLOWED",
        sentence: "This store is not on the card. The money never moves.",
        approval: false,
        perCharge,
        merchant: false,
        daily,
        budget,
      };
    }
    if (!budget) {
      return {
        tone: "blocked" as const,
        verdict: "Blocked",
        code: "AMOUNT_ABOVE_BUDGET",
        sentence: `The card has ${money(BUDGET * 100)} in total. This charge is larger than the budget.`,
        approval: false,
        perCharge,
        merchant: true,
        daily,
        budget: false,
      };
    }
    if (!daily) {
      return {
        tone: "blocked" as const,
        verdict: "Blocked",
        code: "AMOUNT_ABOVE_DAILY_LIMIT",
        sentence: "This would cross today's cap. The daily limit counts holds as well as settled charges.",
        approval: false,
        perCharge,
        merchant: true,
        daily: false,
        budget: true,
      };
    }
    if (!perCharge) {
      return {
        tone: "blocked" as const,
        verdict: "Blocked",
        code: "AMOUNT_ABOVE_PER_CHARGE",
        sentence: `One charge cannot exceed ${money(PER_CHARGE * 100)}. It is stopped before your wallet is asked.`,
        approval: false,
        perCharge: false,
        merchant: true,
        daily: true,
        budget: true,
      };
    }
    if (cents > APPROVAL * 100) {
      return {
        tone: "attention" as const,
        verdict: "Needs you",
        code: "OK_APPROVAL_REQUIRED",
        sentence: "Above your approval line. Tally holds it until you say yes; your wallet still signs.",
        approval: true,
        perCharge: true,
        merchant: true,
        daily: true,
        budget: true,
      };
    }
    return {
      tone: "ok" as const,
      verdict: "Approved",
      code: "OK",
      sentence: "Under your approval line. The token is issued and your wallet signs the exact payment.",
      approval: true,
      perCharge: true,
      merchant: true,
      daily: true,
      budget: true,
    };
  }, [cents, merchant]);

  const left =
    decision.tone === "blocked" || cents === null
      ? BUDGET * 100
      : Math.max(0, BUDGET * 100 - cents);
  const merchantName = MERCHANTS.find((m) => m.id === merchant)?.name ?? "a merchant";

  const checks = [
    { label: "Merchant allowlist", state: decision.merchant ? "pass" : "fail" },
    { label: `Per-charge cap ${money(PER_CHARGE * 100)}`, state: decision.perCharge ? "pass" : "fail" },
    { label: `Daily cap ${money(DAILY * 100)}`, state: decision.daily ? "pass" : "fail" },
    {
      label: `Approval line ${money(APPROVAL * 100)}`,
      state:
        decision.tone === "blocked"
          ? "skip"
          : decision.code === "OK_APPROVAL_REQUIRED"
            ? "attention"
            : "pass",
    },
    { label: `Card budget ${money(BUDGET * 100)}`, state: decision.budget ? "pass" : "fail" },
  ];

  return (
    <div className="sim-card card glass">
      <div className="sim-sentence">
        A{" "}
        <span className="sim-input">
          <span aria-hidden="true">$</span>
          <input
            aria-label="Charge amount in dollars"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(/[^0-9.]/g, ""))}
            onFocus={(event) => event.currentTarget.select()}
          />
        </span>{" "}
        charge at <span className="sim-merchant">{merchantName}</span>.
      </div>

      <div className="sim-controls">
        <span className="muted">Try</span>
        {["2.50", "4.00", "9.00"].map((value) => (
          <button
            key={value}
            type="button"
            className="chip chip-mono"
            aria-pressed={amount === value}
            onClick={() => setAmount(value)}
          >
            ${value}
          </button>
        ))}
      </div>

      <div className="sim-controls">
        <span className="muted">Store</span>
        <div className="seg" role="group" aria-label="Merchant">
          {MERCHANTS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={merchant === item.id}
              onClick={() => setMerchant(item.id)}
              title={item.detail}
            >
              {item.name}
            </button>
          ))}
        </div>
      </div>

      <div className={`sim-result is-${decision.tone}`} role="status" aria-live="polite">
        <div className="sim-result-head">
          <span className="sim-verdict">{decision.verdict}</span>
          <span className="mono sim-code">{decision.code}</span>
        </div>
        <p className="sim-explain">{decision.sentence}</p>

        <ul className="sim-checks">
          {checks.map((check) => (
            <li key={check.label} className={`sim-check is-${check.state}`}>
              <span className="sim-dot" aria-hidden="true">
                {check.state === "pass" ? "✓" : check.state === "fail" ? "×" : check.state === "attention" ? "!" : ""}
              </span>
              <span>{check.label}</span>
              <span className="mono sim-check-word">
                {check.state === "pass"
                  ? "pass"
                  : check.state === "fail"
                    ? "fail"
                    : check.state === "attention"
                      ? "asks you"
                      : "skipped"}
              </span>
            </li>
          ))}
        </ul>

        <div className="sim-budget">
          <div className="sim-budget-row">
            <span>{decision.tone === "blocked" ? "Nothing moves" : "This charge would leave"}</span>
            <b className="mono">{money(left)} of {money(BUDGET * 100)}</b>
          </div>
          <div className="sim-budget-track" aria-hidden="true">
            <span
              className={decision.tone === "blocked" ? "sim-budget-fill is-blocked" : "sim-budget-fill"}
              style={{ width: `${Math.min(100, Math.max(0, (left / (BUDGET * 100)) * 100))}%` }}
            />
          </div>
        </div>
      </div>

      <p className="calc-note">
        The same policy engine the API runs: {money(BUDGET * 100)} card budget,{" "}
        {money(PER_CHARGE * 100)} per charge, {money(DAILY * 100)} per day, approval above{" "}
        {money(APPROVAL * 100)}. The demo only moves numbers here; a real charge is signed by your
        browser.
      </p>
    </div>
  );
}
