/**
 * On-chain settlement verification. The browser's hash is a claim; this module
 * checks Stellar Horizon before the API marks a charge SETTLED.
 */
import { toUnits, type Asset, type Chain } from "@tally/shared";
import type { ApiConfig } from "./env.js";
import {
  syncSorobanSpendPolicy,
  type SorobanPolicyChargeInput,
  type SorobanPolicySyncResult,
} from "./soroban-policy.js";

export type SettlementKind = "stellar-horizon" | "unverified";

export interface SettlementExpectation {
  chain: Chain;
  destination: string;
  amount: string;
  asset: Asset;
  memo: string | null;
  /** ISO timestamp of the charge; the tx must not predate it. */
  notBefore: string;
}

export interface VerificationResult {
  verified: boolean;
  settlement: SettlementKind;
  reason: string | null;
  confirmedAt: string | null;
  detail?: unknown;
  sorobanSync?: SorobanPolicySyncResult;
}

const CLOCK_SKEW_MS = 5 * 60_000;

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const value = await res.json();
    return value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

interface HorizonOperation {
  type?: string;
  to?: string;
  amount?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
}

async function verifyStellar(input: {
  hash: string;
  expectation: SettlementExpectation;
  config: ApiConfig;
  fetchImpl: typeof fetch;
}): Promise<VerificationResult> {
  if (!input.config.stellarHorizonUrl) {
    return {
      verified: false,
      settlement: "unverified",
      reason: "STELLAR_HORIZON_NOT_CONFIGURED",
      confirmedAt: null,
    };
  }

  const base = input.config.stellarHorizonUrl.replace(/\/$/, "");
  let txRes: Response;
  try {
    txRes = await input.fetchImpl(`${base}/transactions/${encodeURIComponent(input.hash)}`, {
      headers: { accept: "application/json" },
    });
  } catch (err) {
    return {
      verified: false,
      settlement: "unverified",
      reason: "STELLAR_HORIZON_UNAVAILABLE",
      confirmedAt: null,
      detail: err instanceof Error ? err.message : String(err),
    };
  }

  if (txRes.status === 404) {
    return {
      verified: false,
      settlement: "unverified",
      reason: "TX_NOT_FOUND",
      confirmedAt: null,
    };
  }
  if (!txRes.ok) {
    return {
      verified: false,
      settlement: "unverified",
      reason: "STELLAR_HORIZON_UNAVAILABLE",
      confirmedAt: null,
      detail: { status: txRes.status },
    };
  }

  const tx = await readJson(txRes);
  if (!tx) {
    return {
      verified: false,
      settlement: "unverified",
      reason: "TX_NOT_FOUND",
      confirmedAt: null,
    };
  }

  if (tx.successful !== true) {
    return {
      verified: false,
      settlement: "unverified",
      reason: "TX_FAILED",
      confirmedAt: null,
      detail: { successful: tx.successful },
    };
  }

  const createdAt = typeof tx.created_at === "string" ? tx.created_at : null;
  if (createdAt) {
    const txMs = Date.parse(createdAt);
    const notBefore = new Date(input.expectation.notBefore).getTime();
    if (Number.isFinite(txMs) && Number.isFinite(notBefore) && txMs + CLOCK_SKEW_MS < notBefore) {
      return {
        verified: false,
        settlement: "unverified",
        reason: "PAYMENT_PREDATES_CHARGE",
        confirmedAt: null,
        detail: { createdAt, notBefore: input.expectation.notBefore },
      };
    }
  }

  let opsRes: Response;
  try {
    opsRes = await input.fetchImpl(
      `${base}/transactions/${encodeURIComponent(input.hash)}/operations?limit=100`,
      { headers: { accept: "application/json" } },
    );
  } catch (err) {
    return {
      verified: false,
      settlement: "unverified",
      reason: "STELLAR_HORIZON_UNAVAILABLE",
      confirmedAt: null,
      detail: err instanceof Error ? err.message : String(err),
    };
  }

  const opsPayload = opsRes.ok ? await readJson(opsRes) : null;
  const embedded = opsPayload?._embedded as { records?: HorizonOperation[] } | undefined;
  const ops = Array.isArray(embedded?.records) ? embedded.records : [];

  let received = 0n;
  for (const op of ops) {
    if (
      op.type !== "payment" &&
      op.type !== "path_payment_strict_send" &&
      op.type !== "path_payment_strict_receive"
    ) {
      continue;
    }
    if (op.to !== input.expectation.destination) continue;

    if (input.expectation.asset === "XLM") {
      if (op.asset_type !== "native") continue;
    } else {
      if (op.asset_code !== input.expectation.asset) continue;
      if (op.asset_issuer !== input.config.stellarUsdcIssuer) continue;
    }

    if (typeof op.amount === "string" && /^\d+(\.\d+)?$/.test(op.amount)) {
      received += toUnits(op.amount, 7);
    }
  }

  const expected = toUnits(input.expectation.amount, 7);
  if (received < expected) {
    return {
      verified: false,
      settlement: "unverified",
      reason: "PAYMENT_MISMATCH",
      confirmedAt: null,
      detail: {
        destination: input.expectation.destination,
        expected: expected.toString(),
        received: received.toString(),
      },
    };
  }

  return {
    verified: true,
    settlement: "stellar-horizon",
    reason: null,
    confirmedAt: createdAt,
    detail: { received: received.toString() },
  };
}

export async function verifySettlement(input: {
  hash: string;
  expectation: SettlementExpectation;
  config: ApiConfig;
  fetchImpl: typeof fetch;
  policy?: SorobanPolicyChargeInput;
}): Promise<VerificationResult> {
  if (!input.config.onchainVerify) {
    return {
      verified: false,
      settlement: "unverified",
      reason: "VERIFICATION_DISABLED",
      confirmedAt: null,
    };
  }

  const result = await verifyStellar({
    hash: input.hash,
    expectation: input.expectation,
    config: input.config,
    fetchImpl: input.fetchImpl,
  });

  if (result.verified && input.policy) {
    const sorobanSync = await syncSorobanSpendPolicy({
      paymentTxHash: input.hash,
      charge: input.policy,
      config: input.config,
      fetchImpl: input.fetchImpl,
    });
    return { ...result, sorobanSync };
  }

  return result;
}
