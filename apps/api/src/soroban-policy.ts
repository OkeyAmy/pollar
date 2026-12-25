/**
 * Optional Soroban `SpendPolicyContract` settlement mirror.
 *
 * When `SOROBAN_SPEND_POLICY_CONTRACT_ID`, `SOROBAN_RPC_URL`, and an operator
 * signer seed (`SOROBAN_OPERATOR_SECRET`) are configured, verified Stellar
 * Horizon settlements are mirrored on-chain via `authorize_charge` with the
 * verified 32-byte `payment_tx_hash` (`BytesN<32>`).
 *
 * Transient Soroban RPC or contract errors are logged as structured JSON and
 * never discard SQLite settlement state.
 */
import { toUnits } from "@tally/shared";
import type { ApiConfig, Network } from "./env.js";
import {
  buildAuthorizeChargeEnvelope,
  decodeAccountSequenceXdr,
  decodeReceiptSeqFromScValXdr,
  decodeStrKey,
  deriveOperatorKeypair,
  encodeAccountLedgerKeyXdr,
  hexToBytes32,
} from "./soroban-xdr.js";

export interface SorobanPolicyChargeInput {
  chargeId?: string;
  cardId: string;
  merchantId: string;
  amount: string;
  memo: string;
  ownerApproved: boolean;
}

export interface SorobanPolicySyncResult {
  synced: boolean;
  skipped: boolean;
  seq: number | null;
  txHash: string | null;
  error: string | null;
}

const NETWORK_PASSPHRASE: Record<Network, string> = {
  testnet: "Test SDF Network ; September 2015",
  mainnet: "Public Global Stellar Network ; September 2015",
};

interface JsonRpcResponse<T = Record<string, unknown>> {
  jsonrpc?: string;
  id?: number | string;
  result?: T;
  error?: { code?: number; message?: string; data?: unknown };
}

function logStructuredError(fields: {
  reason: string;
  message: string;
  contractId: string;
  paymentTxHash: string;
  chargeId?: string;
  cardId: string;
  sorobanTxHash?: string | null;
}): void {
  console.error(
    JSON.stringify({
      level: "error",
      component: "soroban-policy",
      event: "authorize_charge_failed",
      ...fields,
    }),
  );
}

