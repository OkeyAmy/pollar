import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { TabClient } from "@tally/agent-kit";
import { createTabServer, SERVER_NAME, SERVER_VERSION } from "./index.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function errorResponse(status: number, code: string, message: string, details?: unknown): Response {
  return json({ error: { code, message, details } }, status);
}

type HttpHandler = (url: string, method: string, body: any) => Response | Promise<Response>;

async function createTestHarness(handler: HttpHandler) {
  const calls: { url: string; method: string; body: any }[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" && init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method, body });
    return handler(url, method, body);
  }) as unknown as typeof fetch;

  const tabClient = new TabClient({
    baseUrl: "http://tally.test",
    apiKey: "tab_agent_test_key",
    fetchImpl,
    retryDelayMs: 0,
  });

  const server = createTabServer(tabClient);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await server.connect(serverTransport);

  const client = new Client({ name: "test-mcp-client", version: "1.0.0" });
  await client.connect(clientTransport);

  return {
    client,
    server,
    tabClient,
    calls,
    close: async () => {
      await client.close().catch(() => {});
      await server.close().catch(() => {});
    },
  };
}

const MOCK_CARD = {
  id: "crd_test_1",
  label: "Agent Dev Card",
  maskedNumber: "4021 •••• •••• 7f3a",
  status: "ACTIVE",
  asset: "USDC",
  budget: { total: "100.00", spent: "25.00", reserved: "5.00" },
  limits: { perCharge: "10.00", daily: "20.00", autoApproveUnder: "5.00" },
  merchants: ["mch_exa", "mch_firecrawl"],
  expiresAt: "2027-01-01T00:00:00.000Z",
};

const MOCK_CHARGE = {
  id: "chg_test_1",
  cardId: "crd_test_1",
  merchantId: "mch_exa",
  merchantName: "Exa AI",
  amount: "2.50",
  asset: "USDC",
  status: "SETTLED",
  receipt: {
    txHash: "0x123abc",
    explorerUrl: "https://stellar.expert/explorer/testnet/tx/0x123abc",
    ledger: 123456,
    amount: "2.50",
    asset: "USDC",
  },
  createdAt: "2026-11-14T12:00:00.000Z",
};

