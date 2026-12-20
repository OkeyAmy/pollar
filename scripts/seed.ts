#!/usr/bin/env node
/**
 * Tally seed — merchants, SKUs, and an optional demo user/agent/card.
 *
 * Idempotent by construction: fixed ids + `ON CONFLICT` upserts. Running it
 * twice never duplicates merchants, SKUs, users, agents or cards.
 *
 * Tally settles on Stellar (USDC & XLM). The merchant settlement address comes
 * from `STELLAR_MERCHANT_ADDRESS`.
 */
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb, Repo } from "../packages/db/src/index.js";
import {
  KEY_PREFIX,
  newId,
  type LedgerEventType,
  type Merchant,
  type Sku,
} from "../packages/shared/src/index.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
try {
  process.loadEnvFile(resolve(ROOT, ".env"));
} catch {
  /* no .env — defaults below still work */
}

const DATA_DIR = process.env.TALLY_DATA_DIR
  ? resolve(process.env.TALLY_DATA_DIR)
  : resolve(ROOT, "data");
const MERCHANT_FILE = resolve(DATA_DIR, "merchant.json");
const DEMO_FILE = resolve(DATA_DIR, "demo.json");

const DB_PATH_RAW = process.env.DATABASE_PATH ?? "./data/tally.db";
const DB_PATH =
  DB_PATH_RAW === ":memory:" || isAbsolute(DB_PATH_RAW) ? DB_PATH_RAW : resolve(ROOT, DB_PATH_RAW);

/* ─────────────────────────────────────────────────────────────────────────────
 * Stellar settlement wallet
 * ──────────────────────────────────────────────────────────────────────────── */

const STELLAR_PUBKEY = /^G[A-Z2-7]{55}$/;

function resolveSettlement(): { address: string; source: string; warnings: string[] } {
  const warnings: string[] = [];
  const address = process.env.STELLAR_MERCHANT_ADDRESS?.trim() || "";

  if (!address) {
    throw new Error(
      "STELLAR_MERCHANT_ADDRESS is required. Set a Stellar G-address in .env and run `pnpm stellar:check`.",
    );
  }
  if (!STELLAR_PUBKEY.test(address)) {
    throw new Error("STELLAR_MERCHANT_ADDRESS is not a valid Stellar G-address (56 chars, base32).");
  }

  warnings.push(
    `Fund the merchant on Stellar testnet via Friendbot (https://friendbot.stellar.org/?addr=${address}) and add a USDC trustline.`,
  );
  return {
    address,
    source: "env:STELLAR_MERCHANT_ADDRESS",
    warnings,
  };
}

