"use client";

import { useEffect, useState } from "react";
import {
  fetchMerchantSettlement,
  type MerchantSettlement,
  type MerchantSettlementTx,
} from "@/lib/api";
import { money, utcStamp } from "@/lib/format";

function txLabel(tx: MerchantSettlementTx): string {
  if (tx.direction === "in") return "Received";
  if (tx.direction === "out") return "Sent";
  return "Moved";
}

function Copy({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="link-mono"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1400);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

export default function MerchantStellar() {
  const [data, setData] = useState<MerchantSettlement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const next = await fetchMerchantSettlement();
        if (!cancelled) {
          setData(next);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Settlement unavailable.");
      }
    };
    void load();
    const timer = window.setInterval(load, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <section className="mt-16 border-t border-ink pt-6" aria-label="Merchant settlement">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 className="font-serif text-[30px] leading-none">Settlement</h2>
        <span className="mono-label">Stellar testnet · USDC</span>
      </div>

      {error ? <p className="mt-4 text-[13px] text-signal">{error}</p> : null}
      {!data && !error ? <p className="mono-label mt-4 text-muted">Reading the settlement wallet…</p> : null}

      {data ? (
        <>
          <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <span className="mono-label text-muted">Wallet</span>
              <p className="mt-1 break-all font-mono text-[11px]">{data.address}</p>
              <div className="mt-1 flex gap-3">
                <Copy value={data.address} />
                <a className="link-mono" href={data.explorerUrl} target="_blank" rel="noreferrer">
                  Stellar Expert ↗
                </a>
              </div>
            </div>
            <div>
              <span className="mono-label text-muted">USDC balance</span>
              <p className="mt-1 font-mono text-[18px] tabular-nums">{money(data.usdcBalance, "USDC")}</p>
            </div>
            <div>
              <span className="mono-label text-muted">XLM balance</span>
              <p className="mt-1 font-mono text-[18px] tabular-nums">{data.xlmBalance} XLM</p>
            </div>
            <div>
              <span className="mono-label text-muted">USDC trustline</span>
              <p className="mt-1 break-all font-mono text-[11px]">
                {data.hasUsdcTrustline ? "Active" : "Not established"}
              </p>
            </div>
          </div>

          <div className="mt-6">
            <div className="flex items-baseline justify-between gap-4 border-b border-line pb-1">
              <span className="mono-label">Recent wallet activity</span>
              <span className="mono-label text-muted">Horizon · newest first</span>
            </div>
            {data.history.length === 0 ? (
              <p className="mono-label mt-3 text-muted">No Stellar activity yet.</p>
            ) : (
              <ul>
                {data.history.map((tx) => (
                  <li key={tx.hash} className="border-b border-line">
                    <a
                      className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 py-3 text-[12px] hover:bg-paper-raised"
                      href={tx.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <span>
                        {txLabel(tx)} {tx.asset}
                        {tx.status === "failed" ? " · failed" : ""}
                      </span>
                      <span className="font-mono tabular-nums">
                        {tx.asset === "USDC" ? money(tx.amount, "USDC") : `${tx.amount} XLM`}
                      </span>
                      <span className="mono-label text-muted">
                        {tx.counterparty ? `${tx.counterparty.slice(0, 6)}…${tx.counterparty.slice(-4)}` : "Stellar"} ·{" "}
                        {utcStamp(tx.createdAt)}
                      </span>
                      <span className="mono-label text-muted">{tx.hash.slice(0, 6)}…{tx.hash.slice(-4)} ↗</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
