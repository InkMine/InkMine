# InkMine release rehearsal

**Mainnet status is `BLOCKED`.** The public app is on [Ink Sepolia V5](https://inkmine.ink/). No production GEM address, signing service or live swap integration is configured. The fork simulates issuance with a placeholder metadata URI and fresh test identities. Never publish the fork's token, pool or mine addresses.

## Selected rehearsal

The [selected plan](config/gem-rehearsal.json) models zero HKT seed, no creator buy and a combined 5% fee. Start with `npm run prepare:gem`. [Review the issuance and metadata checklist](PREPARE-HKT.md) before making a separate launch decision. All positive seed amounts below are historical comparisons. Keep the mine paused after issuance until actual sell depth and the remaining operational checks have been reviewed.

## Proposed Hookit launch

The [GEM draft](config/gem-draft.json) describes a possible production launch. The existing Sepolia V5 deployment and original ETH/HKT tests retain their original parameters.

| Item | Proposed amount | Interpretation |
|---|---:|---|
| Total supply | 100,000 GEM | 100% of issuance |
| Initial liquidity allocation | 10,000 GEM | 10% of issuance |
| Mining reserve | 90,000 GEM | 90% of issuance |
| Opening target | 4 USDC per GEM | Target converted to HKT immediately before launch |
| Implied fully diluted valuation | 400,000 USDC | 100,000 GEM × 4 USDC |
| GEM side of the initial pool at target | 40,000 USDC | 10,000 GEM × 4 USDC |

The 40,000 USDC figure values only the proposed GEM allocation. The selected quote asset is HKT. Confirm the seed, position range and lock conditions before signing. The target does not guarantee a trade price. At Ink block 65,162,285 the read-only check allowed ETH, HKT and USDT0 and rejected direct USDC quotes. The launch fee was 0.0005 ETH before gas. Confirm the permitted pair, conversion rate and opening valuation controls before attempting to reproduce the target.

The proposed **4% hook tax** is split as follows. Hookit encodes the shares in basis points of the hook tax, while the last column refers to the whole trade.

| Destination | Share of hook tax | Share of trade value |
|---|---:|---:|
| Auto-burn | 2,500 bps | 1% |
| Deepen liquidity | 2,500 bps | 1% |
| Dev via the hook creator payout | 5,000 bps | 2% |

At Ink block 65,154,885 the read-only preview returned 500 bps. The [platform base fee](https://www.hookit.fun/docs) adds 1% to the hook, for a **5% combined rate**. Its 60% creator allocation adds 0.6% of turnover. Under the simulated configuration the creator was credited 7.8 on a 300 USDT0 buy, including 6 from the hook. Confirm the recipient and how fees are claimed before launch. The game protocol fee is independent.

### GEM/HKT launch rehearsal

Use the [GEM/HKT test](test/HktRoute.t.sol) for this release. A single market takes the full LP allocation. Read `npm run check:ink` for the HKT spot reference and indicative FDV. For an HKT price of P USDC, the 4 USDC opening target uses 4 / P HKT per GEM and a total starting FDV of 400,000 / P HKT. Tick alignment moves the opening quote. HKT is volatile. The 150 USDC equivalent seed is an example, subject to approval, plus launch fee and gas. Never reuse historical amounts or rely on the spot reference alone when signing.

| Fork block | HKT deposited | Initial USDC equivalent per GEM | QUOTRON to PrizeVault | GEM to sink |
|---:|---:|---:|---:|---:|
| 65,079,056 | 14,204.864484 | 4.015052 | 0.000068074333180140 | 0.222367913889045889 |
| 65,129,447 | 15,265.278578 | 4.000192 | 0.000059465810381072 | 0.223194619520584226 |

Each row models an independent local issuance, a dedicated owner EOA, a paused mine with 90,000 GEM funded, a 25 USDC round across all tiles, and settlement. The 24 USDC on losing tiles generates four swap budgets. The miner and Motherlode HKT routes use 0.24 and 0.12 USDC respectively. Buyback uses 0.96 USDC via HKT into GEM for the sink. Prize funding uses 0.24 USDC via the USDC/native ETH pool into QUOTRON on Calamari for PrizeVault. This last step needs no ETH deposit from the player. Network transactions still require gas. Either the GEM or QUOTRON leg can defer while the other succeeds. The tests check exact receipts, remaining liabilities, independent retry and zero repeat spending.

For small single-round swap tests on the HKT and USDT0 forks, the test owner explicitly lowers both round limits to one. With production defaults, the first 0.96 USDC GEM and 0.24 USDC QUOTRON budgets remain pending even with valid quotes. The separate zero-seed fixture lowers the GEM threshold to 5 USDC, then changes QUOTRON to one round only after checking that 30 minutes of waiting did not advance its count.

A separate test spends only the prize budget and checks that the USDC/native ETH pool moves while USDC/HKT and native ETH/HKT stay unchanged. An earlier three-hop path bought 0.000066557648150870 and 0.000057666745267264 QUOTRON respectively at these blocks. These two observations cannot predict later execution.

### No initial HKT contribution

The proposed zero-seed comparison uses the same supply, allocation, HKT quote, 4 USDC equivalent target and fees. Set both `quoteSeed` and `devBuyQuoteIn` to zero. The simulated issuer pays the factory fee in ETH and supplies no HKT or HKT allowance. There is no decision to use this setting yet. This is evidence for the deployed Open V3 contract, not every Workshop user interface.

| Local fork | Opening USDC equivalent | External simulated purchase in HKT | GEM received | HKT received on a later 0.9 GEM sale |
|---:|---:|---:|---:|---:|
| 65,129,447 | 4.000192 | 3,185.045398 | 5.933692 | 436.219385 |
| 65,196,156 | 4.019580 | 3,595.291517 | 5.905088 | 494.789887 |

In one fresh deployment per block the attempt to sell 0.9 GEM before any buyer reverted in the hook. In a separate run, 90,000 GEM were delivered to the paused mine. After 30 simulated minutes the external user spent HKT worth approximately 25 USDC at the opening spot, then sold 0.9 GEM one minute later. The mine released zero GEM throughout. This duration is an example, not a contract timer. Run `npm run test:zero-hkt` for the newer block. Other tests exercise the full grid and independent buy windows at 65,079,056 and 65,129,447.

Confirm [the issuance receipt](CHECK-ISSUED.md) and [the waiting page](WAITING.md) separately. If the first buyer or seller cannot trade, keep new entry closed. Waiting alone cannot supply HKT. See [purchase timing and sell checks](BUY-POLICY.md) and [keeper recovery](KEEPER-JOURNAL.md).

### Who receives each fee

The [Factory V3 documentation](https://www.hookit.fun/docs) ties creator credit to the launch sender. The two issuer cases in [HktRoute](test/HktRoute.t.sol) verify the token creator and the HKT credit emitted by FeeEscrow. At 65,129,447 the example buyback credited 3.113156894832112673 HKT to the issuer in both cases. The mine's separate 0.25 USDC protocol fee was claimed by Dev in both cases.

To route both revenue streams to Dev, review [Dev as issuer](PREPARE-HKT.md) and allocate the 90,000 GEM reserve to Deployer. In that case Dev approves the limited HKT amount, launches and clears the allowance using its own wallet. Deployer funds deployment gas, verifies the reserve and follows the [offline plan](PLAN-INK.md). Confirm issuer choice, custody and backup before funding. A Deployer-issued token credits the creator share to Deployer even when the game points to Dev.

The pool is simulated. Recheck the factory configuration, real GEM/HKT pool key, HKT value, minimum net outputs, creator routing and launch funding before issuing. The tests do not approve a production deployment.

### Historical USDT0 pricing rehearsal

A local fork of Ink at block 65,129,447 accepted an earlier USDT0 variant via [LaunchFactoryOpenV3](https://explorer.inkonchain.com/address/0x30889B9CFd9AdCDd1aF95EBA34EFce855ED55A97). It used a single GEM/USDT0 pool, tick spacing 60, an initial FDV of 400,000 USDT0, a simulated reserve recipient, the default hook, and no launch surcharge or developer buy. The 150 USDT0 budget left 120.058733 in the position. The tick-rounded opening price was 4.00816379 USDT0. Each test started from the same opening state.

| Scenario | Observed result |
|---|---|
| Single 300 USDT0 buy | 70.602858 GEM received, pool price 4.06662944 |
| Reach 8 USDT0 | 17,078.543855 USDT0 gross input |
| Double the rounded price to 8.01632758 | 17,138.239875 USDT0 gross, 16,602.358017 through the curve including internal swaps |
| Sell 0.9 GEM per minute with no other trades | First sale 3.426671 USDT0, 34 full sales netted 116.169087, 35th rejected |
| No quote seed or buyers | Same initial quote, first 0.9 GEM sale failed |

The price is the marginal pool quote after hook processing. Internal module swaps move the price. Splitting orders, changing the seed or trading against other users changes the result. These scenarios exclude gas and routing costs. USDT0 is a separate asset from game USDC. Only this alternative uses Slipstream before buying GEM. These market results do not predict the HKT pair. The contracts and quotes still require independent review.

### Historical USDT0 rounds with active trading

The [active market tests](test/UsdtRoute.t.sol) start each scenario from the same pool and run 60 iterations. Each models a full grid of 25 tiles at 1 USDC per tile. The 24 losing tiles fund a 0.96 USDC buyback. The adapter swaps USDC for USDT0 and buys GEM for the burn address. An independent buyer spends the stated USDT0 amount, then the winner sells part or all of the ordinary 0.9 GEM after the claim fee. Trades use the deployed hook on a local Ink fork at block 65,129,447.

| External buy per round in USDT0 | GEM sold per round | GEM repurchased over 60 rounds | Seller receipts in USDT0 | Final pool price in USDT0 |
|---:|---:|---:|---:|---:|
| 1 | 0.225 | 13.6417 | 51.4856 | 4.020398 |
| 1 | 0.45 | 13.6594 | 102.8353 | 4.009802 |
| 1 | 0.90 | 13.6949 | 205.1290 | 3.988736 |
| 3 | 0.90 | 13.6559 | 205.7337 | 4.011881 |

These are illustrative trade sizes. Each iteration advances the clock by 69 seconds and uses inventory from the simulated reserve. The separate settlement test verifies the 0.96 USDC buyback and the 0.9 GEM receipt. The trading model excludes jackpots, additional fee distributions, treasury sales, gas, arbitrage, and changes in participation. All fills are checked for the full input. The final quote is marginal and cannot establish future demand, long-term returns or the size of a large exit. Run `npm run test:usdt-fork` to reproduce the four cases.

## Mainnet emissions

Each of the six budgets covers 15,000 GEM. [InkMainnetMine](src/candidate/InkMainnetMine.sol) starts at **1.2 GEM** and halves the rate whenever the released amount reaches a multiple of 15,000. The table assumes a miner on every winning tile. The miners column is shared by the entire winning tile before the fee.

| GEM released at start | Total per round | Miners | Motherlode | Full rounds |
|---:|---:|---:|---:|---:|
| 0 | 1.2 | 1 | 0.2 | 12,500 |
| 15,000 | 0.6 | 0.5 | 0.1 | 25,000 |
| 30,000 | 0.3 | 0.25 | 0.05 | 50,000 |
| 45,000 | 0.15 | 0.125 | 0.025 | 100,000 |
| 60,000 | 0.075 | 0.0625 | 0.0125 | 200,000 |
| 75,000 | 0.0375 | 0.03125 | 0.00625 | 400,000 |

The 787,500 full rounds require 546.875 days of 60-second entry windows alone. Proof latency, settlement, empty windows, pauses and missed winning tiles extend this. There is no guaranteed dollar value. At a 4 USDC equivalent per GEM a sole winner's ordinary third-stage 0.25 GEM becomes 0.225 GEM after the fee, worth 0.90 USDC before trading costs.

- Empty windows and refunded rounds release zero. A missed winning tile consumes only the Motherlode share. Existing pot payouts do not consume the budget again.
- A partial round is capped at the tranche remainder. Miners share five sixths rounded down. The rest enters Motherlode. A one-wei tail goes to the pot. A missed tile near a boundary can require several partial rounds. Sub-share dust stays in the reserve without rewinding the cumulative counter.
- At 90,000 GEM new emissions stop. Excess deposits cannot increase the cap or be withdrawn. Rounds and other rewards can continue. Publish the policy for the end of emissions before launch.
- [Boundary tests](test/MainnetEmission.t.sol) cover all six budgets, a missed winner, a paid hit, batching, refunds, suspension, donations and the cap. Run `npm run check:draft` to inspect the numbers.

### Refine accounting

New builds keep direct mining and Motherlode credits in `unrefinedPrincipal(account)`. For compatibility `unrefinedOf(account)` still returns the gross backed amount. The smaller of those values is the Unrefined portion. The rest is Refined. A single claim charges 10% of the Unrefined portion rounded down and pays all Refined GEM. Both balances clear together. Only fees paid to remaining holders count toward Refine APR. If nobody remains, the fee goes to the protocol treasury.

Live Sepolia V5 uses its original code and charges the full pending balance. Its wallet breakdown uses historical events when available. An incomplete history shows the combined amount. V1–V4 have separate last-holder rules. Changing the site or resetting the V5 test registry cannot install new bytecode.

## Candidate purchase controls

The mainnet candidate checks each funded route on chain, including public calls to `executeBuys()`. GEM becomes eligible at 50 USDC or 30 completed settlements. QUOTRON becomes eligible at 5 USDC or 10 completed settlements. The first funded settlement counts as one. Failed purchases preserve the budget and count. Each success resets only that asset. Empty windows, active rounds and refunds do not advance the counters. Both HKT budgets remain independent of these limits.

Only the mine owner may call `setPurchasePolicy(isGem, thresholdUsdc, maxRounds)` on the contract returned by `opening()`. Use true for GEM and false for QUOTRON. The amount must be 10,000–10,000,000,000 micro-USDC and the round limit 1–1,440. Adjustments preserve existing counts and take effect immediately. A lower threshold can make an old, still-valid floor executable. Check both RPCs, `parent()`, `purchaseStatus()` and the [local configuration](config/buy-policy.json) before resuming buy reviews. Live V5 has no such policy.

## Candidate donations

The [vault](src/PrizeVault.sol) enforces fixed limits in whole-token equivalents with 18 decimal places. Each asset has separate daily totals reset at midnight UTC. Use `donationRoom(kind, donor)` at the time of review.

| Kind and destination | Per donation | Per wallet per UTC day | Global per UTC day |
|---|---:|---:|---:|
| 0 · GEM to Motherlode | 0.01–10 | 20 | 100 |
| 1 · HKT to Motherlode | 1–10,000 | 20,000 | 100,000 |
| 2 · QUOTRON to PrizeVault | 0.0001–0.1 | 0.2 | 1 |

Approve only the intended amount to PrizeVault, then call `donate(kind, amount)` on the mine. The vault verifies exact receipt from the caller. Contributions grant no Power or extra tickets. Donations close during pauses, retirement, a closed active window, settlement or refunds. QUOTRON donations also close while a draw is open or when the vault already holds at least one QUOTRON. The [offline preview](DONATE-PREVIEW.md) has no signing entry point. This feature is absent from live Sepolia V5.

## Contracts and launch order

1. Finish the product, economic and operational review before issuance. Confirm the actual seed minimum, role addresses, custody, single owner control, offline recovery and route. Complete the testnet rehearsal with the new claim rule.
2. On explicit approval, issue the fixed supply and create the market. Trading may begin immediately. Announce its status separately from mining. Reconcile genesis issuance, rounding burn, the locked position and the 90,000 GEM allocation. Use controlled custody until the mine address is verified.
3. Deploy the [vault](src/PrizeVault.sol), [adapter](src/candidate/InkV4Adapter.sol) tied to the actual pool and paused candidate. It creates [AutoMiner](src/AutoMiner.sol), [BurnPool](src/BurnPool.sol), [QuicknetVerifier](src/drand/QuicknetVerifier.sol) and InkOpeningCheck for opening checks, succession and owner-adjustable purchase limits. Round settlement, Stake, Refine, Power and the draw remain in the mine. RewardStreams is an internal library. Optional [diagnostics](src/InkMineDiagnostics.sol) observe state. No test registry, reset or faucet belongs in production.
4. Verify the code and one-time bindings. Transfer the exact reserve and call `syncRewards()`. Every resume checks cumulative funding, both bindings, adapter GEM and separation of governance, keeper and fees. The checks cannot establish control of an address, token provenance, price protection or liquidity adequacy.
5. Verify source, actual quotes, expiry, takeover, frontend and incident procedures before governance calls `setPaused(false)`. Continue servicing pending work and claims during maintenance. See [operator procedures](OPERATIONS.md).

At blocks 65,079,056 and 65,129,447 the [USDT0 fork](test/UsdtRoute.t.sol) exercised simulated issuance, a governance stand-in, the full reserve, a 25 USDC play, Quicknet settlement, 0.9 GEM net to the sole miner, 0.1 GEM to the treasury and a 22.11 USDC refund. At the latter block 0.96 USDC bought about 0.2277 GEM for the sink after a failed minimum and successful retry. Tests also exercise the full HKT, QUOTRON and GEM batch, burning, staking and withdrawal. Never copy fixture bounds into a keeper.

The pinned compiler produces 24,336 runtime bytes for the candidate, leaving 240 under the 24,576-byte limit. Creation with seven static arguments uses 46,706 bytes, leaving 2,446 under the 49,152-byte limit. Recheck the exact release build. AutoMiner and the Quicknet verifier are constructor-only bindings stored in the mine with no setters. The opening controller remains immutable. Check all three child bindings against the creation receipts.

### Incident readiness

Review [the offline incident guide](ops/incident-guide/README.md) and [the four-role gas scenarios](INK-GAS.md). Rehearse both entry suspension and the separate purchase stop, owner acceptance and cancellation, keeper replacement, cancellation of pending adapter changes, draw expiry, public refunds and the first fresh bounds after recovery. The [purchase reviewer](INK-PURCHASE-REVIEW.md) only simulates calls. It does not set bounds or submit trades. A successful outer simulation can include a deferred swap. Reconcile each route on its own.

## Reproduce the checks

Run `node scripts/check-ink.mjs --draft` to validate the local proposal without RPC access or a Forge build. Its report stays `BLOCKED`. Add `--strict` to return exit code 2 for outstanding release gates. The offline tests in `node --test test/readiness.test.mjs` also decode the proposed hook configuration. These checks do not confirm live factory acceptance, pool pricing or payout routing.

Use Node 22, Foundry with Solidity 0.8.28 and the pinned optimizer settings. Run at repository root. No signers are required.

```sh
npm ci
forge build
forge test --no-match-test testFork_ --fuzz-runs 512 --summary
npm run test:js
npm run test:ink-fork
npm run test:hkt-fork
npm run test:usdt-fork
npm run probe:ink
npm run check:ink
npm run check:ink -- --strict
```

The fork test needs an archive RPC for Ink block **65,079,056**. If the public RPC is unavailable, repeat the exact Forge command from package.json with an Ink archive URL. Keep the block and `--isolate`. A historical Quicknet proof matches that block's opening window. For a newer snapshot update the pinned block, timestamps and matching proof together. Never use the fixture's quote floors as operational settings.

The read-only check pins calls to one recent block. It checks chain, code, token metadata, Hookit limits, a hook preview, V4 quotes and a Quicknet proof through creation `eth_call`. Its only RPC methods are chain identification, block and code reads, and calls. No .env file is required. It reports the mine's deployed size and creation hash. Build from clean sources before recording them. A normal exit means the check ran. Strict mode exits 2 while manual release gates remain, or 1 on a failed check. Production stays disabled independently of this report.

## Historical fork rehearsal

The figures below describe the original rehearsal at Ink block **65,079,056**. The separate GEM/HKT test above covers the 100,000 GEM draft. Repeat the integration rehearsal with the final identities and production quote policy.

- Both ETH and HKT market fixtures call Hookit's deployed Open V3 factory, with a 100% single market, tick spacing 60, factory default hook, no dev buy, no additional opening tax, no quote seed and default FDV. These are rehearsal parameters. Reconfirm every one before signing.
- The test uses 1,000,000 GEM, 18 decimals, a 900,000 reserve and a 100,000 pool budget. It reconciles issuance, pool deposits, the factory rounding burn and the exact reserve transfer to the mine. The ETH fixture burned 16 base units, the HKT fixture zero. The allocation address is temporary in the test. Establish a reviewed custody or atomic funding plan before issuance.
- A 25 USDC round exercises all 25 tiles, a real Quicknet proof, winner and loser accounting, pending buys, USDC refund and HKT claim. The 24 USDC on losing tiles allocates 0.96 USDC to buyback, 0.96 USDC to BurnPool and 0.12 USDC to ordinary Stake. The fixture burns GEM claimed by the winner, checks the supply reduction and claims the released Burn USDC after 24 hours. The ordinary Stake allocation stays held. Another test checks two half-QUOTRON deposits followed by payment of one whole token from the vault. Test actors receive simulated balances on the local fork.
- The adapter accepts only USDC from its one bound mine. The HKT route starts with Uniswap v4 USDC/HKT. Only the older ETH/GEM variant continues through HKT/native. GEM uses the selected Open pool. The current QUOTRON route goes directly through USDC/native ETH and then Calamari. Each hop requires full input consumption. The existing mine independently verifies final receipt and exact USDC spend. The adapter rejects unbound calls and arbitrary callbacks. Its creator must bind it once to the intended mine.
- The 500,000 gas limit deferred the real multi-hop route. The candidate uses a finite 1,500,000 **per buy**. A complete batch costs more. During the ETH rehearsal one buy remained pending until the next attempt 30 seconds later. The HKT rehearsal completed in one call. Preserve deferred buys and independent settlement. Measure both paths again with fresh liquidity and cold transactions.

### Historical fee and launch settings

The original hook tax was 300 bps. The split used 1,667 / 5,000 / 3,333 bps of that tax. As percentages of trade value those were 0.5001% auto-burn, 1.5000% liquidity and 0.9999% creator. The observed 100 bps base fee took the preview to **400 bps total**. Changing a game fee recipient does not redirect Hookit revenue.

The Open factory read 0.0005 ETH for launch and a 5,000 USD default FDV during this rehearsal. The 0.005 ETH registration bond belongs to a separate launchpad registration path. The direct fork launch did not register a launchpad. Re-read these values and estimate gas with the final parameters. Neither FDV nor a setup bond is a gas estimate.

## Conditions before production

The [restricted signer](INK-SIGNER.md) supports six calls for settlement, expiry, draw and AutoMiner operations. It requires simulation on both RPCs, an approved request, a reconciled [receipt journal](KEEPER-JOURNAL.md) and an external signing adapter. It excludes deployment, administration, token approvals, quote updates and purchases. It cannot broadcast. The [signed reference client](INK-REFERENCE.md) only verifies price data. [Local alerts](INK-ALERTS.md) require a persistent state store, approved delivery endpoint and an independent heartbeat before operational use.

1. Confirm the supply, the 90/10 allocation, pair, position lock, opening valuation, quote liquidity, metadata and creator payout. Review the six-stage release, custody and redemption stress. Players still enter with USDC.
2. Rotate all exposed credentials. Use new production identities for issuance and fees, a dedicated keeper and a separate single-signature owner. The candidate accepts an EOA and requires four distinct addresses at construction. The owner can nominate a successor through the bound opening controller. The successor must accept on the mine within seven days. If the owner loses access without a live nomination, no administrative recovery path exists. Confirm the address, control and backup before funding. See the [local account workflow](OPERATIONS.md#local-accounts). The original V5 sets owner to the constructor caller. Verify the selected code and governance before funding. Never use the test season factory, reset control, mock faucet or test signer in production.
3. Have the candidate adapter, mine, vault, AutoMiner and upstream experimental BLS verifier independently reviewed. Validate all contract addresses, runtime identities, exact permissions, final routes and price impact. Spot prices and sequential quoter calls are informational. Use a size-aware quote policy with independent reference data, expiry, slippage and deviation bounds. Stop quoting rather than accepting stale prices. Set alerts on old pending buys, missed beacons, low keeper balance, RPC disagreement and claim failures.
4. Rehearse all operations using production-like infrastructure. The current keeper refuses mainnet and sets rates only for explicit mocks. The Sepolia RPC fallback handles only public reads and does not forward signed writes. Production needs redundant monitored relayers with coordinated nonce ownership. Verify refunds during service outages, recovery of every pending budget, reservation of user liabilities and draw expiry.
5. Prepare a dedicated production build with no test controls, fixed chain and deployment checks, verified ABI and explorer links. The current GEM footer and Motherlode use mock rates. Connect a verified pool only after issuance. Keep the Sepolia site and prior claims available. Verify the final source hash and published bytecode, including compiler settings and the EIP-170 size check.
6. Require explicit approval for launch, transfers, pool creation and production cutover. After issuance reconcile total mint, LP rounding, reserve funding, vault binding, adapter binding, keeper, fee recipient and ownership before opening entry. On incident, suspend new traffic and quote updates, preserve claims, and finish pending settlement. Retirement permanently closes entry and requires no live round or draw. Adapter replacement has a two-day delay.

## References

- [Ink network details](https://docs.inkonchain.com/general/network-information) and [Circle native USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses)
- [Hookit Workshop](https://www.hookit.fun/workshop), [contract integrations](https://www.hookit.fun/docs/integrations), [Launch SDK 1.0.0](https://www.npmjs.com/package/hookit-launch-sdk/v/1.0.0) and [Open factory](https://explorer.inkonchain.com/address/0x30889B9CFd9AdCDd1aF95EBA34EFce855ED55A97)
- [Uniswap v4 deployments](https://developers.uniswap.org/docs/protocols/v4/deployments) and [Calamari SDK](https://www.npmjs.com/package/@calamari-dex/sdk). The ETH/QUOTRON pool key was checked against its Initialize event on Calamari and exercised on the fork.
