# Tally (Pollar)

**Programmable virtual spend cards and on-chain guardrails for AI agents on Stellar — give your agent a budget, never your card or private key.**

Tally lets humans issue scoped virtual spend cards to autonomous AI agents (via CLI, TypeScript SDK, or MCP) with strict total budgets, per-purchase caps, rolling 24-hour limits, merchant allowlists, approval thresholds, and instant kill switches. Charges settle in 7-decimal USDC or XLM on Stellar in ~5 seconds through a human-owned embedded Pollar wallet, verified via Horizon and audited by the Soroban `SpendPolicyContract`.

---

## What It Does / Key Features

- **Zero Key Exposure for Agents:** Agents never hold Stellar secret keys or credit cards. They request single-use charge tokens from the Tally Control Plane (`apps/api`) and spend only within policy.
- **Deterministic Multi-Dimensional Guardrails (`@tally/policy` + Soroban):**
  - Total budget cap (e.g., `$25`)
  - Per-transaction cap (e.g., `$5`)
  - Rolling 24-hour daily cap (`17,280` Stellar ledgers)
  - Merchant allowlist (empty = unrestricted, or explicit allowlist)
  - Human approval threshold (charges above threshold pause for owner approval)
  - Expiry ledger + instant `freeze_card` / `unfreeze_card` / irreversible `revoke_card` kill switch
- **Human Signer Console & Embedded Stellar Wallet (`apps/web` + `@tally/pollar`):** Real-time Server-Sent Events (SSE) signer jobs notify the human console to sign and submit real USDC/XLM Stellar transactions via Pollar.
- **On-Chain Horizon Verification & Gapless Receipts:** `apps/api/src/verify.ts` verifies transaction settlement on Horizon, while `SpendPolicyContract` records gapless monotonic `SpendReceipt` entries (`1, 2, 3…`) with `ChargeAuthorized` events.
- **Agent CLI (`@tally/agent-kit`), MCP Server (`@tally/mcp`), and x402 Rails:** Ready for Claude Desktop, Cursor, and autonomous agents with 8 MCP tools (`list_cards`, `get_budget`, `buy`, `list_charges`, `request_token`, `pay_token`, `x402_fetch`, `health`).
- **Demo Merchant Storefront (`apps/depot`):** Live `/depot` storefront demonstrating token redemption and Stellar Horizon settlement end-to-end.

---

## Why Stellar & Soroban

1. **~5-Second Deterministic Finality:** Agents receive verified payment confirmation and license keys within one ledger close.
2. **Sub-Cent Fees (~$0.00001):** Enables autonomous $0.05–$5.00 API, compute, and data purchases without fee distortion.
3. **Exact 7-Decimal Stroop Arithmetic:** Native XLM and Circle USDC on Stellar both use 7 decimal places (`10_000_000` stroops = `1.0000000`), enforced strictly as `bigint` in `@tally/shared` and `i128` in Rust — zero floating-point drift.
4. **Programmable On-Chain Policies on Soroban:** Rolling 24-hour windows measured in ledger sequence numbers (`LEDGERS_PER_DAY = 17_280`), explicit `owner.require_auth()` kill switches, and tamper-evident receipt sequences run deterministically in WASM.

---

## Architecture

```mermaid
flowchart LR
    Agent["AI Agent\n(CLI / MCP / SDK)"]
    API["Tally Control Plane\n(apps/api — Hono + SQLite)"]
    Policy["Policy Engine\n(@tally/policy + SpendPolicyContract)"]
    Console["Human Signer Console\n(apps/web + @tally/pollar)"]
    Stellar["Stellar Network\n(Horizon + Soroban RPC)"]
    Depot["Demo Merchant\n(apps/depot)"]

    Agent -- "1. Request single-use token / x402" --> API
    API -- "2. Evaluate guardrails & reserve" --> Policy
    API -- "3. SSE Signer Job" --> Console
    Console -- "4. Sign & submit USDC / XLM" --> Stellar
    Stellar -- "5. Verify tx & operations" --> API
    API -- "6. Verified receipt + fulfillment" --> Agent
    Depot -. "Redeem charge token" .-> API
```

