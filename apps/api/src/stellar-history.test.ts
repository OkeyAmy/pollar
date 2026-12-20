import { describe, expect, it } from "vitest";
import { USDC_STELLAR_ISSUER_TESTNET } from "@tally/pollar";
import {
  fetchStellarMerchantSettlement,
  fetchStellarWalletHistory,
  StellarHistoryError,
} from "./stellar-history.js";

const ADDRESS = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
const OTHER = "GB3JDWCQWJ5VQXV3H4U5F2Q3K5X5M6N7P8Q9R2S3T4U5V6W7X8Y9Z2A3";

function mockHorizon(routes: Record<string, { status?: number; body: unknown }>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    for (const [needle, res] of Object.entries(routes)) {
      if (url.includes(needle)) {
        return new Response(JSON.stringify(res.body), {
          status: res.status ?? 200,
          headers: { "content-type": "application/json" },
        });
      }
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
}

describe("fetchStellarWalletHistory", () => {
  it("parses USDC and XLM payments from Horizon", async () => {
    const fetchImpl = mockHorizon({
      "/payments": {
        body: {
          _embedded: {
            records: [
              {
                transaction_hash: "tx_usdc_1",
                transaction_successful: true,
                created_at: "2026-11-14T12:00:00Z",
                type: "payment",
                from: ADDRESS,
                to: OTHER,
                amount: "2.5000000",
                asset_type: "credit_alphanum4",
                asset_code: "USDC",
                asset_issuer: USDC_STELLAR_ISSUER_TESTNET,
              },
              {
                transaction_hash: "tx_xlm_1",
                transaction_successful: true,
                created_at: "2026-11-14T11:00:00Z",
                type: "payment",
                from: OTHER,
                to: ADDRESS,
                amount: "100.0000000",
                asset_type: "native",
              },
            ],
          },
        },
      },
    });

    const txs = await fetchStellarWalletHistory({
      address: ADDRESS,
      usdcIssuer: USDC_STELLAR_ISSUER_TESTNET,
      horizonUrl: "https://horizon-testnet.stellar.org",
      fetchImpl,
    });

    expect(txs).toHaveLength(2);
    expect(txs[0]).toMatchObject({
      hash: "tx_usdc_1",
      direction: "out",
      asset: "USDC",
      amount: "2.5",
      counterparty: OTHER,
      explorerUrl: "https://stellar.expert/explorer/testnet/tx/tx_usdc_1",
    });
    expect(txs[1]).toMatchObject({
      hash: "tx_xlm_1",
      direction: "in",
      asset: "XLM",
      amount: "100",
      counterparty: OTHER,
    });
  });

  it("returns an empty array for an unfunded Stellar account (404)", async () => {
    const fetchImpl = mockHorizon({
      "/payments": { status: 404, body: { status: 404 } },
    });
    const txs = await fetchStellarWalletHistory({
      address: "GNEWUNFUNDEDACCOUNTADDRESS000000000000000000000000000000",
      usdcIssuer: USDC_STELLAR_ISSUER_TESTNET,
      horizonUrl: "https://horizon-testnet.stellar.org",
      fetchImpl,
    });
    expect(txs).toEqual([]);
  });

  it("throws StellarHistoryError when Horizon returns 500", async () => {
    const fetchImpl = mockHorizon({
      "/payments": { status: 500, body: {} },
    });
    await expect(
      fetchStellarWalletHistory({
        address: "GFAILACCOUNTADDRESS0000000000000000000000000000000000000",
        usdcIssuer: USDC_STELLAR_ISSUER_TESTNET,
        horizonUrl: "https://horizon-testnet.stellar.org",
        fetchImpl,
      }),
    ).rejects.toBeInstanceOf(StellarHistoryError);
  });
});

describe("fetchStellarMerchantSettlement", () => {
  it("reads XLM and USDC trustline balances from Horizon", async () => {
    const fetchImpl = mockHorizon({
      "/payments": { body: { _embedded: { records: [] } } },
      "/accounts/": {
        body: {
          balances: [
            { asset_type: "native", balance: "9998.5000000" },
            {
              asset_type: "credit_alphanum4",
              asset_code: "USDC",
              asset_issuer: USDC_STELLAR_ISSUER_TESTNET,
              balance: "42.5000000",
            },
          ],
        },
      },
    });

    const settlement = await fetchStellarMerchantSettlement({
      address: OTHER,
      usdcIssuer: USDC_STELLAR_ISSUER_TESTNET,
      horizonUrl: "https://horizon-testnet.stellar.org",
      fetchImpl,
    });

    expect(settlement).toMatchObject({
      chain: "STELLAR",
      network: "testnet",
      address: OTHER,
      hasUsdcTrustline: true,
      xlmBalance: "9998.5",
      usdcBalance: "42.5",
      explorerUrl: `https://stellar.expert/explorer/testnet/account/${OTHER}`,
    });
  });
});