describe("Tally MCP Server (@tally/mcp)", () => {
  it("exports server metadata", () => {
    expect(SERVER_NAME).toBe("tab");
    expect(SERVER_VERSION).toBe("0.1.0");
  });

  it("exposes all 8 expected tools with correct metadata and schemas", async () => {
    const harness = await createTestHarness(() => json({ ok: true }));
    try {
      const { tools } = await harness.client.listTools();
      const toolNames = tools.map((t) => t.name).sort();

      expect(toolNames).toEqual([
        "buy",
        "get_budget",
        "health",
        "list_cards",
        "list_charges",
        "pay_token",
        "request_token",
        "x402_fetch",
      ]);

      const healthTool = tools.find((t) => t.name === "health");
      expect(healthTool?.title).toBe("Tally health");
      expect(healthTool?.inputSchema?.properties).toEqual({});

      const getBudgetTool = tools.find((t) => t.name === "get_budget");
      expect(getBudgetTool?.inputSchema?.required).toContain("cardId");

      const buyTool = tools.find((t) => t.name === "buy");
      expect(buyTool?.inputSchema?.required).toEqual(
        expect.arrayContaining(["cardId", "merchantId", "sku", "amount"]),
      );

      const x402Tool = tools.find((t) => t.name === "x402_fetch");
      expect(x402Tool?.inputSchema?.required).toEqual(
        expect.arrayContaining(["cardId", "url"]),
      );
    } finally {
      await harness.close();
    }
  });

  describe("tool input validation", () => {
    it("rejects get_budget when cardId is missing", async () => {
      const harness = await createTestHarness(() => json({}));
      try {
        const result: any = await harness.client.callTool({ name: "get_budget", arguments: {} });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("Input validation error");
        expect(result.content[0].text).toContain("cardId");
      } finally {
        await harness.close();
      }
    });

    it("rejects buy when required fields are missing", async () => {
      const harness = await createTestHarness(() => json({}));
      try {
        const result: any = await harness.client.callTool({
          name: "buy",
          arguments: { cardId: "crd_1" },
        });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("Input validation error");
        expect(result.content[0].text).toContain("merchantId");
      } finally {
        await harness.close();
      }
    });

    it("rejects request_token when amount or merchantId is missing", async () => {
      const harness = await createTestHarness(() => json({}));
      try {
        const result: any = await harness.client.callTool({
          name: "request_token",
          arguments: { cardId: "crd_1" },
        });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("Input validation error");
      } finally {
        await harness.close();
      }
    });

    it("rejects pay_token when token is missing", async () => {
      const harness = await createTestHarness(() => json({}));
      try {
        const result: any = await harness.client.callTool({
          name: "pay_token",
          arguments: { merchantId: "mch_1", amount: "2.0" },
        });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("Input validation error");
        expect(result.content[0].text).toContain("token");
      } finally {
        await harness.close();
      }
    });

    it("rejects x402_fetch when url is missing", async () => {
      const harness = await createTestHarness(() => json({}));
      try {
        const result: any = await harness.client.callTool({
          name: "x402_fetch",
          arguments: { cardId: "crd_1" },
        });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("Input validation error");
        expect(result.content[0].text).toContain("url");
      } finally {
        await harness.close();
      }
    });
  });

  describe("success payloads", () => {
    it("health: formats status and returns raw health json", async () => {
      const healthData = {
        ok: true,
        mode: "testnet",
        demoMode: true,
        signerOnline: true,
        merchants: 4,
        now: "2026-11-14T12:00:00.000Z",
      };
      const harness = await createTestHarness((url) => {
        if (url.endsWith("/health")) return json(healthData);
        return json({}, 404);
      });
      try {
        const result: any = await harness.client.callTool({ name: "health", arguments: {} });
        expect(result.isError).toBeUndefined();
        expect(result.content[0].text).toContain("Tally is online on testnet (demo rail)");
        expect(result.content[0].text).toContain("the signer is online");
        expect(JSON.parse(result.content[1].text)).toEqual(healthData);
      } finally {
        await harness.close();
      }
    });

    it("list_cards: lists cards and formats remaining budget", async () => {
      const harness = await createTestHarness((url) => {
        if (url.endsWith("/cards")) return json({ cards: [MOCK_CARD] });
        return json({}, 404);
      });
      try {
        const result: any = await harness.client.callTool({ name: "list_cards", arguments: {} });
        expect(result.isError).toBeUndefined();
        expect(result.content[0].text).toContain("This agent can spend from 1 card(s)");
        expect(result.content[0].text).toContain("Agent Dev Card (crd_test_1)");
        expect(JSON.parse(result.content[1].text)).toEqual([MOCK_CARD]);
      } finally {
        await harness.close();
      }
    });

    it("list_cards: handles empty card list gracefully", async () => {
      const harness = await createTestHarness((url) => {
        if (url.endsWith("/cards")) return json({ cards: [] });
        return json({}, 404);
      });
      try {
        const result: any = await harness.client.callTool({ name: "list_cards", arguments: {} });
        expect(result.content[0].text).toContain("This agent has no cards yet");
        expect(JSON.parse(result.content[1].text)).toEqual([]);
      } finally {
        await harness.close();
      }
    });

    it("get_budget: returns card budget details", async () => {
      const harness = await createTestHarness((url) => {
        if (url.includes("/cards/crd_test_1")) return json({ card: MOCK_CARD });
        return json({}, 404);
      });
      try {
        const result: any = await harness.client.callTool({
          name: "get_budget",
          arguments: { cardId: "crd_test_1" },
        });
        expect(result.isError).toBeUndefined();
        expect(result.content[0].text).toContain('"Agent Dev Card" is ACTIVE');
        expect(result.content[0].text).toContain("Allowed merchants: mch_exa, mch_firecrawl");
        expect(JSON.parse(result.content[1].text)).toEqual(MOCK_CARD);
      } finally {
        await harness.close();
      }
    });

    it("buy: formats settled purchase with license key and receipt", async () => {
      const purchaseResult = {
        charge: MOCK_CHARGE,
        sku: { id: "exa-starter", name: "Exa Starter API", price: "2.50", asset: "USDC" },
        licenseKey: "lic_test_sample_123",
        receipt: MOCK_CHARGE.receipt,
      };
      const harness = await createTestHarness((url, method) => {
        if (url.endsWith("/purchases") && method === "POST") return json(purchaseResult);
        return json({}, 404);
      });
      try {
        const result: any = await harness.client.callTool({
          name: "buy",
          arguments: {
            cardId: "crd_test_1",
            merchantId: "mch_exa",
            sku: "exa-starter",
            amount: "2.50",
          },
        });
        expect(result.isError).toBeUndefined();
        expect(result.content[0].text).toContain("Bought Exa Starter API for $2.50 — license lic_test_sample_123");
        expect(result.content[0].text).toContain("Receipt: https://stellar.expert/explorer/testnet/tx/0x123abc");
        expect(JSON.parse(result.content[1].text)).toEqual(purchaseResult);
      } finally {
        await harness.close();
      }
    });

    it("buy: formats pending purchase awaiting human approval", async () => {
      const pendingResult = {
        status: "PENDING",
        charge: { ...MOCK_CHARGE, status: "AWAITING_APPROVAL", amount: "50.00", asset: "USDC", receipt: null },
        sku: { id: "exa-team", name: "Exa Team", price: "50.00", asset: "USDC" },
        licenseKey: null,
      };
      const harness = await createTestHarness((url, method) => {
        if (url.endsWith("/purchases") && method === "POST") return json(pendingResult, 202);
        return json({}, 404);
      });
      try {
        const result: any = await harness.client.callTool({
          name: "buy",
          arguments: {
            cardId: "crd_test_1",
            merchantId: "mch_exa",
            sku: "exa-team",
            amount: "50.00",
          },
        });
        expect(result.isError).toBeUndefined();
        expect(result.content[0].text).toContain("Payment pending — charge chg_test_1 is AWAITING_APPROVAL ($50.00)");
        expect(result.content[0].text).toContain("A human must approve it in the Tally dashboard");
      } finally {
        await harness.close();
      }
    });

    it("list_charges: formats charge history and receipts", async () => {
      const harness = await createTestHarness((url) => {
        if (url.includes("/charges")) return json({ charges: [MOCK_CHARGE] });
        return json({}, 404);
      });
      try {
        const result: any = await harness.client.callTool({
          name: "list_charges",
          arguments: { cardId: "crd_test_1" },
        });
        expect(result.isError).toBeUndefined();
        expect(result.content[0].text).toContain("1 charge(s). Latest: $2.50 at Exa AI — SETTLED");
        expect(result.content[0].text).toContain("https://stellar.expert/explorer/testnet/tx/0x123abc");
        expect(JSON.parse(result.content[1].text)).toEqual([MOCK_CHARGE]);
      } finally {
        await harness.close();
      }
    });

    it("request_token: requests single-use merchant token", async () => {
      const tokenData = {
        token: "tab_ch_sample_tok",
        card: { id: "crd_test_1", maskedNumber: "4021 •••• •••• 7f3a" },
        merchantId: "mch_exa",
        maxAmount: "5.00",
        expiresAt: "2026-11-14T12:05:00.000Z",
      };
      const harness = await createTestHarness((url, method) => {
        if (url.endsWith("/tokens") && method === "POST") return json(tokenData);
        if (url.includes("/cards/crd_test_1")) return json({ card: MOCK_CARD });
        return json({}, 404);
      });
      try {
        const result: any = await harness.client.callTool({
          name: "request_token",
          arguments: { cardId: "crd_test_1", merchantId: "mch_exa", amount: "5.00" },
        });
        expect(result.isError).toBeUndefined();
        expect(result.content[0].text).toContain("Token tab_ch_sample_tok is valid until 2026-11-14T12:05:00.000Z for up to $5.00");
        expect(JSON.parse(result.content[1].text)).toEqual(tokenData);
      } finally {
        await harness.close();
      }
    });

    it("pay_token: redeems token and formats settled response", async () => {
      const chargeData = {
        charge: MOCK_CHARGE,
        replayed: false,
      };
      const harness = await createTestHarness((url, method) => {
        if (url.endsWith("/charges") && method === "POST") return json(chargeData);
        return json({}, 404);
      });
      try {
        const result: any = await harness.client.callTool({
          name: "pay_token",
          arguments: { token: "tab_ch_sample_tok", merchantId: "mch_exa", amount: "2.50" },
        });
        expect(result.isError).toBeUndefined();
        expect(result.content[0].text).toContain("Charge chg_test_1 is SETTLED for $2.50 at Exa AI.");
        expect(JSON.parse(result.content[1].text)).toEqual(chargeData);
      } finally {
        await harness.close();
      }
    });

    it("pay_token: formats charge awaiting human approval", async () => {
      const chargeData = {
        charge: { ...MOCK_CHARGE, status: "AWAITING_APPROVAL", receipt: null },
        replayed: false,
      };
      const harness = await createTestHarness((url, method) => {
        if (url.endsWith("/charges") && method === "POST") return json(chargeData);
        return json({}, 404);
      });
      try {
        const result: any = await harness.client.callTool({
          name: "pay_token",
          arguments: { token: "tab_ch_sample_tok", merchantId: "mch_exa", amount: "2.50" },
        });
        expect(result.isError).toBeUndefined();
        expect(result.content[0].text).toContain("Charge chg_test_1 is awaiting human approval for $2.50.");
      } finally {
        await harness.close();
      }
    });

    it("x402_fetch: handles settled x402 payment and body", async () => {
      const x402Payload = {
        status: "SETTLED",
        requestId: "req_402_1",
        chargeId: "chg_test_1",
        receipt: MOCK_CHARGE.receipt,
        body: { data: "premium content" },
      };
      const harness = await createTestHarness((url, method) => {
        if (url.includes("/x402/requests") && method === "POST") {
          return json(x402Payload);
        }
        return json({}, 404);
      });
      try {
        const result: any = await harness.client.callTool({
          name: "x402_fetch",
          arguments: { cardId: "crd_test_1", url: "https://api.example.com/data" },
        });
        expect(result.isError).toBeUndefined();
        expect(result.content[0].text).toContain("Paid $2.50 for https://api.example.com/data.");
        expect(result.content[0].text).toContain("Receipt: https://stellar.expert/explorer/testnet/tx/0x123abc");
      } finally {
        await harness.close();
      }
    });

    it("x402_fetch: handles pending x402 payment awaiting approval", async () => {
      const harness = await createTestHarness(() => json({}));
      vi.spyOn(harness.tabClient, "x402").mockResolvedValueOnce({
        status: "PENDING",
        pending: true,
        requestId: "req_402_pending",
        chargeId: "chg_pending_1",
        body: null,
        receipt: null,
        error: null,
        idempotencyKey: "test_key_pending",
      });
      try {
        const result: any = await harness.client.callTool({
          name: "x402_fetch",
          arguments: { cardId: "crd_test_1", url: "https://api.example.com/data" },
        });
        expect(result.isError).toBeUndefined();
        expect(result.content[0].text).toContain("The x402 payment is PENDING — request req_402_pending, charge chg_pending_1.");
      } finally {
        await harness.close();
      }
    });

    it("x402_fetch: marks isError true when payment status is not SETTLED", async () => {
      const failedX402Payload = {
        status: "FAILED",
        requestId: "req_402_failed",
        chargeId: "chg_failed_1",
        receipt: null,
      };
      const harness = await createTestHarness((url, method) => {
        if (url.includes("/x402/requests") && method === "POST") {
          return json(failedX402Payload);
        }
        return json({}, 404);
      });
      try {
        const result: any = await harness.client.callTool({
          name: "x402_fetch",
          arguments: { cardId: "crd_test_1", url: "https://api.example.com/data" },
        });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("The x402 payment failed — https://api.example.com/data was not paid.");
      } finally {
        await harness.close();
      }
    });
  });

  describe("structured error handling across HTTP boundaries (401, 403, 402, 500)", () => {
    it("handles 401 Unauthorized with structured error payload", async () => {
      const harness = await createTestHarness(() =>
        errorResponse(401, "UNAUTHORIZED", "Invalid or revoked agent API key", {
          hint: "Rotate key in dashboard",
        }),
      );
      try {
        const result: any = await harness.client.callTool({ name: "health", arguments: {} });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("Tally could not read health");
        const parsed = JSON.parse(result.content[1].text);
        expect(parsed.code).toBe("UNAUTHORIZED");
        expect(parsed.status).toBe(401);
        expect(parsed.message).toContain("Invalid or revoked agent API key");
        expect(parsed.details).toEqual({ hint: "Rotate key in dashboard" });
      } finally {
        await harness.close();
      }
    });

    it("handles 403 Forbidden / Policy Denial with structured error payload", async () => {
      const harness = await createTestHarness(() =>
        errorResponse(403, "MERCHANT_NOT_ALLOWED", "Card is restricted to [mch_exa]", {
          allowed: ["mch_exa"],
          attempted: "mch_other",
        }),
      );
      try {
        const result: any = await harness.client.callTool({
          name: "buy",
          arguments: {
            cardId: "crd_test_1",
            merchantId: "mch_other",
            sku: "sku_1",
            amount: "10.00",
          },
        });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("Tally could not buy this SKU");
        const parsed = JSON.parse(result.content[1].text);
        expect(parsed.code).toBe("MERCHANT_NOT_ALLOWED");
        expect(parsed.status).toBe(403);
        expect(parsed.details).toEqual({ allowed: ["mch_exa"], attempted: "mch_other" });
      } finally {
        await harness.close();
      }
    });

    it("handles 402 Payment Required / Insufficient Budget with structured error payload", async () => {
      const harness = await createTestHarness(() =>
        errorResponse(402, "INSUFFICIENT_FUNDS", "Card budget remaining: 2.00 USDC, requested: 15.00 USDC", {
          remaining: "2.00",
          requested: "15.00",
        }),
      );
      try {
        const result: any = await harness.client.callTool({
          name: "get_budget",
          arguments: { cardId: "crd_empty" },
        });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("Tally could not read the budget");
        const parsed = JSON.parse(result.content[1].text);
        expect(parsed.code).toBe("INSUFFICIENT_FUNDS");
        expect(parsed.status).toBe(402);
      } finally {
        await harness.close();
      }
    });

    it("handles 500 Internal Server Error with structured error payload", async () => {
      const harness = await createTestHarness(() =>
        errorResponse(500, "INTERNAL_ERROR", "Database connection pool exhausted", {
          service: "tally-api",
        }),
      );
      try {
        const result: any = await harness.client.callTool({
          name: "list_charges",
          arguments: {},
        });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("Tally could not list charges");
        const parsed = JSON.parse(result.content[1].text);
        expect(parsed.code).toBe("INTERNAL_ERROR");
        expect(parsed.status).toBe(500);
      } finally {
        await harness.close();
      }
    });

    it("handles unexpected non-TabApiError exceptions gracefully", async () => {
      const harness = await createTestHarness(() => {
        throw new Error("Local unexpected socket failure");
      });
      try {
        const result: any = await harness.client.callTool({ name: "health", arguments: {} });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("Tally could not read health");
        const parsed = JSON.parse(result.content[1].text);
        expect(parsed.code).toBe("NETWORK");
      } finally {
        await harness.close();
      }
    });
  });
});
