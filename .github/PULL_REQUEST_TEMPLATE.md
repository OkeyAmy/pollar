## Summary
Briefly describe the changes in this pull request.

## Related Issues
Closes #

## Verification Checklist
- [ ] `pnpm -r typecheck` passes
- [ ] `pnpm -r test` passes
- [ ] `pnpm --filter @tally/web build` and `pnpm --filter @tally/depot build` succeed
- [ ] `cargo test --manifest-path stellar/Cargo.toml` passes
- [ ] `cd stellar && stellar contract build` succeeds
- [ ] No secrets or `.env` files committed
