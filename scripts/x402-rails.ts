#!/usr/bin/env tsx
/**
 * Probe the hosted x402 rails Tally can delegate to.
 *
 * Tally does not implement x402 verification or settlement. This script asks
 * each configured facilitator `GET /supported` and prints whether it has a
 * Stellar testnet exact lane, plus the fee payer it will use.
 */
import { resolve } from "node:path";
import {
  pickX402Rail,
  probeX402Rails,
  resolveX402Rails,
  STELLAR_TESTNET,
} from "../apps/api/src/x402-rails.js";

const ROOT = resolve(import.meta.dirname, "..");
try {
  process.loadEnvFile(resolve(ROOT, ".env"));
} catch {
  /* defaults below */
}

const ids = (process.env.X402_RAILS ?? "x402-org,payai")
  .split(",")
  .map((id) => id.trim())
  .filter(Boolean);
const customUrl = process.env.X402_FACILITATOR_URL?.trim() || null;

function short(value: string | null): string {
  if (!value) return "—";
  return value.length <= 14 ? value : `${value.slice(0, 6)}…${value.slice(-4)}`;
}

async function main() {
  console.log("\n  Tally · x402 rails\n");
  console.log(`  network          ${STELLAR_TESTNET}`);

  const rails = resolveX402Rails({ ids, customUrl });
  if (rails.length === 0) {
    console.log("\n  No rails configured. Set X402_RAILS or X402_FACILITATOR_URL.\n");
    process.exitCode = 1;
    return;
  }

  const statuses = await probeX402Rails(rails, fetch);
  const preferred = pickX402Rail(statuses);

  for (const rail of statuses) {
    console.log(`\n  ${rail.name}  (${rail.id})`);
    console.log(`  endpoint         ${rail.url}`);
    console.log(`  reachable        ${rail.reachable ? "yes" : `no — ${rail.error ?? "unknown"}`}`);
    console.log(`  latency          ${rail.latencyMs === null ? "—" : `${rail.latencyMs}ms`}`);
    const testnet = rail.stellarTestnet.find((item) => item.scheme === "exact");
    console.log(
      `  stellar testnet  ${testnet ? `exact v${testnet.x402Version} · fee payer ${short(testnet.feePayer)}` : "no exact lane"}`,
    );
    const mainnet = rail.stellarMainnet.find((item) => item.scheme === "exact");
    console.log(
      `  stellar mainnet  ${mainnet ? `exact v${mainnet.x402Version} · fee payer ${short(mainnet.feePayer)}` : "no exact lane"}`,
    );
  }

  console.log(
    `\n  preferred rail   ${preferred ? `${preferred.name} (${preferred.id})` : "none reachable"}\n`,
  );
  if (!preferred) process.exitCode = 1;
}

void main();
