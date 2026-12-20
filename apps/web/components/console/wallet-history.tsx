"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ApiError,
  getStellarWalletHistory,
  type StellarWalletHistory,
  type StellarWalletTx,
} from "@/lib/api";
import { relativeTime, shortAddress, usd } from "@/lib/format";

function amount(tx: StellarWalletTx): string {
  return tx.asset === "USDC" ? usd(tx.amount) : `${tx.amount} XLM`;
}

function directionLabel(tx: StellarWalletTx): string {
  if (tx.direction === "in") return "Received";
  if (tx.direction === "out") return "Sent";
  return "Moved";
}

export function WalletHistory() {
  const [data, setData] = useState<StellarWalletHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let controller: AbortController | null = null;

    const load = async () => {
      controller?.abort();
      controller = new AbortController();
      try {
        const next = await getStellarWalletHistory(controller.signal);
        if (cancelled) return;
        setData(next);
        setError(null);
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === "AbortError")) return;
        setError(err instanceof ApiError ? err.sentence : "Stellar history is unavailable.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 20_000);
    return () => {
      cancelled = true;
      controller?.abort();
      window.clearInterval(timer);
    };
  }, []);

  if (loading && !data) {
    return <div className="skeleton" style={{ height: 90 }} />;
  }

  if (!data?.address) {
    return (
      <p className="muted" style={{ fontSize: 13 }}>
        No Stellar wallet yet. Enable Stellar in Pollar and sign in again.
      </p>
    );
  }

  if (error) {
    return (
      <p className="field-error" role="status">
        {error}{" "}
        <Link className="inline-link" href="/app/setup">
          Setup
        </Link>
      </p>
    );
  }

  if (data.transactions.length === 0) {
    return (
      <p className="muted" style={{ fontSize: 13 }}>
        No Stellar transactions yet. A settled demo charge will appear here.
      </p>
    );
  }

  return (
    <div className="activity-list">
      {data.transactions.map((tx) => (
        <a
          key={tx.hash}
          className="activity-row"
          href={tx.explorerUrl}
          target="_blank"
          rel="noreferrer"
          title={`${tx.hash} · open in Stellar Expert`}
        >
          <span
            className={`activity-icon${tx.direction === "in" ? " is-in" : tx.direction === "out" ? " is-out" : ""}`}
            aria-hidden="true"
          >
            {tx.direction === "in" ? "←" : tx.direction === "out" ? "→" : "·"}
          </span>
          <span className="activity-main">
            <b>
              {directionLabel(tx)} {tx.asset}
              {tx.status === "failed" ? " · failed" : ""}
            </b>
            <span>
              {tx.counterparty ? shortAddress(tx.counterparty) : "Stellar"} ·{" "}
              {tx.createdAt ? relativeTime(tx.createdAt) : "confirmed"} ·{" "}
              {tx.hash.slice(0, 6)}…{tx.hash.slice(-4)}
            </span>
          </span>
          <span className="activity-amount">
            {amount(tx)}
            <small>{tx.status === "failed" ? "Failed" : "Confirmed"}</small>
          </span>
        </a>
      ))}
    </div>
  );
}
