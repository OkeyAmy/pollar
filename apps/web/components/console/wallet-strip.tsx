"use client";

import Link from "next/link";
import { usePollar } from "@pollar/react";
import { useEffect, useState } from "react";
import { CopyButton } from "@/components/ui";

export function WalletStrip({ compact = false }: { compact?: boolean }) {
  const { wallets, walletBalance, refreshWalletBalance } = usePollar();
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (walletBalance.step !== "idle") return;
    void refreshWalletBalance().catch(() => {
      /* the state machine reports the failure */
    });
  }, [walletBalance.step, refreshWalletBalance]);

  const stellarWallet = wallets.find((item) => item.chain === "STELLAR");
  const balances =
    walletBalance.step === "loaded"
      ? walletBalance.data.balances.filter(
          (record) => record.balance !== null && record.chain === "STELLAR",
        )
      : [];
  const usdc = balances.find((record) => record.code === "USDC");
  const xlm = balances.find((record) => record.code === "XLM");

  const refresh = async () => {
    setRefreshing(true);
    try {
      await refreshWalletBalance();
    } catch {
      /* the state machine reports the failure */
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="rail-wallet">
      <div className="rail-wallet-head">
        <span className="micro">Stellar wallet</span>
        {stellarWallet ? (
          <CopyButton value={stellarWallet.address} label="Copy" className="rail-wallet-copy" />
        ) : null}
      </div>

      <code className="rail-wallet-address" title={stellarWallet?.address}>
        {stellarWallet?.address ?? "not provisioned"}
      </code>

      <div className="rail-wallet-row">
        <span>USDC</span>
        <b>{usdc ? usdc.balance : walletBalance.step === "loaded" ? "0" : "—"}</b>
      </div>
      <div className="rail-wallet-row">
        <span>XLM</span>
        <b>{xlm ? xlm.balance : walletBalance.step === "loaded" ? "0" : "—"}</b>
      </div>

      {compact ? null : (
        <div className="rail-wallet-actions">
          <button className="link-cta" onClick={() => void refresh()} disabled={refreshing}>
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
          <a className="link-cta" href="https://faucet.circle.com" target="_blank" rel="noreferrer">
            Testnet USDC ↗
          </a>
          <a className="link-cta" href="https://friendbot.stellar.org" target="_blank" rel="noreferrer">
            Friendbot XLM ↗
          </a>
          <Link className="link-cta" href="/app/ledger">
            Ledger ↗
          </Link>
        </div>
      )}
    </div>
  );
}