function writeMerchantFile(input: { address: string; source: string }): void {
  mkdirSync(DATA_DIR, { recursive: true });
  const record = {
    chain: "STELLAR",
    network: "testnet",
    address: input.address,
    asset: "USDC",
    source: input.source,
    updatedAt: new Date().toISOString(),
    note: "Merchant settlement wallet chosen by scripts/seed.ts. No secret is stored here.",
  };
  writeFileSync(MERCHANT_FILE, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  try {
    chmodSync(MERCHANT_FILE, 0o600);
  } catch {
    /* best effort on filesystems without POSIX modes */
  }
}

/* ─────────────────────────────────────────────────────────────────────────────
 * Seed data
 * ──────────────────────────────────────────────────────────────────────────── */

const NOW = new Date().toISOString();

function merchants(settlementAddress: string): Merchant[] {
  return [
    {
      id: "mch_exa",
      name: "Soroban RPC",
      domain: "soroban.stellar.org",
      emoji: "🛰️",
      category: "rpc",
      settlementAddress,
      settlementChain: "STELLAR",
      createdAt: NOW,
    },
    {
      id: "mch_firecrawl",
      name: "Firecrawl",
      domain: "firecrawl.dev",
      emoji: "🔥",
      category: "scraping",
      settlementAddress,
      settlementChain: "STELLAR",
      createdAt: NOW,
    },
    {
      id: "mch_openai",
      name: "OpenAI",
      domain: "openai.com",
      emoji: "🤖",
      category: "ai",
      settlementAddress,
      settlementChain: "STELLAR",
      createdAt: NOW,
    },
  ];
}

const SKUS: Sku[] = [
  {
    id: "exa-starter",
    merchantId: "mch_exa",
    name: "Soroban RPC Starter",
    description: "1M Soroban RPC credits",
    price: "2.50",
    unit: "1M RPC credits",
    licensePrefix: "SOROBAN",
  },
  {
    id: "exa-pro",
    merchantId: "mch_exa",
    name: "Soroban RPC Pro",
    description: "10M Soroban RPC credits",
    price: "9.00",
    unit: "10M RPC credits",
    licensePrefix: "SOROBAN",
  },
  {
    id: "firecrawl-1k",
    merchantId: "mch_firecrawl",
    name: "Firecrawl 1K",
    description: "1,000 pages crawled",
    price: "4.00",
    unit: "1,000 pages",
    licensePrefix: "FIRE",
  },
  {
    id: "firecrawl-10k",
    merchantId: "mch_firecrawl",
    name: "Firecrawl 10K",
    description: "10,000 pages crawled",
    price: "19.00",
    unit: "10,000 pages",
    licensePrefix: "FIRE",
  },
  {
    id: "openai-5",
    merchantId: "mch_openai",
    name: "OpenAI $5",
    description: "API credit",
    price: "5.00",
    unit: "$5 credit",
    licensePrefix: "OAI",
  },
  {
    id: "openai-20",
    merchantId: "mch_openai",
    name: "OpenAI $20",
    description: "API credit",
    price: "20.00",
    unit: "$20 credit",
    licensePrefix: "OAI",
  },
];

/* ─────────────────────────────────────────────────────────────────────────────
 * Demo user / agent / card
 * ──────────────────────────────────────────────────────────────────────────── */

const DEMO_USER_ID = "usr_demo";
const DEMO_POLLAR_ID = "pollar_demo";
const DEMO_AGENT_ID = "agt_demo";
const DEMO_CARD_ID = "crd_demo";

function event(
  repo: Repo,
  ownerId: string,
  cardId: string | null,
  type: LedgerEventType,
  actor: string,
  summary: string,
  data: Record<string, unknown> = {},
): void {
  repo.appendEvent({
    id: newId("event"),
    ownerId,
    cardId,
    chargeId: null,
    type,
    actor,
    summary,
    data,
    createdAt: new Date().toISOString(),
  });
}

function readDemoFile(): { apiKey?: string } | null {
  if (!existsSync(DEMO_FILE)) return null;
  try {
    return JSON.parse(readFileSync(DEMO_FILE, "utf8")) as { apiKey?: string };
  } catch {
    return null;
  }
}

function writeDemoFile(file: {
  userId: string;
  agentId: string;
  cardId: string;
  apiKey: string;
}): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(
    DEMO_FILE,
    `${JSON.stringify(
      { ...file, createdAt: new Date().toISOString(), note: "Demo agent key — never commit." },
      null,
      2,
    )}\n`,
    { mode: 0o600 },
  );
  try {
    chmodSync(DEMO_FILE, 0o600);
  } catch {
    /* best effort */
  }
}

/* ─────────────────────────────────────────────────────────────────────────────
 * Main
 * ──────────────────────────────────────────────────────────────────────────── */

