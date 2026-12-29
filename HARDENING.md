# Hardening and frontend refresh

Economic constants in src/InkGridConfig.sol are unchanged from ea705a4. The USDC refund waterfall, 24-hour staking duration, emission tranches, Motherlode probabilities/payouts, ticket formula and 10% refining policy remain in place.

## Contract changes

- Per-swap allowance, positive expiring net-output bounds, recipient/input balance checks and atomic failure isolation. No standing USDC allowance.
- Two-day adapter proposal/activation; old allowance revoked, old quotes invalidated.
- Permissionless, resumable 24-miner settlement and refund batches. HKT allocation uses a snapshot and cursor instead of replaying every historical round.
- Pending winner GEM is included in reserve reconciliation; refining waits for a settlement to finish.
- High-precision refining shares and final-holder dust cleanup. Voided rounds are excluded from streak gaps.
- Staking prefix sums / binary search replace linear scans. Empty pools reset a generation in constant time. Aggregate rounding changes only sub-USDC-unit vesting dust; durations and shares do not change.
- Local deployment refuses non-31337 networks.

## Operator integration

After deploying these contracts, regenerate the ABI and redeploy the local/test stack. These changes are not an upgrade of existing deployed contracts. The repository has no mainnet adapter or mainnet token wiring.

The relay reads pinned Quicknet rounds from the contract on restart. No per-round secret is required. Keep the signing key private. Swaps are fail-closed without fresh positive output floors. Mock rates must never be used as mainnet price protection. Owner and keeper permissions still require trusted operation.

## Validation commands

- forge test -vv
- forge build --sizes
- npm run build:static
- INKMINE_ENV=ink-sepolia npm run build:static
- node --test test/runtime.test.mjs

The Solidity suite includes multi-batch refunds/settlement, HKT backlog, invalid swap outputs, allowance isolation, quote expiry, adapter delay, refining fuzz conservation, voided-round streaks, 1,440 / 10,000 stream exit costs and prefix-sum vesting boundaries.

The browser preview check covers 1440, 820, 375 and 320 px widths, tile interactions, amount totals, navigation, overflow and uncaught browser errors. The local-chain smoke test passed wallet approvals, deploy, exact refunds, claims, stake/unstake, invalid inputs, reconnect behavior, read-only refreshes and keeper restart during an active round.

## Remaining launch work

Choose and verify the actual Ink USDC address, implement the reviewed live adapter and independent quote source, reconcile the final Hookit launch allocation, and obtain an independent contract audit before accepting live funds. No token launch, public deployment or publication is performed by this change.

## Quicknet and manual Power (2026-12-30)

The updated mine uses a fixed external Quicknet verifier and domain-separated public draws. The test stack verifies Quicknet rounds 20791007 and 20905307 with archived signatures. Power is accrued before players elect to spend it. A 60-second final entry window precedes the prize beacon. The test USDC faucet dispenses 100 per address. 51 Foundry tests passed with 2,048 fuzz runs. Runtime is 24,109 bytes, 467 below EIP-170. The Sepolia script was rehearsed on local Anvil. Public network deployment needs the funded local test signer and RPC checks in TEST-LAUNCH.md.

## Earlier results (2026-12-29)

49 Solidity tests passed, including 256 refining fuzz cases. Four Node runtime checks passed. Four browser widths passed without horizontal overflow or uncaught errors. The Anvil wallet smoke test completed nine explicit wallet transactions and no refresh-triggered transactions. Cold-storage unstake costs: 220,936 gas for 1,440 streams and 228,556 gas for 10,000 streams. InkGridMine runtime is 22,551 bytes (2,025 bytes below EIP-170). Solidity 0.8.28, optimizer 200, via IR. Builds include lint warnings in mocks/scripts and timestamp/cast checks; these results are not an independent audit.