### Workspace Module Reference

| Path | Role |
| --- | --- |
| `stellar/contracts/spend-policy/` | Soroban `SpendPolicyContract` (Rust, `soroban-sdk` 23) for on-chain cards, limits, kill switches, and gapless receipts |
| `apps/api/` | Hono control plane: policy checks, single-use charge tokens, Horizon settlement verification (`verify.ts`), x402 rails, SSE signer bus, rate limiting & SSRF guard |
| `apps/web/` | Next.js dashboard: Card Studio, approvals queue, ledger audit trail, **Signer Console**, Stellar wallet history |
| `apps/depot/` | Demo merchant storefront (`/depot`) with live Stellar Horizon settlement panel |
| `packages/shared/` | Zod wire schemas, domain types, 7-decimal `bigint` stroop math, Stellar Expert link builders |
| `packages/policy/` | Pure deterministic spend-policy evaluation engine |
| `packages/db/` | SQLite schema + transactional WAL repository |
| `packages/pollar/` | Stellar USDC/XLM payment adapter for Pollar embedded wallets |
| `packages/agent-kit/` | Typed TypeScript client + `tab` CLI (`cards`, `buy`, `x402`) |
| `packages/mcp/` | Model Context Protocol (MCP) server for Claude Code / Desktop / Cursor |

---

## Soroban Smart Contract Reference

Workspace: [`stellar/Cargo.toml`](stellar/Cargo.toml) · Contract: [`SpendPolicyContract`](stellar/contracts/spend-policy/src/lib.rs) (`soroban-sdk` 23, `wasm32v1-none`).

| Function | Auth | Description |
| --- | --- | --- |
| `register_card(env, card_id, owner, agent_id, budget_stroops, per_tx_cap, daily_cap, approval_threshold, expiry_ledger, merchant_allowlist)` | `owner` | Registers a new `CardPolicy`. Enforces `0 <= approval_threshold <= per_tx_cap <= daily_cap <= budget_stroops` and `expiry_ledger > current_ledger`. Emits `CardRegistered`. |
| `authorize_charge(env, card_id, merchant_id, amount_stroops, payment_tx_hash, memo, owner_approved)` | `owner` (if `amount > approval_threshold`) | Enforces active state, expiry, merchant allowlist, per-tx cap, rolling 24h (`17,280` ledgers) daily cap, and total budget. Appends gapless `SpendReceipt` (`seq = 1, 2, …`) and emits `ChargeAuthorized`. |
| `freeze_card(env, card_id)` | `owner` | Temporarily pauses an active card (fails if already `Revoked`). Emits `CardStateChanged`. |
| `unfreeze_card(env, card_id)` | `owner` | Resumes a frozen card (irreversible `Revoked` cards cannot be unfrozen). Emits `CardStateChanged`. |
| `revoke_card(env, card_id)` | `owner` | Permanent kill switch — irreversibly blocks all future charges. Emits `CardStateChanged`. |
| `get_card(env, card_id)` | Public | Returns the stored `CardPolicy` or `PolicyError::CardNotFound`. |
| `get_receipt(env, seq)` | Public | Returns the `SpendReceipt` for a 1-based sequence number. |
| `receipt_count(env)` | Public | Returns total number of receipts recorded across the contract. |
| `remaining_budget(env, card_id)` | Public | Returns `budget_stroops - spent_stroops` for the given card. |

### Contract Build & Test Commands

```bash
pnpm contract:test      # cargo test --manifest-path stellar/Cargo.toml
pnpm contract:build     # cd stellar && stellar contract build
```

---

## Quickstart & Verification

### Prerequisites

- **Node.js** `>= 22` and **pnpm** `11.x`
- **Rust** toolchain with `wasm32v1-none` target (`rustup target add wasm32v1-none`)
- **Stellar CLI** (`stellar`) for Soroban WASM builds

