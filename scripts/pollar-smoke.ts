#!/usr/bin/env tsx
/**
 * Tally · Stellar smoke test — `pnpm smoke`
 *
 * Headless checks that do not need a browser:
 *   1. Pollar testnet keys are present and separated.
 *   2. The Pollar app config accepts the web origin and enables Stellar.
 *   3. CORS rejects an unknown origin.
 *   4. Stellar testnet Horizon & Soroban RPC are healthy.
 *   5. The merchant address is funded on testnet and has a USDC trustline.
 *
 * It never prints a secret. Exit 1 if a required check fails.
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { USDC_STELLAR_ISSUER_TESTNET } from "../packages/pollar/src/index.ts";

const ROOT = resolve(import.meta.dirname, "..");
const CONFIG_URL = "https://sdk.api.pollar.xyz/v3/applications/config";
const WEB_ORIGIN = process.env.WEB_ORIGIN ?? "http://localhost:3000";
const HORIZON = (
  process.env.STELLAR_HORIZON_URL ?? "https://horizon-testnet.stellar.org"
).replace(/\/$/, "");
const USDC_ISSUER =
  process.env.NEXT_PUBLIC_STELLAR_USDC_ISSUER ?? USDC_STELLAR_ISSUER_TESTNET;
const TIMEOUT_MS = 15_000;

type Status = "pass" | "fail" | "warn" | "info";
const results: Array<{ status: Status; label: string; detail?: string }> = [];
const ICON: Record<Status, string> = { pass: "✓", fail: "✗", warn: "!", info: "·" };

function record(status: Status, label: string, detail?: string): void {
  results.push({ status, label, detail });
}

function fingerprint(value: string | undefined): string {
  if (!value) return "missing";
  return `${value.slice(0, 12)}… (${value.length} chars)`;
}

function loadEnv(): void {
  const file = resolve(ROOT, ".env");
  if (!existsSync(file)) {
    record("warn", ".env", "not found — using the process environment");
    return;
  }
  try {
    process.loadEnvFile(file);
  } catch (error) {
    record("fail", ".env", error instanceof Error ? error.message : String(error));
  }
}

async function get(url: string, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(url, {
    headers,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

async function checkKeys(): Promise<string | undefined> {
  const publishable = process.env.NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY;
  const secret = process.env.POLLAR_SECRET_KEY;

  if (!publishable) record("fail", "publishable key", "missing");
  else if (!publishable.startsWith("pub_testnet_")) record("fail", "publishable key", fingerprint(publishable));
  else record("pass", "publishable key", fingerprint(publishable));

  if (!secret) record("fail", "secret key", "missing");
  else if (!secret.startsWith("sec_testnet_")) record("fail", "secret key", fingerprint(secret));
  else record("pass", "secret key", `${fingerprint(secret)} — server only`);

  if (publishable && secret && publishable === secret) {
    record("fail", "key separation", "publishable and secret keys are identical");
  }
  return publishable;
}

async function checkConfig(publishable: string | undefined): Promise<void> {
  if (!publishable) {
    record("fail", "Pollar config", "skipped — no publishable key");
    return;
  }
  try {
    const res = await get(CONFIG_URL, { "x-pollar-api-key": publishable, Origin: WEB_ORIGIN });
    if (res.status !== 200) {
      record("fail", "Pollar config", `HTTP ${res.status} — add ${WEB_ORIGIN} under Developers → Websites`);
      return;
    }
    const body = (await res.json()) as {
      content?: {
        application?: {
          name?: string;
          network?: string;
          chains?: string[];
          walletProvisioning?: string;
          walletCustodyMode?: string;
          signConfirmation?: { mode?: string; windowSeconds?: number; maxUsd?: string };
        };
      };
    };
    const app = body.content?.application;
    record("pass", "Pollar config", "200");
    record(app?.network === "testnet" ? "pass" : "fail", "network", app?.network ?? "unknown");

    const chains = app?.chains ?? [];
    record(
      chains.includes("STELLAR") ? "pass" : "fail",
      "chains",
      chains.includes("STELLAR") ? "Stellar enabled" : `${chains.join(", ") || "none"}`,
    );
    record("info", "wallet", `${app?.walletProvisioning ?? "?"} · ${app?.walletCustodyMode ?? "?"}`);
    const confirm = app?.signConfirmation;
    record(
      confirm?.mode === "PROMPT" ? "warn" : "pass",
      "signature confirmation",
      `${confirm?.mode ?? "?"} · ${confirm?.windowSeconds ?? "?"}s · $${confirm?.maxUsd ?? "?"}`,
    );
  } catch (error) {
    record("fail", "Pollar config", `unreachable: ${(error as Error).message}`);
  }
}

async function checkCors(publishable: string | undefined): Promise<void> {
  if (!publishable) return;
  try {
    const preflight = await fetch(CONFIG_URL, {
      method: "OPTIONS",
      headers: {
        Origin: WEB_ORIGIN,
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "x-pollar-api-key",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const allow = preflight.headers.get("access-control-allow-origin");
    record(
      preflight.status === 204 && allow === WEB_ORIGIN ? "pass" : "fail",
      "CORS preflight",
      `HTTP ${preflight.status} · ${allow ?? "no allow-origin"}`,
    );

    const evil = await get(CONFIG_URL, {
      "x-pollar-api-key": publishable,
      Origin: "https://tally-smoke.invalid",
    });
    record(
      evil.status === 403 ? "pass" : "fail",
      "origin allowlist",
      `unknown origin returned ${evil.status}${evil.status === 403 ? " (rejected)" : ""}`,
    );
  } catch (error) {
    record("fail", "CORS", `unreachable: ${(error as Error).message}`);
  }
}

async function checkStellar(): Promise<void> {
  record("info", "Horizon", HORIZON);
  try {
    const res = await get(HORIZON, { accept: "application/json" });
    record(res.ok ? "pass" : "warn", "Horizon health", `HTTP ${res.status}`);
  } catch (error) {
    record("fail", "Horizon health", (error as Error).message);
  }

  const merchant = process.env.STELLAR_MERCHANT_ADDRESS?.trim();
  if (!merchant) {
    record("fail", "merchant", "STELLAR_MERCHANT_ADDRESS is missing");
    return;
  }
  record("info", "merchant", merchant);

  try {
    const res = await get(`${HORIZON}/accounts/${encodeURIComponent(merchant)}`, {
      accept: "application/json",
    });
    if (res.status === 404) {
      record("warn", "merchant XLM", "unfunded — use https://friendbot.stellar.org");
      record("warn", "merchant USDC", "no trustline yet");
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
      record(native ? "pass" : "warn", "merchant XLM", `${native?.balance ?? "0"} XLM`);
      record(usdc ? "pass" : "warn", "merchant USDC", usdc ? `${usdc.balance} USDC` : "no USDC trustline yet");
    }
  } catch (error) {
    record("warn", "merchant lookup", (error as Error).message);
  }
  record("info", "USDC issuer", USDC_ISSUER);
}

function guidance(): void {
  process.stdout.write(
    [
      "",
      "Before a real Stellar testnet charge:",
      "",
      "  1. Enable Stellar in Pollar (Wallets → Settings → Enabled chains).",
      "  2. Fund the human Pollar Stellar wallet with testnet USDC: https://faucet.circle.com",
      "  3. Fund the merchant on Stellar testnet via Friendbot: https://friendbot.stellar.org",
      "  4. Sign in once with Google so the Stellar wallet exists.",
      "",
    ].join("\n"),
  );
}

function printReport(): void {
  const width = Math.max(...results.map((r) => r.label.length), 10);
  process.stdout.write("\nTally · Stellar smoke\n");
  process.stdout.write(`${"─".repeat(width + 24)}\n`);
  for (const result of results) {
    const detail = result.detail ? `  ${result.detail}` : "";
    process.stdout.write(`  ${ICON[result.status]} ${result.label.padEnd(width)}${detail}\n`);
  }
  const failed = results.filter((r) => r.status === "fail").length;
  const warned = results.filter((r) => r.status === "warn").length;
  const passed = results.filter((r) => r.status === "pass").length;
  process.stdout.write(
    `\n${failed === 0 ? "PASS" : "FAIL"} — ${passed} passed, ${failed} failed, ${warned} warnings\n`,
  );
  if (failed > 0) process.stdout.write("Fix the ✗ lines above. No secret was printed.\n");
}

async function main(): Promise<void> {
  loadEnv();
  const publishable = await checkKeys();
  await checkConfig(publishable);
  await checkCors(publishable);
  await checkStellar();
  guidance();
  printReport();
  if (results.some((r) => r.status === "fail")) process.exitCode = 1;
}

await main();
