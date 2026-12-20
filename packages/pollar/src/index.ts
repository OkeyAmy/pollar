/**
 * @tally/pollar — the only place in the codebase that knows how to move money.
 *
 * The API never signs. Payments are executed in the browser by the human's
 * Pollar session (DPoP-bound, non-extractable key) inside the Signer Console.
 * That is what makes the card revocable: close the console, the agent stops.
 *
 * One rail lives here:
 * - `createBrowserPayer` — Stellar USDC / XLM payment executed by the Pollar session.
 *
 * Everything in this file is pure or takes its I/O as an argument, so it can be
 * unit-tested without a wallet, a network, or a login.
 */
import { explorerUrl, type Asset, type Chain, type Money, type SignerPayment } from "@tally/shared";

/* ────────────────────────────────────────────────────────────────────────────
 * Constants (all public chain data — no secrets)
 * ──────────────────────────────────────────────────────────────────────────── */

/** Circle USDC issuer on Stellar mainnet (7 decimals / stroops). */
export const USDC_STELLAR_ISSUER_MAINNET =
  "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
/** Circle USDC issuer on Stellar testnet (7 decimals / stroops). */
export const USDC_STELLAR_ISSUER_TESTNET =
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

/** Stable code the SDK returns while a wallet is still provisioning. */
export const WALLET_NOT_READY_CODE = "SDK_WALLET_NOT_READY";
/** Stable code when a headless request cannot render the confirmation modal. */
export const CONFIRMATION_UNAVAILABLE_CODE = "SDK_CONFIRMATION_UNAVAILABLE";

const DECIMAL_RE = /^\d+(\.\d+)?$/;

/* ────────────────────────────────────────────────────────────────────────────
 * Types
 * ──────────────────────────────────────────────────────────────────────────── */

export interface PaymentIntent extends SignerPayment {}

export interface PaymentOutcome {
  status: "success" | "pending" | "error";
  hash: string | null;
  explorerUrl: string | null;
  error: string | null;
  /** Machine-readable reason (`SDK_WALLET_NOT_READY`, `COSIGN_PENDING`, …). */
  code?: string | null;
  raw?: unknown;
}

export interface PollarPayer {
  readonly kind: "browser" | "mock";
  pay(intent: PaymentIntent): Promise<PaymentOutcome>;
}

/**
 * The subset of a Pollar transaction outcome this package reads. It mirrors
 * `SubmitOutcome` from `@pollar/core` without taking a dependency on it, so the
 * package stays installable in a headless script.
 */
export interface PollarSubmitOutcome {
  status: string;
  hash?: string;
  details?: string;
  resultCode?: string;
  code?: string;
  message?: string;
}

export type StellarAssetSpec =
  | { type: "native" }
  | { type: "credit_alphanum4" | "credit_alphanum12"; code: string; issuer: string };

/** The subset of @pollar/core's client this package depends on. */
export interface PollarClientLike {
  sendPayment(args: {
    chain?: "STELLAR";
    destination: string;
    /** Decimal string up to 7 fractional digits, e.g. "2.50". */
    amount: string;
    asset: StellarAssetSpec;
  }): Promise<PollarSubmitOutcome>;
}

/* ────────────────────────────────────────────────────────────────────────────
 * Amount conversion (bigint only — never floating point)
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Converts a decimal string to integer stroops (7 decimals) without touching a
 * JS number. Throws on anything Stellar cannot represent, rather than silently
 * truncating (a truncated amount is a wrong payment).
 */
function toBaseUnits(amount: string, decimals: number, label: string): bigint {
  const value = String(amount).trim();
  if (!DECIMAL_RE.test(value)) {
    throw new Error(`${label} amount "${amount}" is not a non-negative decimal string.`);
  }
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > decimals) {
    throw new Error(
      `${label} amount "${amount}" has more than ${decimals} decimal places.`,
    );
  }
  const padded = fraction.padEnd(decimals, "0");
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(padded || "0");
}

/** Stellar USDC and XLM both use 7-decimal stroops (10^7 stroops = 1 unit). */
export function toStellarStroops(amount: Money, asset: Asset): string {
  return toBaseUnits(String(amount), 7, `Stellar ${asset}`).toString();
}

/**
 * Validates and normalizes a decimal string for Stellar payment operations
 * (up to 7 fractional digits, no float conversion).
 */
