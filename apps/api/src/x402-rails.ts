/**
 * Stellar x402 rails.
 *
 * Tally does not implement the x402 payment route. A hosted facilitator owns
 * verification and settlement; this module only knows which facilitators exist,
 * asks them what they support (`GET /supported`), and forwards a signed payment
 * payload to `/verify` or `/settle`.
 *
 * The rail list is deliberately small and fixed, so a request can never be
 * pointed at an arbitrary host.
 */

export const STELLAR_TESTNET = "stellar:testnet";
export const STELLAR_MAINNET = "stellar:pubnet";

export type X402RailAuth = "none" | "api-key";
export type X402RailAction = "verify" | "settle";

export interface X402RailDefinition {
  id: string;
  name: string;
  /** Base URL. `/supported`, `/verify`, and `/settle` live under it. */
  url: string;
  docs: string;
  auth: X402RailAuth;
  /** Has a documented production/mainnet path. */
  production: boolean;
  note: string;
}

export interface X402RailCapability {
  x402Version: number;
  scheme: string;
  network: string;
  feePayer: string | null;
}

export interface X402RailStatus extends X402RailDefinition {
  reachable: boolean;
  latencyMs: number | null;
  error: string | null;
  stellarTestnet: X402RailCapability[];
  stellarMainnet: X402RailCapability[];
}

export interface X402RailCallResult {
  rail: string;
  action: X402RailAction;
  upstreamStatus: number;
  ok: boolean;
  body: unknown;
}

/**
 * Hosted facilitators with a free/no-account Stellar lane. Tally can use these
 * without holding a facilitator key or running x402 settlement itself.
 */
export const BUILTIN_X402_RAILS: readonly X402RailDefinition[] = [
  {
    id: "x402-org",
    name: "x402.org",
    url: "https://x402.org/facilitator",
    docs: "https://docs.x402.org/core-concepts/network-and-token-support",
    auth: "none",
    production: false,
    note: "Public testnet facilitator. No account or API key.",
  },
  {
    id: "payai",
    name: "PayAI",
    url: "https://facilitator.payai.network",
    docs: "https://docs.payai.network/x402/facilitators/introduction",
    auth: "none",
    production: true,
    note: "Free credits to start, no key. Stellar exact and batch settlement.",
  },
];

/** v1 short names that a facilitator may still advertise. */
export function normalizeX402Network(network: string): string {
  const lower = network.toLowerCase();
  if (lower === "stellar-testnet" || lower === "stellar:testnet") return STELLAR_TESTNET;
  if (lower === "stellar" || lower === "stellar-mainnet" || lower === "stellar:pubnet") {
    return STELLAR_MAINNET;
  }
  return network;
}

function toCapability(value: unknown): X402RailCapability | null {
  if (!value || typeof value !== "object") return null;
  const kind = value as {
    x402Version?: unknown;
    scheme?: unknown;
    network?: unknown;
    extra?: { feePayer?: unknown; facilitatorAddress?: unknown } | null;
  };
  if (typeof kind.scheme !== "string" || typeof kind.network !== "string") return null;
  const version = Number(kind.x402Version);
  const feePayer =
    typeof kind.extra?.feePayer === "string"
      ? kind.extra.feePayer
      : typeof kind.extra?.facilitatorAddress === "string"
        ? kind.extra.facilitatorAddress
        : null;
  return {
    x402Version: Number.isFinite(version) ? version : 0,
    scheme: kind.scheme,
    network: normalizeX402Network(kind.network),
    feePayer,
  };
}

function stellarCapabilities(kinds: X402RailCapability[], network: string): X402RailCapability[] {
  return kinds
    .filter((kind) => kind.network === network)
    .sort((a, b) => b.x402Version - a.x402Version);
}

