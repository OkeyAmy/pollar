/**
 * Runtime configuration. Everything is read from `process.env` with safe
 * defaults so the API boots with no `.env` at all.
 */
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Asset } from "@tally/shared";
import { USDC_STELLAR_ISSUER_TESTNET } from "@tally/pollar";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

function resolveFromRoot(path: string): string {
  return isAbsolute(path) ? path : resolve(REPO_ROOT, path);
}

export type SignerMode = "browser" | "mock";
export type Network = "testnet" | "mainnet";

export interface RateLimitConfig {
  sessionPerMin: number;
  tokensPerMin: number;
  chargesPerMin: number;
  x402PerMin: number;
}

export interface ApiConfig {
  port: number;
  databasePath: string;
  signerMode: SignerMode;
  demoMode: boolean;
  network: Network;

  /** Pollar Server API token verification. */
  pollarSecretKey: string;
  pollarVerifyUrl: string;
  pollarApplicationId: string | null;

  /** Tally's own opaque session (12h max). */
  sessionTtlMs: number;
  sessionSecret: string;

  /** Charge tokens live for 5 minutes. */
  tokenTtlMs: number;
  /** How long `POST /purchases` waits for settlement. */
  purchaseWaitMs: number;
  /** AWAITING_APPROVAL older than this is expired. */
  approvalTtlMs: number;
  /** QUEUED/SIGNING older than this is expired. */
  signerExpiryMs: number;

  webOrigin: string;
  depotOrigin: string;
  allowedOrigins: string[];

  /** Tally settles in USDC (or XLM) on Stellar. */
  settlementAsset: Asset;

  /** On-chain verification & history (Stellar Horizon + Soroban RPC). */
  stellarHorizonUrl: string | null;
  stellarSorobanRpcUrl: string | null;
  stellarUsdcIssuer: string;
  stellarMerchantAddress: string | null;
  stellarSpendPolicyContractId: string | null;
  sorobanSpendPolicyContractId: string | null;
  sorobanRpcUrl: string | null;
  sorobanOperatorSecret: string | null;
  onchainVerify: boolean;
  /** Only ever true for tests or `TALLY_SIGNER_MODE=mock`. */
  allowUnverifiedSettlement: boolean;

  /** x402 fetches are allowlisted. */
  x402AllowedHosts: string[];
  /** Hosted x402 facilitators Tally may delegate verify/settle to. */
  x402Rails: string[];
  /** Optional extra facilitator base URL (must expose /supported). */
  x402FacilitatorUrl: string | null;

  rateLimits: RateLimitConfig;
  enableLogger: boolean;
}

function detectNetwork(): Network {
  const key = `${process.env.POLLAR_SECRET_KEY ?? ""} ${process.env.NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY ?? ""}`;
  return key.includes("mainnet") ? "mainnet" : "testnet";
}

