# Contributing to Tally (Pollar)

Thank you for your interest in contributing to **Tally** — programmable virtual spend cards and on-chain guardrails for AI agents on **Stellar & Soroban**.

---

## Drips Stellar Wave Workflow

This repository participates in **Drips Stellar Wave**:

1. **Browse open issues** labeled `stellar-wave` (or review the curated backlog in [docs/WAVE_ISSUES.md](docs/WAVE_ISSUES.md)). Issues are categorized by complexity tier:
   - `trivial` (**100 pts**, also labeled `good first issue`)
   - `medium` (**150 pts**)
   - `high` (**200 pts**)
2. **Apply to an issue** through the Drips Wave portal or by commenting on the GitHub issue with a brief implementation plan and estimated timeline.
3. **Wait for assignment** before opening a PR so contributors do not duplicate work.
4. **Submit one focused PR per issue** referencing the issue in your PR description using `Closes #<issue-number>`.
5. **Respond promptly to review feedback** — once CI and maintainer checks pass, the PR is merged and points are awarded automatically.

---

## Prerequisites & Local Setup

- **Node.js** `>= 22` and **pnpm** `11.x`
- **Rust** (stable) + `wasm32v1-none` target (`rustup target add wasm32v1-none`)
- **Stellar CLI** (`stellar`) for building and testing Soroban contracts

```bash
cp .env.example .env
pnpm install
```

---

## Branch & PR Conventions

1. Create a descriptive branch from `main`:
   - `feat/short-description`
   - `fix/short-description`
   - `contracts/short-description`
   - `docs/short-description`
2. Keep each PR focused on a single issue.
3. Use clear commit messages (Conventional Commits such as `feat:`, `fix:`, `test:`, `docs:` are recommended).
4. Include `Closes #<issue-number>` in your PR body along with a summary of changes and local verification output.

---

## Required Local Validation

Run all relevant checks locally before opening or updating a pull request:

```bash
# 1. Soroban smart contract unit tests & WASM build
pnpm contract:test                 # cargo test --manifest-path stellar/Cargo.toml
pnpm contract:build                # cd stellar && stellar contract build

# 2. TypeScript typecheck, Vitest suites, and Next.js builds
pnpm -r typecheck
pnpm -r test
pnpm --filter @tally/web build
pnpm --filter @tally/depot build
```

---

## Coding Standards

- Keep all money arithmetic strictly in `bigint` / 7-decimal stroops (`packages/shared`) and `i128` in Rust (`stellar/contracts/spend-policy`). Never use IEEE-754 floating-point numbers for currency amounts.
- Keep Soroban contract code `no_std`, deterministic, and covered by unit tests in `stellar/contracts/spend-policy/src/lib.rs`.
- Never commit secrets, `.env` files, or SQLite database files.

---

## Pull Request Checklist

- [ ] Linked to an assigned issue with `Closes #<issue-number>`
- [ ] `pnpm contract:test` and `pnpm contract:build` pass (when touching `stellar/`)
- [ ] `pnpm -r typecheck`, `pnpm -r test`, `pnpm --filter @tally/web build`, and `pnpm --filter @tally/depot build` pass
- [ ] Unit tests added or updated for new policy rules, API routes, or contract methods
- [ ] No secrets, `.env` files, or SQLite `.db` files committed

---

## Security & Community

- **Security:** Please report vulnerabilities privately — see [SECURITY.md](SECURITY.md).
- **Code of Conduct:** Participation is governed by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- **License:** Contributions are licensed under the [MIT License](LICENSE).
