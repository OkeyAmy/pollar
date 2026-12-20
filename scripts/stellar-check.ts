#!/usr/bin/env tsx
/**
 * Stellar preflight for the Tally demo.
 *
 * Checks the three things that live outside the repo:
 *   1. the Pollar application enables the Stellar chain;
 *   2. Horizon & Soroban RPC endpoints are healthy on Stellar testnet;
 *   3. the configured merchant G-address is funded on testnet and has a USDC trustline.
 *
 * It never prints secrets.
 */
import { resolve } from "node:path";
import { USDC_STELLAR_ISSUER_TESTNET } from "../packages/pollar/src/index.js";

const ROOT = resolve(import.meta.dirname, "..");
try {
  process.loadEnvFile(resolve(ROOT, ".env"));
} catch {
  /* defaults below */
}

const USDC_ISSUER =
  process.env.NEXT_PUBLIC_STELLAR_USDC_ISSUER ?? USDC_STELLAR_ISSUER_TESTNET;
const HORIZON = (
  process.env.STELLAR_HORIZON_URL ?? "https://horizon-testnet.stellar.org"
).replace(/\/$/, "");
const SOROBAN_RPC = (
  process.env.STELLAR_SOROBAN_RPC_URL ?? "https://soroban-testnet.stellar.org"
).replace(/\/$/, "");
const MERCHANT = process.env.STELLAR_MERCHANT_ADDRESS?.trim() ?? "";
const PUBLISHABLE = process.env.NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY?.trim() ?? "";

function line(label: string, value: string) {
  console.log(`  ${label.padEnd(18)} ${value}`);
}

async function main() {
  console.log("\n  Tally · Stellar preflight\n");

  let stellarEnabled = false;
  if (!PUBLISHABLE) {
    line("Pollar config", "missing NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY");
  } else {
    try {
      const res = await fetch("https://sdk.api.pollar.xyz/v3/applications/config", {
        headers: {
          "x-pollar-api-key": PUBLISHABLE,
          origin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
          accept: "application/json",
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        line("Pollar config", `HTTP ${res.status}`);
        throw new Error(`config HTTP ${res.status}`);
      }
      const body = (await res.json()) as {
        content?: { application?: { chains?: string[]; network?: string } };
      };
      const chains = body.content?.application?.chains ?? [];
      stellarEnabled = chains.includes("STELLAR");
      line("Pollar network", body.content?.application?.network ?? "unknown");
      line("Pollar chains", chains.length ? chains.join(", ") : "none");
      line("Stellar enabled", stellarEnabled ? "yes" : "NO — enable it in the Pollar dashboard");
    } catch (error) {
      line("Pollar config", `unreachable: ${(error as Error).message}`);
    }
  }

  line("Horizon", HORIZON);
  try {
    const res = await fetch(HORIZON, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json()) as { horizon_version?: string; history_latest_ledger?: number };
    line(
      "Horizon health",
      res.ok
        ? `ok · v${body.horizon_version ?? "?"} · ledger #${body.history_latest_ledger ?? "?"}`
        : `HTTP ${res.status}`,
    );
  } catch (error) {
    line("Horizon health", `FAILED: ${(error as Error).message}`);
  }

  line("Soroban RPC", SOROBAN_RPC);
  try {
    const res = await fetch(SOROBAN_RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json()) as { result?: { status?: string } };
    line("Soroban health", body.result?.status ?? `HTTP ${res.status}`);
  } catch (error) {
    line("Soroban health", `FAILED: ${(error as Error).message}`);
  }

  if (!MERCHANT) {
    line("Merchant", "missing STELLAR_MERCHANT_ADDRESS");
  } else {
    line("Merchant", MERCHANT);
    try {
      const res = await fetch(`${HORIZON}/accounts/${encodeURIComponent(MERCHANT)}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 404) {
        line("Merchant XLM", "unfunded — fund via https://friendbot.stellar.org");
        line("Merchant USDC", "no trustline yet");
      } else {
        const account = (await res.json()) as {
          balances?: Array<{
            asset_type?: string;
            asset_code?: string;
            asset_issuer?: string;
            balance?: string;
          }>;
        };
        const native = account.balances?.find((b) => b.asset_type === "native");
        const usdc = account.balances?.find(
          (b) => b.asset_code === "USDC" && b.asset_issuer === USDC_ISSUER,
        );
        line("Merchant XLM", `${native?.balance ?? "0"} XLM`);
        line("Merchant USDC", usdc ? `${usdc.balance} USDC` : "no USDC trustline yet");
      }
    } catch (error) {
      line("Merchant lookup", `failed: ${(error as Error).message}`);
    }
  }

  line("USDC issuer", USDC_ISSUER);
  line("Database", process.env.DATABASE_PATH ?? "./data/tally.db");

  console.log("");
  if (!stellarEnabled) {
    console.log("  Next: enable Stellar under Pollar → Wallets → Settings → Enabled chains.\n");
    process.exitCode = 1;
  } else if (!MERCHANT) {
    console.log("  Next: set STELLAR_MERCHANT_ADDRESS in .env.\n");
    process.exitCode = 1;
  } else {
    console.log("  Ready for a Stellar testnet charge once the human wallet holds testnet USDC.\n");
  }
}

void main();
