# Security Policy

## Architecture Guarantees

Tally is built around strict separation of custody and spend policy:

- **Agents never hold private keys or card numbers** — they only hold scoped, revocable `tally_agent_…` bearer keys.
- **Charge tokens are single-use**, merchant-bound, amount-capped, and expire in 5 minutes.
- **The API never signs transactions** and holds no wallet private keys.
- **The human's browser session is the only signer** via Pollar's DPoP-bound embedded Stellar wallet.
- **Settlement is verified on-chain** via Stellar Horizon before a charge is marked `SETTLED`.
- **On-chain spend policies** in `stellar/contracts/spend-policy` enforce budget, per-tx cap, rolling 24h daily cap, approval threshold, merchant allowlist, expiry, and kill-switch invariants in Soroban.

## Reporting a Vulnerability

If you discover a security vulnerability in Tally or its Soroban smart contract:

1. **Do not** open a public GitHub issue.
2. Use GitHub's **Private Vulnerability Reporting** ("Report a vulnerability" under the repository's **Security** tab).
3. Include steps to reproduce, affected files/versions, and potential impact.

We aim to acknowledge reports within 48 hours and provide a fix timeline promptly.
