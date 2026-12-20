import { describe, expect, it } from "vitest";
import {
  USDC_STELLAR_ISSUER_TESTNET,
  createBrowserPayer,
  createMockPayer,
  type PollarClientLike,
  type PollarSubmitOutcome,
  type StellarAssetSpec,
} from "./index";
import { intent } from "./intent.fixture";

interface SendPaymentCall {
  chain?: "STELLAR";
  destination: string;
  amount: string;
  asset: StellarAssetSpec;
}

/** A recording fake: no network, no SDK, no vi.fn typing games. */
function fakeClient(
  outcome: PollarSubmitOutcome | ((call: SendPaymentCall) => Promise<PollarSubmitOutcome>),
) {
  const calls: SendPaymentCall[] = [];
  const client: PollarClientLike & { calls: SendPaymentCall[] } = {
    calls,
    async sendPayment(args) {
      calls.push(args);
      return typeof outcome === "function" ? outcome(args) : outcome;
    },
  };
  return client;
}

const STELLAR_DEST = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";

describe("createBrowserPayer — Stellar", () => {
  it("sends decimal amount and Stellar USDC credit_alphanum4 asset", async () => {
    const client = fakeClient({ status: "success", hash: "s1" });
    const outcome = await createBrowserPayer(client).pay(
      intent({ destination: STELLAR_DEST }),
    );

    expect(client.calls[0]).toEqual({
      chain: "STELLAR",
      destination: STELLAR_DEST,
      amount: "2.5",
      asset: {
        type: "credit_alphanum4",
        code: "USDC",
        issuer: USDC_STELLAR_ISSUER_TESTNET,
      },
    });
    expect(outcome).toMatchObject({ status: "success", hash: "s1", error: null });
    expect(outcome.explorerUrl).toBe("https://stellar.expert/explorer/testnet/tx/s1");
  });

  it("sends native asset spec for XLM intents", async () => {
    const client = fakeClient({ status: "success", hash: "xlm1" });
    const outcome = await createBrowserPayer(client).pay(
      intent({ destination: STELLAR_DEST, asset: "XLM", amount: "10" }),
    );

    expect(client.calls[0]).toEqual({
      chain: "STELLAR",
      destination: STELLAR_DEST,
      amount: "10",
      asset: { type: "native" },
    });
    expect(outcome.status).toBe("success");
  });

  it("maps 'pending' to pending and keeps the hash", async () => {
    const client = fakeClient({ status: "pending", hash: "0xdead" });
    const outcome = await createBrowserPayer(client).pay(intent());
    expect(outcome.status).toBe("pending");
    expect(outcome.hash).toBe("0xdead");
    expect(outcome.error).toBeNull();
  });

  it("maps cosign_pending to pending with a human-readable reason", async () => {
    const client = fakeClient({ status: "cosign_pending" });
    const outcome = await createBrowserPayer(client).pay(intent());
    expect(outcome.status).toBe("pending");
    expect(outcome.hash).toBeNull();
    expect(outcome.code).toBe("COSIGN_PENDING");
    expect(outcome.error).toMatch(/approve/i);
  });

  it("maps a wallet-not-ready outcome to a retryable coded error", async () => {
    const client = fakeClient({
      status: "error",
      code: "SDK_WALLET_NOT_READY",
      message: "wallet is still being prepared",
    });
    const outcome = await createBrowserPayer(client).pay(intent());
    expect(outcome.status).toBe("error");
    expect(outcome.code).toBe("SDK_WALLET_NOT_READY");
    expect(outcome.error).toBe("wallet is still being prepared");
  });

  it("prefers message, then details, then code for the error string", async () => {
    const cases: Array<[PollarSubmitOutcome, string]> = [
      [{ status: "error", message: "msg", details: "det", code: "CODE" }, "msg"],
      [{ status: "error", details: "det", code: "CODE" }, "det"],
      [{ status: "error", code: "CODE" }, "CODE"],
      [{ status: "error" }, "Payment failed"],
    ];
    for (const [result, expected] of cases) {
      const outcome = await createBrowserPayer(fakeClient(result)).pay(intent());
      expect(outcome.error).toBe(expected);
    }
  });

  it("turns a thrown SDK error into an error outcome with the code and message", async () => {
    const error = Object.assign(new Error("confirmation required"), {
      code: "SDK_CONFIRMATION_UNAVAILABLE",
    });
    const client = fakeClient(async () => {
      throw error;
    });
    const outcome = await createBrowserPayer(client).pay(intent());
    expect(outcome).toMatchObject({
      status: "error",
      hash: null,
      code: "SDK_CONFIRMATION_UNAVAILABLE",
      error: "confirmation required",
    });
  });
});

describe("createMockPayer", () => {
  it("returns a deterministic success with a 64-hex hash and explorer url", async () => {
    const payer = createMockPayer();
    const a = await payer.pay(intent());
    const b = await payer.pay(intent());
    expect(payer.kind).toBe("mock");
    expect(a.status).toBe("success");
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.hash).toBe(b.hash);
    expect(a.explorerUrl).toBe(`https://stellar.expert/explorer/testnet/tx/${a.hash}`);
  });

  it("changes the hash when the charge changes", async () => {
    const payer = createMockPayer();
    const a = await payer.pay(intent({ chargeId: "chg_aaaaaaaaaaaaaaaa" }));
    const b = await payer.pay(intent({ chargeId: "chg_bbbbbbbbbbbbbbbb" }));
    expect(a.hash).not.toBe(b.hash);
  });

  it("accepts an explicit hash for scripted demos", async () => {
    const payer = createMockPayer({ hash: "f".repeat(64) });
    expect((await payer.pay(intent())).hash).toBe("f".repeat(64));
  });
});