export function toStellarAmount(amount: Money, asset: Asset): string {
  const stroops = toBaseUnits(String(amount), 7, `Stellar ${asset}`);
  const whole = stroops / 10_000_000n;
  const frac = (stroops % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

/* ────────────────────────────────────────────────────────────────────────────
 * Browser payer
 * ──────────────────────────────────────────────────────────────────────────── */

export interface BrowserPayerOptions {
  /** USDC issuer on Stellar. Defaults to testnet Circle USDC. */
  usdcIssuer?: string;
  /** Network for explorer links. Defaults to testnet. */
  network?: "testnet" | "mainnet";
}

function errorCodeOf(err: unknown): string | null {
  if (err && typeof err === "object" && "code" in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string" && code.length > 0) return code;
  }
  return null;
}

function errorMessageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Maps a Pollar transaction outcome to Tally's receipt shape. */
export function mapPollarOutcome(
  result: PollarSubmitOutcome,
  chain: Chain,
  network: "testnet" | "mainnet" = "testnet",
): PaymentOutcome {
  const hash = typeof result.hash === "string" && result.hash.length > 0 ? result.hash : null;
  const url = hash ? explorerUrl(chain, hash, network) : null;

  if (result.status === "success") {
    return { status: "success", hash, explorerUrl: url, error: null, code: null, raw: result };
  }
  if (result.status === "pending") {
    return { status: "pending", hash, explorerUrl: url, error: null, code: null, raw: result };
  }
  if (result.status === "cosign_pending") {
    return {
      status: "pending",
      hash: null,
      explorerUrl: null,
      error: "Waiting for a co-signer to approve this payment.",
      code: "COSIGN_PENDING",
      raw: result,
    };
  }

  const code = result.code ?? result.resultCode ?? null;
  return {
    status: "error",
    hash,
    explorerUrl: url,
    error: result.message ?? result.details ?? code ?? "Payment failed",
    code,
    raw: result,
  };
}

export function stellarAssetFor(asset: Asset, usdcIssuer?: string): StellarAssetSpec {
  if (asset === "XLM") return { type: "native" };
  return {
    type: "credit_alphanum4",
    code: "USDC",
    issuer: usdcIssuer ?? USDC_STELLAR_ISSUER_TESTNET,
  };
}

export function createBrowserPayer(
  client: PollarClientLike,
  opts: BrowserPayerOptions = {},
): PollarPayer {
  const network = opts.network ?? "testnet";
  return {
    kind: "browser",
    async pay(intent) {
      try {
        const result = await client.sendPayment({
          chain: "STELLAR",
          destination: intent.destination,
          amount: toStellarAmount(intent.amount, intent.asset),
          asset: stellarAssetFor(intent.asset, opts.usdcIssuer),
        });
        return mapPollarOutcome(result, "STELLAR", network);
      } catch (err) {
        return {
          status: "error",
          hash: null,
          explorerUrl: null,
          error: errorMessageOf(err),
          code: errorCodeOf(err),
        };
      }
    },
  };
}

/** True when the payment may succeed later without changing anything. */
export function isRetryableSettlement(outcome: PaymentOutcome): boolean {
  return (
    outcome.code === WALLET_NOT_READY_CODE ||
    outcome.code === CONFIRMATION_UNAVAILABLE_CODE ||
    outcome.code === "COSIGN_PENDING"
  );
}

/* ────────────────────────────────────────────────────────────────────────────
 * Mock payer
 * ──────────────────────────────────────────────────────────────────────────── */

function fnv1a(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** Deterministic 64-hex pseudo-hash: stable across runs, never used on-chain. */
function mockTxHash(intent: PaymentIntent): string {
  const seed = [
    intent.chain,
    intent.chargeId,
    intent.amount,
    intent.asset,
    intent.destination,
    intent.memo ?? "",
  ].join("|");
  const parts: string[] = [];
  for (let i = 0; i < 8; i++) {
    parts.push(fnv1a(`${i}:${seed}`, 0x811c9dc5 + i * 0x9e3779b9).toString(16).padStart(8, "0"));
  }
  return parts.join("");
}

/**
 * Deterministic fake payer for tests and for DEMO_MODE=1 when no key is set.
 * The hash is derived from the intent, so a test can assert on it and a demo
 * can replay the same receipt.
 */
export function createMockPayer(
  opts: { delayMs?: number; hash?: string } = {},
): PollarPayer {
  return {
    kind: "mock",
    async pay(intent) {
      if (opts.delayMs) await new Promise((resolve) => setTimeout(resolve, opts.delayMs));
      const hash = opts.hash ?? mockTxHash(intent);
      return {
        status: "success",
        hash,
        explorerUrl: explorerUrl(intent.chain, hash),
        error: null,
        code: null,
        raw: { mock: true, intent },
      };
    },
  };
}

export function chainLabel(_chain: Chain): string {
  return "Stellar";
}
