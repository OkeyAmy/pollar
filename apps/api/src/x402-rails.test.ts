import { describe, expect, it } from "vitest";
import {
  normalizeX402Network,
  pickX402Rail,
  probeX402Rail,
  resolveX402Rails,
  STELLAR_TESTNET,
  STELLAR_MAINNET,
  type X402RailDefinition,
} from "./x402-rails.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const rail: X402RailDefinition = {
  id: "test",
  name: "Test rail",
  url: "https://rail.test",
  docs: "https://rail.test/docs",
  auth: "none",
  production: false,
  note: "",
};

describe("x402 rails", () => {
  it("normalizes v1 Stellar names to CAIP-2", () => {
    expect(normalizeX402Network("stellar-testnet")).toBe(STELLAR_TESTNET);
    expect(normalizeX402Network("stellar")).toBe(STELLAR_MAINNET);
    expect(normalizeX402Network("stellar-mainnet")).toBe(STELLAR_MAINNET);
    expect(normalizeX402Network("eip155:8453")).toBe("eip155:8453");
  });

  it("keeps only known rails and appends a custom URL once", () => {
    const resolved = resolveX402Rails({
      ids: ["x402-org", "missing", "x402-org", "payai"],
      customUrl: "https://facilitator.example/",
    });
    expect(resolved.map((item) => item.id)).toEqual(["x402-org", "payai", "custom"]);
    expect(resolved[2]!.url).toBe("https://facilitator.example");
  });

  it("probes /supported and separates testnet from mainnet", async () => {
    const fetchImpl = (async () =>
      json({
        kinds: [
          { x402Version: 1, scheme: "exact", network: "stellar-testnet", extra: { feePayer: "TEST1" } },
          { x402Version: 2, scheme: "exact", network: STELLAR_TESTNET, extra: { feePayer: "TEST2" } },
          { x402Version: 2, scheme: "exact", network: STELLAR_MAINNET, extra: { feePayer: "MAIN" } },
        ],
      })) as typeof fetch;

    const status = await probeX402Rail(rail, fetchImpl);
    expect(status.reachable).toBe(true);
    expect(status.stellarTestnet.map((item) => item.feePayer)).toEqual(["TEST2", "TEST1"]);
    expect(status.stellarMainnet[0]!.feePayer).toBe("MAIN");
  });

  it("reports an unreachable rail instead of throwing", async () => {
    const fetchImpl = (async () => {
      throw new Error("boom");
    }) as typeof fetch;

    const status = await probeX402Rail(rail, fetchImpl);
    expect(status.reachable).toBe(false);
    expect(status.error).toBe("boom");
    expect(pickX402Rail([status])).toBeNull();
  });
});