/** Keep only rails the operator asked for, plus an optional custom rail. */
export function resolveX402Rails(input: {
  ids: readonly string[];
  customUrl?: string | null;
}): X402RailDefinition[] {
  const byId = new Map(BUILTIN_X402_RAILS.map((rail) => [rail.id, rail]));
  const resolved: X402RailDefinition[] = [];
  const seen = new Set<string>();

  for (const raw of input.ids) {
    const id = raw.trim();
    if (!id) continue;
    const rail = byId.get(id);
    if (!rail || seen.has(rail.url)) continue;
    seen.add(rail.url);
    resolved.push(rail);
  }

  const customUrl = input.customUrl?.trim().replace(/\/+$/, "");
  if (customUrl && !seen.has(customUrl)) {
    resolved.push({
      id: "custom",
      name: "Custom facilitator",
      url: customUrl,
      docs: customUrl,
      auth: "none",
      production: false,
      note: "Configured with X402_FACILITATOR_URL.",
    });
  }

  return resolved;
}

function withTimeout(ms: number): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return {
    signal: controller.signal,
    clear: () => clearTimeout(timer),
  };
}

/** Ask one rail what it supports. Failure is reported, never thrown. */
export async function probeX402Rail(
  rail: X402RailDefinition,
  fetchImpl: typeof fetch,
  options: { timeoutMs?: number } = {},
): Promise<X402RailStatus> {
  const started = Date.now();
  const timeout = withTimeout(options.timeoutMs ?? 5_000);

  const base: X402RailStatus = {
    ...rail,
    reachable: false,
    latencyMs: null,
    error: null,
    stellarTestnet: [],
    stellarMainnet: [],
  };

  if (rail.auth === "api-key") {
    return { ...base, error: "This rail needs a facilitator API key." };
  }

  try {
    const response = await fetchImpl(`${rail.url}/supported`, {
      headers: { accept: "application/json" },
      redirect: "manual",
      signal: timeout.signal,
    });
    if (!response.ok) {
      return {
        ...base,
        latencyMs: Date.now() - started,
        error: `The rail answered HTTP ${response.status}.`,
      };
    }
    const payload = (await response.json()) as { kinds?: unknown } | null;
    const kinds = Array.isArray(payload?.kinds)
      ? payload.kinds.map(toCapability).filter((kind): kind is X402RailCapability => kind !== null)
      : [];

    return {
      ...base,
      reachable: true,
      latencyMs: Date.now() - started,
      stellarTestnet: stellarCapabilities(kinds, STELLAR_TESTNET),
      stellarMainnet: stellarCapabilities(kinds, STELLAR_MAINNET),
    };
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "The rail did not answer in time."
        : error instanceof Error
          ? error.message
          : "The rail could not be reached.";
    return { ...base, latencyMs: Date.now() - started, error: message };
  } finally {
    timeout.clear();
  }
}

export async function probeX402Rails(
  rails: readonly X402RailDefinition[],
  fetchImpl: typeof fetch,
  options: { timeoutMs?: number } = {},
): Promise<X402RailStatus[]> {
  return Promise.all(rails.map((rail) => probeX402Rail(rail, fetchImpl, options)));
}

/** First reachable rail that advertises a Stellar testnet exact payment. */
export function pickX402Rail(statuses: readonly X402RailStatus[]): X402RailStatus | null {
  return (
    statuses.find(
      (status) =>
        status.reachable &&
        status.stellarTestnet.some((capability) => capability.scheme === "exact"),
    ) ?? null
  );
}

/**
 * Forward a signed x402 payload to the rail. The rail — not Tally — verifies
 * and settles it. The body is passed through unchanged so protocol changes do
 * not become Tally code.
 */
export async function callX402Rail(input: {
  rail: X402RailDefinition;
  action: X402RailAction;
  body: unknown;
  fetchImpl: typeof fetch;
  timeoutMs?: number;
}): Promise<X402RailCallResult> {
  const timeout = withTimeout(input.timeoutMs ?? 12_000);
  try {
    const response = await input.fetchImpl(`${input.rail.url}/${input.action}`, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify(input.body),
      redirect: "manual",
      signal: timeout.signal,
    });

    let body: unknown = null;
    const text = await response.text();
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = { raw: text.slice(0, 2_000) };
      }
    }

    return {
      rail: input.rail.id,
      action: input.action,
      upstreamStatus: response.status,
      ok: response.ok,
      body,
    };
  } finally {
    timeout.clear();
  }
}
