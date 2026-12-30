# Hardening and frontend refresh

The current contracts split the former 8% losing-tile buyback allocation between a 4% GEM buyback and a separate 4% USDC BurnPool. Stake keeps its 0.5% USDC allocation and existing rounding dust. The 99% and 88% refund floors, 24-hour streams, emission tranches, Motherlode probabilities and payouts, Power formula and 10% refining policy remain in place. See [Stake and Burn](README.md#stake-and-burn) for the player-facing rules.

## Stake and Burn accounting

- The mine computes each player's combined 8% allocation per losing tile before splitting it. Burn receives the floor of half and buyback gets the remainder. The split cannot increase the total charge or shift residual dust away from Stake.
- When the fee batch finishes, the mine deducts the Burn amount from its USDC liabilities, approves that exact amount to its immutable BurnPool and calls `fund(roundId, amount)`. The pool accepts only the mine and checks the exact balance increase. A failed transfer reverts the batch. Direct donations never enter reward counters. Voided rounds fund neither pool.
- The mine records `StakingFunded` and BurnPool records `Funded` once per positive allocation. A new stream from an empty pool's held balance never counts as new funding. Check the pool's USDC balance against `totalFundedUsdc() - totalClaimedUsdc()`. The mine's GEM reserve includes only withdrawable Stake principal alongside its mining liabilities.
- Each pool keeps an independent [RewardStreams](src/RewardStreams.sol) ledger. It uses cumulative sums and binary search to preserve each stream's 24-hour end without scanning its history. Positions settle accrued rewards before each balance change. Emptying Stake parks its unvested USDC in constant time. Burn positions are permanent and nontransferable.
- Burn requires an exact GEM receipt and a corresponding supply reduction. On local Anvil and Ink Sepolia a failed zero-amount burn probe selects the fixed sink at construction for legacy GEM. There is no runtime switch or mainnet fallback. An old season retains its own claims after retirement.
- The mine records only fees actually redistributed to other GEM holders in `totalRefineFeesGem()`. The final holder's fee is zero.

## Contract changes

- Per-swap allowance, positive expiring net-output bounds, recipient/input balance checks and atomic failure isolation. No standing USDC allowance.
- Two-day adapter proposal/activation; old allowance revoked, old quotes invalidated.
- Permissionless, resumable 24-miner settlement and refund batches. HKT allocation uses a snapshot and cursor instead of replaying every historical round.
- Pending winner GEM is included in reserve reconciliation; refining waits for a settlement to finish.
- High-precision refining shares and final-holder dust cleanup. Voided rounds are excluded from streak gaps.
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

The Solidity suite covers independent Stake and Burn claims, overlapping releases, empty pools, failed funding rollback, per-tile rounding, sink compatibility and claims across season resets. It also checks multi-batch refunds and settlement, HKT backlog, invalid swap outputs, allowance isolation, quote expiry, adapter delay, refining conservation, voided-round streaks and exit costs at 1,440 and 10,000 streams.

For the split-pool build, the offline suite passed 75 tests and skipped three fork-only cases. An additional 2,048 per-tile rounding fuzz cases passed. Under Solidity 0.8.28 with via IR and one optimizer run, the mine runtime measured 24,047 bytes and its initcode including arguments measured 39,993 bytes. BurnPool measured 4,400 and 4,899 bytes respectively. The two cold-storage unstake checks used 221,279 and 228,917 gas. The dated results below refer to earlier builds.

The browser preview check covers 1440, 820, 375 and 320 px widths, tile interactions, amount totals, navigation, overflow and uncaught browser errors. The local-chain smoke test passed wallet approvals, deploy, exact refunds, claims, stake/unstake, invalid inputs, reconnect behavior, read-only refreshes and keeper restart during an active round.

## Remaining launch work

Choose and verify the actual Ink USDC address, implement the reviewed live adapter and independent quote source, reconcile the final Hookit launch allocation, and obtain an independent contract audit before accepting live funds. No token launch, public deployment or publication is performed by this change.

## Quicknet and manual Power (2026-12-30)

The updated mine uses a fixed external Quicknet verifier and domain-separated public draws. The test stack verifies Quicknet rounds 20791007 and 20905307 with archived signatures. Power is accrued before players elect to spend it. A 60-second final entry window precedes the prize beacon. The test USDC faucet dispenses 100 per address. 51 Foundry tests passed with 2,048 fuzz runs. Runtime is 24,109 bytes, 467 below EIP-170. The Sepolia script was rehearsed on local Anvil. Public network deployment needs the funded local test signer and RPC checks in TEST-LAUNCH.md.

## Earlier results (2026-12-29)

49 Solidity tests passed, including 256 refining fuzz cases. Four Node runtime checks passed. Four browser widths passed without horizontal overflow or uncaught errors. The Anvil wallet smoke test completed nine explicit wallet transactions and no refresh-triggered transactions. Cold-storage unstake costs: 220,936 gas for 1,440 streams and 228,556 gas for 10,000 streams. InkGridMine runtime is 22,551 bytes (2,025 bytes below EIP-170). Solidity 0.8.28, optimizer 200, via IR. Builds include lint warnings in mocks/scripts and timestamp/cast checks; these results are not an independent audit.

## V5 testnet checks

The mine runtime is 24,526 bytes with the repository compiler settings, leaving 50 bytes of EIP-170 headroom. Recheck sizes after any change. The registry and AutoMiner tests cover paused entry, live settlement, refunds, the full 240-game Power boost, top-ups, outstanding budget, and ten funded 125 USDC rounds. V5 settles the final 10% GEM fee to the protocol recipient when no other unrefined shares remain. Only amounts actually redistributed to other holders are included in Refine APR.

The test relayer checks fixed-rate inventory and chain identity, accounts for uncertain transaction confirmation, and avoids resending orders that cannot be fulfilled. This is test-only infrastructure. Production needs independent review, reliable relaying, an external source of quotes and a fresh operator wallet.