export function loadConfig(overrides: Partial<ApiConfig> = {}): ApiConfig {
  const signerMode: SignerMode =
    (process.env.TALLY_SIGNER_MODE ?? process.env.TAB_SIGNER_MODE) === "mock" ? "mock" : "browser";
  const webOrigin = process.env.WEB_ORIGIN ?? "http://localhost:3000";
  const depotOrigin = process.env.DEPOT_ORIGIN ?? "http://localhost:3001";

  const rawOnchain = (process.env.TALLY_VERIFY_ONCHAIN ?? process.env.TAB_VERIFY_ONCHAIN ?? "1") !== "0";
  const allowUnverifiedSettlement =
    !rawOnchain && (signerMode === "mock" || process.env.NODE_ENV === "test");

  const rawAsset = (process.env.NEXT_PUBLIC_SETTLEMENT_ASSET ?? "USDC").toUpperCase();
  const settlementAsset: Asset = rawAsset === "XLM" ? "XLM" : "USDC";

  const base: ApiConfig = {
    port: Number(process.env.API_PORT ?? process.env.PORT ?? 4000),
    databasePath: resolveFromRoot(process.env.DATABASE_PATH ?? "./data/tally.db"),
    signerMode,
    demoMode: (process.env.TALLY_DEMO_MODE ?? process.env.TAB_DEMO_MODE ?? "1") !== "0",
    network: detectNetwork(),

    pollarSecretKey: process.env.POLLAR_SECRET_KEY ?? "",
    pollarVerifyUrl:
      process.env.POLLAR_VERIFY_URL ??
      "https://server.api.pollar.xyz/v3/tokens/verify",
    pollarApplicationId:
      process.env.POLLAR_APPLICATION_ID ??
      process.env.NEXT_PUBLIC_POLLAR_APP_ID ??
      null,

    sessionTtlMs: 12 * 60 * 60 * 1000,
    sessionSecret:
      process.env.SESSION_SECRET ?? "tab_dev_session_secret_change_me",

    tokenTtlMs: 5 * 60_000,
    purchaseWaitMs: 20_000,
    approvalTtlMs: 10 * 60_000,
    signerExpiryMs: 10 * 60_000,

    webOrigin,
    depotOrigin,
    allowedOrigins: Array.from(
      new Set([
        webOrigin,
        depotOrigin,
        "http://localhost:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:3001",
      ]),
    ),

    settlementAsset,
    stellarHorizonUrl: process.env.STELLAR_HORIZON_URL || null,
    stellarSorobanRpcUrl:
      process.env.SOROBAN_RPC_URL || process.env.STELLAR_SOROBAN_RPC_URL || null,
    sorobanRpcUrl:
      process.env.SOROBAN_RPC_URL || process.env.STELLAR_SOROBAN_RPC_URL || null,
    stellarUsdcIssuer:
      process.env.STELLAR_USDC_ISSUER ||
      process.env.NEXT_PUBLIC_STELLAR_USDC_ISSUER ||
      USDC_STELLAR_ISSUER_TESTNET,
    stellarMerchantAddress: process.env.STELLAR_MERCHANT_ADDRESS || null,
    stellarSpendPolicyContractId:
      process.env.SOROBAN_SPEND_POLICY_CONTRACT_ID ||
      process.env.STELLAR_SPEND_POLICY_CONTRACT_ID ||
      null,
    sorobanSpendPolicyContractId:
      process.env.SOROBAN_SPEND_POLICY_CONTRACT_ID ||
      process.env.STELLAR_SPEND_POLICY_CONTRACT_ID ||
      null,
    sorobanOperatorSecret:
      process.env.SOROBAN_OPERATOR_SECRET ||
      process.env.STELLAR_OPERATOR_SECRET ||
      null,
    onchainVerify: rawOnchain || !allowUnverifiedSettlement,
    allowUnverifiedSettlement,

    x402AllowedHosts: (process.env.X402_ALLOWED_HOSTS ?? "")
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean),
    x402Rails: (process.env.X402_RAILS ?? "x402-org,payai")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
    x402FacilitatorUrl: process.env.X402_FACILITATOR_URL?.trim() || null,

    rateLimits: {
      sessionPerMin: 10,
      tokensPerMin: 60,
      chargesPerMin: 60,
      x402PerMin: 20,
    },
    enableLogger: process.env.NODE_ENV !== "test",
  };

  const merged: ApiConfig = { ...base, ...overrides };
  const contractId =
    overrides.sorobanSpendPolicyContractId !== undefined
      ? overrides.sorobanSpendPolicyContractId
      : overrides.stellarSpendPolicyContractId !== undefined
        ? overrides.stellarSpendPolicyContractId
        : base.sorobanSpendPolicyContractId;
  const rpcUrl =
    overrides.sorobanRpcUrl !== undefined
      ? overrides.sorobanRpcUrl
      : overrides.stellarSorobanRpcUrl !== undefined
        ? overrides.stellarSorobanRpcUrl
        : base.sorobanRpcUrl;
  merged.sorobanSpendPolicyContractId = contractId;
  merged.stellarSpendPolicyContractId = contractId;
  merged.sorobanRpcUrl = rpcUrl;
  merged.stellarSorobanRpcUrl = rpcUrl;
  return merged;
}