async function main(): Promise<void> {
  const db = openDb(DB_PATH);
  const repo = new Repo(db);

  const settlement = resolveSettlement();
  writeMerchantFile(settlement);

  repo.setMeta("settlement.chain", "STELLAR");
  repo.setMeta("settlement.address", settlement.address);
  repo.setMeta("settlement.asset", "USDC");
  repo.setMeta("settlement.source", settlement.source);
  repo.setMeta("settlement.verified", "0");
  repo.setMeta("seed.merchant_wallet", settlement.address);

  db.prepare("DELETE FROM merchants WHERE id = 'mch_x402'").run();
  for (const merchant of merchants(settlement.address)) repo.upsertMerchant(merchant);
  for (const sku of SKUS) repo.upsertSku(sku);

  const demoEnabled = (process.env.SEED_DEMO_USER ?? "1") !== "0";
  let demo: {
    agentCreated: boolean;
    cardCreated: boolean;
    apiKey: string | null;
  } | null = null;

  if (demoEnabled) {
    const existingUser = repo.getUserByPollarId(DEMO_POLLAR_ID);
    repo.upsertUser({
      id: DEMO_USER_ID,
      pollarUserId: DEMO_POLLAR_ID,
      email: "demo@tab.local",
      name: "Demo Human",
      stellarAddress: null,
      createdAt: NOW,
    });
    if (!existingUser) {
      event(repo, DEMO_USER_ID, null, "USER_CREATED", "human", "Demo human created");
    }

    let agentCreated = false;
    let apiKey: string | null = null;
    if (!repo.getAgent(DEMO_AGENT_ID)) {
      apiKey = `${KEY_PREFIX.agent}${randomBytes(20).toString("hex")}`;
      repo.createAgent({
        id: DEMO_AGENT_ID,
        ownerId: DEMO_USER_ID,
        name: "Scout",
        description: "buys research data",
        emoji: "🔭",
        keyHash: createHash("sha256").update(apiKey).digest("hex"),
        keyPrefix: apiKey.slice(0, KEY_PREFIX.agent.length + 6),
        createdAt: NOW,
      });
      event(repo, DEMO_USER_ID, null, "AGENT_CREATED", "human", "Scout agent created");
      agentCreated = true;
    }

    let cardCreated = false;
    const existingCard = repo.getCard(DEMO_CARD_ID);
    if (!existingCard) {
      repo.createCard({
        id: DEMO_CARD_ID,
        ownerId: DEMO_USER_ID,
        agentId: DEMO_AGENT_ID,
        label: "Research Scout",
        maskedNumber: "",
        chain: "STELLAR",
        asset: "USDC",
        budgetTotal: "25",
        perCharge: "5",
        daily: "10",
        autoApproveUnder: "3",
        merchants: ["mch_exa", "mch_firecrawl"],
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        createdAt: NOW,
      });
      event(repo, DEMO_USER_ID, DEMO_CARD_ID, "CARD_CREATED", "human", "Research Scout card opened", {
        budget: "25",
        perCharge: "5",
        daily: "10",
        autoApproveUnder: "3",
        asset: "USDC",
      });
      cardCreated = true;
    } else {
      const patch: { expiresAt?: string; asset?: string; chain?: "STELLAR" } = {};
      if (new Date(existingCard.expiresAt).getTime() <= Date.now()) {
        patch.expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      }
      if (existingCard.asset !== "USDC") patch.asset = "USDC";
      if (existingCard.chain !== "STELLAR") patch.chain = "STELLAR";
      if (Object.keys(patch).length > 0) repo.updateCard(DEMO_CARD_ID, patch);
    }

    if (apiKey) {
      writeDemoFile({
        userId: DEMO_USER_ID,
        agentId: DEMO_AGENT_ID,
        cardId: DEMO_CARD_ID,
        apiKey,
      });
    }

    demo = { agentCreated, cardCreated, apiKey };
  }

  const merchantCount = repo.listMerchants().length;
  const skuCount = repo.listSkus().length;
  const card = repo.getCard(DEMO_CARD_ID);

  for (const warning of settlement.warnings) console.log(`\n  ! WARNING  ${warning}`);
  console.log("");
  console.log("  Tally seed");
  console.log(`  database        ${DB_PATH}`);
  console.log(`  settlement      STELLAR · ${settlement.address}  (${settlement.source})`);
  console.log("  settlement asset USDC  (Stellar testnet)");
  console.log(`  merchants       ${merchantCount}  (mch_exa, mch_firecrawl, mch_openai)`);
  console.log(`  skus            ${skuCount}  (${SKUS.map((s) => s.id).join(", ")})`);

  if (!demo) {
    console.log("  demo user       skipped (SEED_DEMO_USER=0)");
  } else {
    console.log(`  demo user       ${DEMO_USER_ID}  demo@tab.local`);
    console.log(`  demo agent      ${DEMO_AGENT_ID}  Scout${demo.agentCreated ? "  (created)" : ""}`);
    if (card) {
      console.log(
        `  demo card       ${DEMO_CARD_ID}  ${card.label}  $${card.budget.total} / $${card.limits.perCharge} per charge / $${card.limits.daily} daily / $${card.limits.autoApproveUnder} auto-approve  [${card.status}] ${card.chain} · ${card.asset}`,
      );
    }
    if (demo.apiKey) {
      console.log(`  agent api key   ${demo.apiKey}   (shown once; saved to ${DEMO_FILE})`);
    } else if (demo.agentCreated) {
      console.log("  agent api key   not shown");
    } else {
      const saved = readDemoFile();
      console.log(
        saved?.apiKey
          ? "  agent api key   already created — see data/demo.json (not printed again)"
          : "  agent api key   already created — key not recoverable; rotate it or run POST /demo/reset",
      );
    }
  }

  console.log(`  ready           ${new Date().toISOString()}`);
  console.log("");

  db.close();
}

main().catch((error) => {
  console.error(`\n  seed failed: ${(error as Error).message}\n`);
  process.exitCode = 1;
});