async function callSorobanRpc<T>(
  fetchImpl: typeof fetch,
  rpcUrl: string,
  method: string,
  params: Record<string, unknown>,
  id: number,
): Promise<T> {
  const res = await fetchImpl(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  if (!res.ok) {
    throw new Error(`Soroban RPC ${method} returned HTTP ${res.status}.`);
  }
  const payload = (await res.json()) as JsonRpcResponse<T>;
  if (payload.error) {
    throw new Error(
      `Soroban RPC ${method} error (${payload.error.code ?? "unknown"}): ${payload.error.message ?? "RPC error"}`,
    );
  }
  if (!payload.result || typeof payload.result !== "object") {
    throw new Error(`Soroban RPC ${method} returned empty result.`);
  }
  return payload.result;
}

interface GetLedgerEntriesResult {
  entries?: Array<{ xdr?: string; seqNum?: string | number }>;
}

interface SimulateTxResult {
  error?: string;
  transactionData?: string;
  minResourceFee?: string | number;
  results?: Array<{ xdr?: string; auth?: string[] }>;
}

interface SendTxResult {
  hash?: string;
  status?: string;
  errorResultXdr?: string;
}

interface GetTxResult {
  status?: string;
  returnValue?: string;
}

const sleepMs = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function syncSorobanSpendPolicy(input: {
  paymentTxHash: string;
  charge: SorobanPolicyChargeInput;
  config: ApiConfig;
  fetchImpl: typeof fetch;
  pollAttempts?: number;
  pollIntervalMs?: number;
}): Promise<SorobanPolicySyncResult> {
  const contractId = input.config.sorobanSpendPolicyContractId?.trim() || null;
  const rpcUrl = input.config.sorobanRpcUrl?.trim() || null;
  const operatorSecret = input.config.sorobanOperatorSecret?.trim() || null;

  if (!contractId || !rpcUrl || !operatorSecret) {
    return { synced: false, skipped: true, seq: null, txHash: null, error: null };
  }

  let sorobanTxHash: string | null = null;
  try {
    const contractHash = decodeStrKey("C", contractId);
    const operator = deriveOperatorKeypair(operatorSecret);
    const paymentHashBytes = hexToBytes32(input.paymentTxHash);
    const amountStroops = toUnits(input.charge.amount, 7);
    const networkPassphrase = NETWORK_PASSPHRASE[input.config.network];

    const ledgerKey = encodeAccountLedgerKeyXdr(operator.publicKey);
    const ledgerEntries = await callSorobanRpc<GetLedgerEntriesResult>(
      input.fetchImpl,
      rpcUrl,
      "getLedgerEntries",
      { keys: [ledgerKey] },
      1,
    );
    const entry = ledgerEntries.entries?.[0];
    if (!entry) throw new Error("Operator account not found on Soroban ledger.");
    const currentSeq = entry.xdr
      ? decodeAccountSequenceXdr(entry.xdr, operator.publicKey)
      : BigInt(entry.seqNum ?? 0);
    const nextSeq = currentSeq + 1n;
    const maxTimeUnixSec = BigInt(Math.floor(Date.now() / 1000) + 60);

    const unsigned = buildAuthorizeChargeEnvelope({
      operator,
      contractHash,
      sequenceNumber: nextSeq,
      feeStroops: 100,
      maxTimeUnixSec,
      networkPassphrase,
      cardId: input.charge.cardId,
      merchantId: input.charge.merchantId,
      amountStroops,
      paymentTxHash: paymentHashBytes,
      memo: input.charge.memo,
      ownerApproved: input.charge.ownerApproved,
      signEnvelope: false,
    });

    const sim = await callSorobanRpc<SimulateTxResult>(
      input.fetchImpl,
      rpcUrl,
      "simulateTransaction",
      { transaction: unsigned.envelopeXdr },
      2,
    );
    if (sim.error) throw new Error(`Soroban simulation failed: ${sim.error}`);
    if (!sim.transactionData) throw new Error("Soroban simulation missing transactionData.");

    const resourceFee = Number(sim.minResourceFee ?? 0);
    const totalFee = 100 + (Number.isFinite(resourceFee) && resourceFee > 0 ? resourceFee : 0);
    const signed = buildAuthorizeChargeEnvelope({
      operator,
      contractHash,
      sequenceNumber: nextSeq,
      feeStroops: totalFee,
      maxTimeUnixSec,
      networkPassphrase,
      cardId: input.charge.cardId,
      merchantId: input.charge.merchantId,
      amountStroops,
      paymentTxHash: paymentHashBytes,
      memo: input.charge.memo,
      ownerApproved: input.charge.ownerApproved,
      authEntriesBase64: sim.results?.[0]?.auth ?? [],
      sorobanTransactionDataBase64: sim.transactionData,
      signEnvelope: true,
    });
    sorobanTxHash = signed.txHashHex;

    const sent = await callSorobanRpc<SendTxResult>(
      input.fetchImpl,
      rpcUrl,
      "sendTransaction",
      { transaction: signed.envelopeXdr },
      3,
    );
    if (sent.hash) sorobanTxHash = sent.hash;
    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
      throw new Error(`Soroban sendTransaction failed with status ${sent.status}.`);
    }

    const maxAttempts = input.pollAttempts ?? 5;
    const intervalMs = input.pollIntervalMs ?? 50;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const txStatus = await callSorobanRpc<GetTxResult>(
        input.fetchImpl,
        rpcUrl,
        "getTransaction",
        { hash: sorobanTxHash },
        4 + attempt,
      );
      if (txStatus.status === "SUCCESS") {
        const retXdr = txStatus.returnValue ?? sim.results?.[0]?.xdr;
        if (!retXdr) throw new Error("Soroban authorize_charge returned no SpendReceipt value.");
        const seq = decodeReceiptSeqFromScValXdr(retXdr);
        return { synced: true, skipped: false, seq, txHash: sorobanTxHash, error: null };
      }
      if (txStatus.status === "FAILED") {
        throw new Error("Soroban authorize_charge transaction failed on-chain.");
      }
      if (attempt + 1 < maxAttempts && intervalMs > 0) await sleepMs(intervalMs);
    }
    throw new Error("Soroban authorize_charge confirmation timed out.");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logStructuredError({
      reason: "SOROBAN_POLICY_SYNC_FAILED",
      message,
      contractId,
      paymentTxHash: input.paymentTxHash,
      chargeId: input.charge.chargeId,
      cardId: input.charge.cardId,
      sorobanTxHash,
    });
    return { synced: false, skipped: false, seq: null, txHash: sorobanTxHash, error: message };
  }
}