### Local Setup

```bash
cp .env.example .env       # Configure Pollar testnet keys + STELLAR_MERCHANT_ADDRESS
pnpm install
pnpm stellar:check         # Verify Pollar Stellar chain, Horizon, Soroban RPC & merchant balances
pnpm seed                  # Seed merchants, SKUs, and demo agent/card
pnpm dev                   # Starts api (:4000), web (:3000), depot (:3001)
```

Open [http://localhost:3000](http://localhost:3000).

#### Stellar Testnet Wallet Setup
1. **Enable Stellar in Pollar:** Dashboard → Wallets → Settings → Enabled chains (`STELLAR`).
2. **Configure merchant address:** Set `STELLAR_MERCHANT_ADDRESS` in `.env`, fund on testnet via [Friendbot](https://friendbot.stellar.org), and establish a testnet USDC trustline (`GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`).
3. **Fund human wallet:** Claim testnet USDC from the [Circle Faucet](https://faucet.circle.com) (Stellar Testnet).

### Agent CLI & MCP Server

```bash
pnpm --filter @tally/agent-kit tab cards
pnpm --filter @tally/agent-kit tab buy --card crd_… --merchant mch_exa --sku exa-starter --amount 2.50
pnpm --filter @tally/agent-kit tab x402 --card crd_… --url <stellar-x402-resource>
```

MCP configuration (Claude Desktop / Cursor):

```json
{
  "mcpServers": {
    "tab": {
      "command": "pnpm",
      "args": ["--dir", "/absolute/path/to/pollar", "--filter", "@tally/mcp", "start"],
      "env": {
        "TALLY_API_URL": "http://localhost:4000",
        "TALLY_API_KEY": "tally_agent_…"
      }
    }
  }
}
```

### Full Verification Suite (Before Opening a PR)

```bash
# Soroban smart contract
pnpm contract:test                 # cargo test --manifest-path stellar/Cargo.toml
pnpm contract:build                # cd stellar && stellar contract build

# TypeScript monorepo
pnpm -r typecheck                  # Typecheck all apps & packages
pnpm -r test                       # Vitest suites across packages & api
pnpm --filter @tally/web build     # Next.js web production build
pnpm --filter @tally/depot build   # Next.js depot production build
```

### Single-Container Deployment

`Dockerfile`, `docker-compose.yml`, and `render.yaml` serve all three apps behind a single origin:

```text
/          → web :3000
/api/*     → api :4000
/depot*    → depot :3001
/health    → api :4000
```

---

## Drips Stellar Wave Roadmap

This repository participates in **Drips Stellar Wave**. Contributors can claim scoped issues across the Soroban `SpendPolicyContract`, the `@tally/policy` engine, Horizon/x402 verification, the `@tally/mcp` & `tab` CLI, and the Next.js Signer Console.


| Complexity Tier | Points | Open Focus Areas |
| --- | --- | --- |
| **Trivial** (`good first issue`) | **100 pts** | `tab` CLI `--json` output flag, `SpendPolicyContract` `is_card_active` helper, `@tally/shared` stroop formatting edge-case tests |
| **Medium** | **150 pts** | Soroban storage TTL extensions in `SpendPolicyContract`, duplicate `payment_tx_hash` replay protection, `update_limits` & `update_allowlist` entrypoints, MCP server unit tests |
| **High** | **200 pts** | On-chain Soroban `SpendPolicyContract` sync adapter in `apps/api`, paginated `page_receipts` + per-card receipt index in Soroban, multi-currency (USDC + XLM) per-card budget tracking |

---

## Contributing & License

- Read [CONTRIBUTING.md](CONTRIBUTING.md) for Drips Stellar Wave issue workflow, strict `bigint` currency rules, and local validation commands.
- Review [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) and [SECURITY.md](SECURITY.md).
- Licensed under the [MIT License](LICENSE).
