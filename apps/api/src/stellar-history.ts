/**
 * Stellar wallet history and merchant settlement lookup via Horizon.
 *
 * Reads the signed-in human's Stellar G-address directly from Horizon and
 * returns USDC/XLM payments, newest first.
 */

import { explorerUrl } from "@tally/shared";

export interface StellarWalletTx {
  hash: string;
  ledger: number;
  createdAt: string | null;
  status: "success" | "failed";
  direction: "in" | "out" | "self";
  asset: "USDC" | "XLM";
  amount: string;
  counterparty: string | null;
  explorerUrl: string;
}

interface HorizonPaymentRecord {
  transaction_hash?: string;
  transaction_successful?: boolean;
  created_at?: string;
  type?: string;
  from?: string;
  to?: string;
  funder?: string;
  account?: string;
  amount?: string;
  starting_balance?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
}

interface HorizonAccountResponse {
  balances?: Array<{
    asset_type?: string;
    asset_code?: string;
    asset_issuer?: string;
    balance?: string;
  }>;
}

const CACHE_TTL_MS = 15_000;
const cache = new Map<string, { at: number; value: StellarWalletTx[] }>();

export class StellarHistoryError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "StellarHistoryError";
  }
}

async function horizonGet<T>(fetchImpl: typeof fetch, url: string): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new StellarHistoryError(
      "STELLAR_HORIZON_UNAVAILABLE",
      `Could not reach Stellar Horizon: ${(error as Error).message}`,
    );
  }
  if (response.status === 404) {
    throw new StellarHistoryError("STELLAR_ACCOUNT_NOT_FOUND", "Account not funded on Stellar yet.");
  }
  if (!response.ok) {
    throw new StellarHistoryError(
      "STELLAR_HORIZON_UNAVAILABLE",
      `Stellar Horizon returned HTTP ${response.status}.`,
    );
  }
  return (await response.json()) as T;
}

function normalizeDecimal(value: string): string {
  if (!value.includes(".")) return value;
  const trimmed = value.replace(/0+$/, "").replace(/\.$/, "");
  return trimmed || "0";
}

function parsePaymentRecord(
  address: string,
  usdcIssuer: string,
  record: HorizonPaymentRecord,
): StellarWalletTx | null {
  const hash = record.transaction_hash;
  if (!hash) return null;

  if (record.type === "create_account") {
    const amount = record.starting_balance;
    if (!amount) return null;
    const isIncoming = record.account === address;
    return {
      hash,
      ledger: 0,
      createdAt: record.created_at ?? null,
      status: record.transaction_successful === false ? "failed" : "success",
      direction: isIncoming ? "in" : "out",
      asset: "XLM",
      amount: normalizeDecimal(amount),
      counterparty: isIncoming ? (record.funder ?? null) : (record.account ?? null),
      explorerUrl: explorerUrl("STELLAR", hash),
    };
  }

  if (
    record.type !== "payment" &&
    record.type !== "path_payment_strict_send" &&
    record.type !== "path_payment_strict_receive"
  ) {
    return null;
  }

  let asset: "USDC" | "XLM" | null = null;
  if (record.asset_type === "native") {
    asset = "XLM";
  } else if (record.asset_code === "USDC" && record.asset_issuer === usdcIssuer) {
    asset = "USDC";
  }
  if (!asset || !record.amount) return null;

  const from = record.from ?? null;
  const to = record.to ?? null;
  const direction: "in" | "out" | "self" =
    from === address && to === address ? "self" : to === address ? "in" : "out";
  const counterparty = direction === "in" ? from : to;

  return {
    hash,
    ledger: 0,
    createdAt: record.created_at ?? null,
    status: record.transaction_successful === false ? "failed" : "success",
    direction,
    asset,
    amount: normalizeDecimal(record.amount),
    counterparty,
    explorerUrl: explorerUrl("STELLAR", hash),
  };
}

export async function fetchStellarWalletHistory(input: {
  address: string;
  usdcIssuer: string;
  horizonUrl: string;
  fetchImpl: typeof fetch;
  limit?: number;
}): Promise<StellarWalletTx[]> {
  const limit = Math.min(20, Math.max(1, input.limit ?? 10));
  const base = input.horizonUrl.replace(/\/$/, "");
  const key = `${input.address}:${limit}:${base}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  let payload: { _embedded?: { records?: HorizonPaymentRecord[] } };
  try {
    payload = await horizonGet<{ _embedded?: { records?: HorizonPaymentRecord[] } }>(
      input.fetchImpl,
      `${base}/accounts/${encodeURIComponent(input.address)}/payments?order=desc&limit=${limit}`,
    );
  } catch (err) {
    if (err instanceof StellarHistoryError && err.code === "STELLAR_ACCOUNT_NOT_FOUND") {
      return [];
    }
    throw err;
  }

  const records = payload._embedded?.records ?? [];
  const value = records
    .map((record) => parsePaymentRecord(input.address, input.usdcIssuer, record))
    .filter((tx): tx is StellarWalletTx => Boolean(tx));
  cache.set(key, { at: Date.now(), value });
  return value;
}

export interface StellarMerchantSettlement {
  chain: "STELLAR";
  network: "testnet";
  address: string;
  usdcIssuer: string;
  hasUsdcTrustline: boolean;
  xlmBalance: string;
  usdcBalance: string;
  explorerUrl: string;
  history: StellarWalletTx[];
}

export async function fetchStellarMerchantSettlement(input: {
  address: string;
  usdcIssuer: string;
  horizonUrl: string;
  fetchImpl: typeof fetch;
}): Promise<StellarMerchantSettlement> {
  const base = input.horizonUrl.replace(/\/$/, "");
  const [account, history] = await Promise.all([
    horizonGet<HorizonAccountResponse>(
      input.fetchImpl,
      `${base}/accounts/${encodeURIComponent(input.address)}`,
    ).catch(() => ({ balances: [] })),
    fetchStellarWalletHistory({
      address: input.address,
      usdcIssuer: input.usdcIssuer,
      horizonUrl: input.horizonUrl,
      fetchImpl: input.fetchImpl,
      limit: 5,
    }).catch(() => []),
  ]);

  const balances = account.balances ?? [];
  const native = balances.find((b) => b.asset_type === "native");
  const usdc = balances.find(
    (b) => b.asset_code === "USDC" && b.asset_issuer === input.usdcIssuer,
  );

  return {
    chain: "STELLAR",
    network: "testnet",
    address: input.address,
    usdcIssuer: input.usdcIssuer,
    hasUsdcTrustline: Boolean(usdc),
    xlmBalance: native?.balance ? normalizeDecimal(native.balance) : "0",
    usdcBalance: usdc?.balance ? normalizeDecimal(usdc.balance) : "0",
    explorerUrl: `https://stellar.expert/explorer/testnet/account/${input.address}`,
    history,
  };
}
