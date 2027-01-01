# InkMine

[InkMine](https://inkmine.ink) is a 5×5 mining game on Ink mainnet (chain 57073). Players spend USDC per tile, earn GEM and HKT, and can enter the QUOTRON draw with Power. The contracts have not had an independent audit. Real funds are at risk.

## Check the deployment

Check the [mine](https://explorer.inkonchain.com/address/0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38) and [GEM](https://explorer.inkonchain.com/token/0x950001ef0f9CaCD550BE41016f6cD65b26b7C8C8) before approving tokens. Read `paused()` and `purchasesPaused()` on the mine for the current status. Deployment and opening are separate transactions.

See the [contract addresses and runtime hashes](config/ink-mainnet.json), [launch transactions](MAINNET.md), [production Keeper](ops/keeper/production/README.md), [security policy](SECURITY.md), [contribution guide](CONTRIBUTING.md), [MIT license](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md).

## Mainnet mechanics

The [mine](src/candidate/InkMainnetMine.sol) uses a fixed 90,000 GEM reserve. Another 10,000 GEM went into the initial HKT pair. A fully awarded first round releases 1 GEM for winning miners and 0.2 GEM for Motherlode. Every 15,000 GEM released halves both amounts across six tranches. The minimum per tile is 0.01 USDC. A 25-tile entry starts at 0.25 USDC.

At launch, GEM buybacks qualify at 50 USDC or 30 funded settlement rounds and QUOTRON purchases at 5 USDC or 10 rounds. These limits are configurable. HKT budgets are immediately eligible. The Keeper compares current and older quotes from the same pools. Price moves or unavailable quotes can leave USDC pending. A pending budget is not a claimable token balance.

Ordinary AutoMiner plans prepay 2–100 rounds. A player can top up an active plan or stop it and withdraw the unused budget. Settled USDC goes to the player's claim balance.

### Optional Auto-reload

The [separate miner](src/reload/ReloadMiner.sol) reuses settled USDC. Its [website configuration](frontend/reload/release.mjs) remains disabled until the factory and [Keeper upgrade](ops/keeper/reload/README.md) are verified. The existing prepaid AutoMiner cannot be converted. Stop an existing plan first if you do not want both miners to play.

In **Mine → AutoMiner**, enable **Auto-reload**, create your miner once and choose tiles, USDC per tile and a limit of 1–1,000 entries. Review the deposit and the full cost of each entry. The first entry is immediate. For later entries, the miner collects its settled USDC and pays the same cost from its own balance. It skips a window when underfunded. Top up the difference to continue. Only a manual deposit can pull funds from your wallet.

Pause keeps the plan. Stop cancels future entries and returns available USDC. For refunds that arrive after stopping, use Withdraw. GEM, HKT, Power, streaks and QUOTRON participation belong to this miner separately from your wallet. You control its claims. The Keeper can miss a window. You can run a due entry yourself once per round.

### Development and rehearsals

Use the [release record](MAINNET.md) for the deployed version. Older guides below describe test networks and prelaunch checks. The [Debian observer](ops/keeper/README.md) and [signing service](ops/keeper/production/README.md) are separate processes.

### Read-only launch tools

After `forge build`, run `npm run check:release` to combine the offline deployment plan, market preview and quotes. Append `-- --accounts` to include a redacted funding check that sends the four public addresses to both Ink RPCs. Each section uses its own block. Exit 1 indicates a missing observation. Exit 2 indicates all selected checks ran and release is still blocked. Neither result permits signing.

| Task | Command | Scope |
|---|---|---|
| [Check issuance and fees](PREPARE-HKT.md) | `npm run prepare:hkt -- --current --dev-issuer` | Synthetic identities. Dev issues, Deployer receives the mining reserve. |
| [Compare zero HKT](PREPARE-HKT.md) | `npm run prepare:hkt -- --current --dev-issuer --zero-seed` | Same allocation, no HKT seed or dev purchase. ETH still required. |
| [Verify issuance](CHECK-ISSUED.md) | `npm run check:issued -- --tx TX --dev DEV --deployer DEPLOYER --zero-seed` | Two public RPCs. Actual receipt required. |
| [Preview the waiting page](WAITING.md) | `npm run build:waiting -- --demo` | Offline preview before mining opens. |
| [Verify funding](OPERATIONS.md#local-accounts) | `npm run funding:ink -- --accounts` | Queries the four public addresses at a common block on two public RPCs. |
| [Check role gas budgets](INK-GAS.md) | `npm run gas:ink -- --accounts` | Compare four public balances with a zero-seed scenario at one common Ink block. |
| [Rehearse deployment](PLAN-INK.md) | `npm run plan:ink -- --demo` | Seven offline steps using synthetic addresses. Ends paused. |
| [Review swap quotes](KEEPER-QUOTES.md) | `npm run quotes:ink` | Dual RPC simulation. GEM awaits a verified pool. |
| [Exercise upkeep](KEEPER-REHEARSAL.md) | `npm run rehearse:keeper` | Offline scenarios for settlement, refunds and deferred swaps. |
| [Check the paused deployment](BUY-POLICY.md) | `npm run check:opening -- --input keeper.json OWNER DEV` | Compare reserves, roles and independent GEM sell simulations. |
| [Read upkeep queues](KEEPER-REHEARSAL.md) | `npm run upkeep:ink -- --input keeper.json` | Inspect queues on both RPCs. CLI has no trusted nonce baseline. |
| [Exercise local alerts](INK-ALERTS.md) | `node scripts/ink-alerts.mjs --demo` | Synthetic observations. No external delivery. |
| [Preview production data](INK-PREVIEW.md) | `npm run preview:ink -- --serve` | Local read-only preview with no wallet connection. |

Build with Foundry first. These checks never authorize a launch. Sepolia remains available for local rehearsals.

## Legacy test environment on Ink Sepolia

The Sepolia build uses mock assets. V5 sets a simulated 1 USDC per GEM and enlarges the mock HKT and QUOTRON inventory. This is a fixture, not a market quote. For help setting up optional Privy sign-in, see [the Chinese integration guide](PRIVY.md). See [TEST-LAUNCH.md](TEST-LAUNCH.md) for deployments.

See [the release rehearsal](MAINNET-READINESS.md) for the pinned Ink fork, unsigned Hookit preview, candidate swap adapter, production blockers and read-only checks. V5 uses the capped swap path with a simulated exchange on Ink Sepolia.

## Round schedule

Each idle mine rolls forward every 60 seconds starting at creation or the last completed settlement or refund. Read `currentWindow()` for its ID, deadline and count of funded windows. `roundId()` identifies the most recently funded window. Empty windows require no transaction and have no emissions, proof, fees or streak effects. Explore indexes `playedRounds` so IDs may have gaps.

Submit `deployForRound(id,tiles,amount)` with the displayed ID to reject transactions mined after the window changes. The zero ID explicitly opts into the window at inclusion. The web client always sends the displayed positive ID. Once funded, the mine waits for proof or refund before opening another window.

## AutoMiner

On Mine, select **AutoMiner**, choose tiles, enter USDC per tile and set 2–100 rounds. The displayed budget is the exact amount approved to the current mine's AutoMiner contract. Starting consumes one entry immediately in the selected window. Every later entry uses the same tiles and amount. The mine credits the player's address directly for refunds, rewards and Power. Manual deployments remain separate.

To add entries, approve the AutoMiner for exactly the per-round cost times the extra rounds, then call `topUp(extraRounds)`. The plan must still be active and have no more than 100 rounds remaining after the change. Its tiles and queue position stay fixed. Only future rounds use that budget. `stop()` refunds all unspent USDC, even while paused. A finished plan requires a fresh start. There is no gas deposit.

Anyone can call `run(expected, limit)` to process up to three due plans, oldest first. The included keeper checks `due()` and services the queue even when players close their browsers. Skipped windows cost nothing. A voided round counts as an entry and its full amount goes to the player's normal USDC claim. Stopping refunds the unused budget to the caller, including after a test season is retired. Each wallet can have one active plan per mine.

## Rules

- 25 tiles. One winning tile per round, uniform 1/25, independent of stake.
- The current local and Sepolia test configurations use 60-second entry windows. Entry closes at the earlier of the block cutoff and the timestamp deadline.
- Deploy USDC on one or more tiles. One deploy puts the same amount on each selected tile.
- All 25 tiles use the same split rule. On the winning tile, the round GEM reward, motherlode payout, and HKT reward are shared pro-rata by each miner's deploy on that tile.
- Each miner receives their own USDC refund under the fee schedule below.

## Fee waterfall

Players deploy **USDC**. Local and test stacks use mock USDC with 6 decimals. The Ink address in `config/networks.json` is used for read-only checks and local fork tests.

All percentages apply to the original amount each player deployed on a tile. The rules below apply to mines with an independent `burnPool()`. Older seasons keep their original contracts and fee schedules.

On the **winning tile**, the player receives **99%** back and the protocol receives the remaining **1%**. On a **losing tile**, the player receives **88%** back. The remaining **12%** funds the following destinations.

| Slice of losing deploy | Destination |
|---|---|
| 4% | Buy back GEM and send it to `0xdead` |
| 4% | Stream USDC to players who burned GEM through this mine's BurnPool |
| 1% | Buy HKT for that round's winning-tile miners |
| 1% | Buy QUOTRON for the grand prize vault |
| 1% | Protocol |
| 0.5% | Buy HKT and add that HKT to Motherlode |
| 0.5% | Stream USDC to players with withdrawable GEM staked in the mine |

For each player on each losing tile, the mine rounds the combined 8% down to whole micro-USDC, then divides it equally. Buyback receives any odd micro-USDC. Other rounding dust stays in the ordinary Stake allocation, preserving the original 88% refund floor. A void refunds the full deployment and funds neither pool.

## Stake and Burn

**Stake** and **Burn** pay USDC from separate pools. A wallet can participate in either or both. Each pool divides its own stream among its current participants. There is no shared multiplier.

| | Stake | Burn |
|---|---|---|
| Share of losing deployments | 0.5% plus rounding dust | 4% |
| Approve GEM to | The mine | The address returned by `mine.burnPool()` |
| Enter | `mine.stake(amount)` | `pool.burn(amount)` |
| Share of that pool | `mine.stakedOf(account) / mine.totalStaked()` | `pool.burnedOf(account) / pool.totalBurned()` |
| Pending USDC | `mine.stakingRewardOf(account)` | `pool.earned(account)` |
| Claim USDC | `mine.claimStakingRewards()` | `pool.claim()` |
| Withdraw GEM | `mine.unstake(amount)` at any time, with no fee or cooldown | **Irreversible.** Burn positions cannot be withdrawn or transferred. |

For example, 100 USDC deployed on losing tiles funds 4 USDC of buybacks, 4 USDC for Burn and 0.50 USDC for Stake, before any rounding dust. With 100 of 1,000 GEM staked and 25 of 100 GEM burned, a player gets 0.05 USDC from Stake and 1 USDC from Burn if those shares stay constant for 24 hours. Withdrawing all 100 staked GEM stops future Stake earnings and leaves the Burn position intact.

Each allocation streams linearly for 24 hours. An empty pool holds its own funds until the first participant enters, then starts a fresh 24-hour stream. When the last staker exits, Stake holds its remaining unvested USDC for the next staker. Burn continues independently. A change in position affects only subsequently released rewards. Accrued USDC remains claimable after withdrawal or retirement. Retiring a season closes new entries, and each season keeps its own balances and claims. An inactive mine may have no future rewards.

BurnPool checks the GEM it receives and verifies that burning reduces total supply by the exact amount. On Ink Sepolia and local Anvil only, a failed `burn(0)` probe when the pool is created selects a fixed `0xdead` destination for legacy tokens. Check `pool.useBurnSink()` before approving. A sink transfer leaves total supply unchanged. On other networks the pool always requires actual destruction. A buyback, direct token burn or direct transfer to the sink creates no position.

### Reading historical rates

APR uses up to 24 hours of observed rewards, annualized over 365 days and divided by the pool size at the end of the interval. Each new browser session samples immediately and refreshes every 30 minutes. Shorter histories use their actual duration. Empty pools and unavailable quotes have no numeric rate. Four-hour points use each closing balance. Short periods may yield highly variable estimates. Stake and Burn use the test quote. Refine uses GEM directly and excludes dev fees.

| Pool | Cumulative rewards released | Closing balance |
|---|---|---|
| Stake | `totalStakingFundedUsdc() - stakingHoldUsdc() - unstreamedStakingUsdc()` on the mine | `totalStaked()` |
| Burn | `totalFundedUsdc() - heldUsdc() - unstreamedUsdc()` on BurnPool | `totalBurned()` |
| Refine | `totalRefineFeesGem()` on the mine | `totalUnrefined()` |

Subtract the opening counter value from the closing value to get rewards for the interval. Claiming USDC leaves the cumulative Stake and Burn figures unchanged. Empty pools, missing historical reads and missing required quotes leave the corresponding rate unavailable. A measured interval with no rewards and a positive balance can have a genuine zero rate.

## Deferred buys

Buys run separately from settlement. If a buy cannot run, USDC stays in its pending bucket and anyone can call `executeBuys()` later. Each swap receives only its exact budget as allowance; the allowance is cleared afterwards. A self-call rolls back token movements on output or spend validation failure. Player refunds and staking balances are not swap budgets.

Every output token needs a positive `setSwapBounds(token, minimumPerUsdc, validUntil)` quote from the keeper. Quotes expire within 30 minutes, and stale or absent quotes defer buys. The mine checks actual recipient balance changes. The bundled test keeper reads fixed rates **only for explicitly marked mock deployments**. The production Keeper uses direct pool quotes with historical samples and a 120-second bound. An [independent price client](INK-REFERENCE.md) is optional.

## Read-only diagnostics

Select the network name in the floating bar to inspect a snapshot. The browser reads a fixed set of public getters at one block number. It works without a signer. The local copy button includes only public mine data, no user address, RPC URL, signatures or raw errors. USDC fields use six decimals and GEM fields use eighteen. A surplus can reflect a transfer that has not yet been synced. An unavailable view does not imply a zero balance.

The optional standalone `InkMineDiagnostics` contract provides four read-only functions. `roundStatus(mine)` reports progress. The settlement cursor can reach the miner count before all winner payouts finish. `reserves(mine)` covers the mine's USDC and GEM, including withdrawable Stake principal. `autoReserve(autoMiner)` checks prepaid USDC. `burnReserve(pool)` compares BurnPool's own USDC balance with `totalFundedUsdc() - totalClaimedUsdc()`, including held, unvested and unclaimed funds. Use the pool returned by the selected mine. These checks cover only the listed balances.

The network logo and avatar in the frontend come from the [official Ink brand kit](https://docs.inkonchain.com/work-with-ink/brand-kit).

## Game token, motherlode, refining

- V5 and the original rehearsal use **1,000,000 GEM**. The [mainnet deployment](MAINNET.md) uses 100,000 GEM with 10,000 for the opening pool, 90,000 for mining and a 4% hook tax on top of the platform fee. Fixed issuance mints once.
- Local and Sepolia V5 games use 900,000 test GEM as their reserve. Their schedule below is independent of the smaller mainnet proposal.
- Rewards come from that reserved supply held by the mine. Owner and keeper cannot withdraw that pool.
- Emission is clocked by cumulative GEM released from the reserve, not by calendar time. The first tranche releases **1.2 GEM per round**: **1 GEM** to winning-tile miners and an extra **0.2 GEM** into Motherlode.
- In V5, each of the next seven tranches uses 75% of the previous rate, with the same round-length growth factor `0.95/0.75`. After eight tranches the total rate floors at **0.12 GEM per round** until the 900,000 reserve is exhausted. The 1 : 0.2 miner/Motherlode split stays in place at every rate. There is no SatRush $150 price guard.
- If the winning tile has no miners, this build keeps the previous undistributed-reward rule: that round's miner GEM stays in the reserve, Motherlode still receives its GEM add, and the winning-tile HKT USDC slice carries to the next round with winners.
- Motherlode hits with probability **1/625**. On a hit, **80%** of the GEM pot and **80%** of the HKT pot are paid to winning-tile miners, split by their share of that tile. The remaining **20%** seeds the next pot.
- In new builds **Unrefined GEM** is mining and Motherlode principal. **Refined GEM** is the amount earned from other claims. One claim pays both. Only the principal is charged 10%. For example, 10 GEM of principal plus 2 GEM of fee rewards pays 11 GEM. The final principal fee goes to the protocol recipient.
- Deployed Sepolia V5 still charges 10% of the combined balance, paying 10.8 GEM in the same example. Its code and registry cannot be upgraded by editing the site. V1–V4 exempt the last holder. Only redistributed fees enter `totalRefineFeesGem()`.

## External assets (documented, mocked locally)

Ink **mainnet** reference addresses for local fork tests and read-only checks. The Sepolia footer reads a mainnet HKT/USDC spot price. The test GEM quote uses the mock swap rate.

- HKT: `0xcf010BA185Fd6ee6027b141e2C32614D673f8258`
- QUOTRON: `0xfe858a0Dd13DB45Cc11E89902B44e139865e2012` (name `QUOTRONS`, symbol `QUOTRON`, 18 decimals, total supply 901)

- USDC: `0x2D270e6886d130D724215A266106e6832161EAEd` ([Circle](https://developers.circle.com/stablecoins/usdc-contract-addresses), 6 decimals).

Ink Sepolia uses mock USDC, mock HKT, mock QUOTRON, and a mock swap. Mainnet spending is not connected.

QUOTRON is a plain ERC-20. The jackpot unit is 1 QUOTRON (`1e18`).

### Power and the QUOTRON draw

Mining credits non-transferable Power to each participating account with six decimal places. The raw V5 credit is `floor((USDC_base_units × streak + floor(USDC_base_units × 25 / distinct_tiles)) / 100)`. This adapts the [Sat Rush Hash Rate mechanics](https://satrush.io/docs/) to 25 tiles, normalizing the first full-board USDC to 0.02 Power. An actual Motherlode payout switches the divisor to 50 for the next 240 settled games. A second payout refreshes the duration. Empty windows, voids and maintenance consume no boost. V1–V4 used the same numerator without scaling. A streak starts at one, caps at 100 and survives two missed completed rounds. Voids do not count.

Choose an amount on Prize. `enterDraw(epoch, amount)` moves only that amount into the specified draw. Repeated entries add up. The vault reaching 1 QUOTRON and at least one entry together start the final 60 seconds. Entries then close for this draw. A cumulative-weight search selects one winner for 1 QUOTRON. Spent Power is consumed. Unused Power carries over. A void restores the full entry through `availablePower` without a loop.

## Randomness and trust

InkMine pins a future drand Quicknet round when mining starts and when the prize countdown starts. The mining cutoff is the earlier of the end block and its one-second-per-block timestamp cap. The beacon is scheduled 7–9 seconds after the time cap. The proof window defaults to 256 seconds after the scheduled beacon time. Anyone can submit the exact proof using `resolve` or `resolveJackpot`. After expiry anyone may call `voidRound` or `voidJackpotDraw`.

The immutable verifier uses [Randamu bls-solidity](https://github.com/randa-mu/bls-solidity/tree/11af179a8287d978659aae07adb66aa60f64b8a6), MIT, experimental and unaudited. Requires EIP-2537. Each proof is bound to the Quicknet key and selected round. Results incorporate the chain, mine, game or draw ID and separate tile, Motherlode and jackpot domains. Explore checks the signed beacon and recomputes both mining outcomes. Liveness depends on the beacon, the chain and a caller paying gas.

## Permissions

- The standalone mine owner can set keeper and protocol fee recipient. Window length is fixed on creation. The Sepolia registry can retire an idle mine but cannot change its settings. Adapter replacement is proposed with `setSwapAdapter`, then activated after a two-day delay with `activateSwapAdapter`.
- The mainnet contract separates `setPaused` for new participation and `setPurchasesPaused` for swaps. Read [the incident guide](ops/incident-guide/README.md). The latter switch, a Keeper change, adapter activation and succession invalidate old bounds. A nomination on the opening controller requires acceptance on the mine within seven days. There is no override for a lost sole owner key.
- Only the mainnet mine owner can change purchase thresholds through `mine.opening().setPurchasePolicy`. Changes take effect immediately and preserve accrued rounds. Donation limits are fixed in [PrizeVault](src/PrizeVault.sol).
- Protocol fee recipient can claim only the accrued protocol fees: 1% of winning-tile deploys plus 1% of losing-tile deploys.
- Owner and keeper **cannot** withdraw miners' USDC, mined rewards, the reserved reward pool, staked GEM, or USDC from Stake or Burn. Only the mine can fund its BurnPool, and only through the losing-tile settlement path.

## Run tests

Needs [Foundry](https://getfoundry.sh) and Node 22+.

```bash
forge test
```

Tests cover per-tile fee rounding, independent Stake and Burn streams, empty pools, failed funding, claims after retirement, legacy token handling, USDC reserves, emission tranches, winning-tile payouts, Motherlode, refining, Quicknet proofs, timeout refunds, HKT rewards, QUOTRON draws and tile miner views. The default suite uses local test tokens and a mock swap. Fork-only tests skip on the local chain.

## Run the frontend locally

```bash
npm install
npm run dev
```

Then open [http://127.0.0.1:8422](http://127.0.0.1:8422).

`npm run dev` starts a local Anvil chain, deploys mocks, starts a local keeper, and serves the frontend. The playable page talks to that local chain. It is not a disconnected mock.

The frontend has five bookmarkable views. `#mine` shows the board and claims, `#stake` manages GEM and USDC rewards, `#explore` lists finished rounds and supports direct links such as `#explore/42`, `#prize` shows Motherlode and the QUOTRON draw, and `#about` explains the rules. Explore reads the mine contract directly and shows only completed or refunded rounds. No historical indexer is required.

The page auto-connects Anvil account #1 for local testing. Connect can also use an injected wallet on chain 31337. The Anvil key is public and only for this local chain. The local deploy funds that miner with mock USDC.

A tester can:

1. Connect (automatic on the local page).
2. Select tiles, set USDC per tile, and Deploy. The page approves mock USDC if needed.
3. Wait for the round to close and the relay to submit the Quicknet proof.
4. Claim USDC refund, GEM, and HKT from the Rewards panel. Choose All to collect every available reward, or claim only one token.
5. Open Stake and stake claimed GEM. On a mine with a BurnPool, a tester may also burn a separate amount of wallet GEM permanently. Claim each pool's USDC separately.

## Local rehearsal scope

The local rehearsal uses mock assets and never deploys to Ink mainnet. See [the mainnet record](MAINNET.md) for the separate live deployment. The contracts are unaudited.

## Test-launch package

Ink Sepolia chain id is **763373**. The public RPC placeholder is `https://rpc-gel-sepolia.inkonchain.com`, overridable with `INK_SEPOLIA_RPC_URL`. Copy `.env.example` for those placeholders. Do not commit secrets.

```bash
npm run setup:email
npm run dry-run:sepolia
INKMINE_ENV=ink-sepolia npm run build:static
```

The frontend is configurable through `frontend/config.json` or `window.INKMINE_CONFIG`. Local mode can use the Anvil miner. Ink Sepolia mode requires an injected wallet and does not embed a private key.

## Settlement

- USDC refunds, HKT, and protocol fees use pull claims.
- Winning-tile GEM, motherlode, and HKT rewards are shared pro-rata. USDC refunds stay individual.
- If the winning tile is empty, that round's miner GEM stays in the pool and the HKT USDC slice carries to the next round with winners.
- Mainnet charges 10% only on Unrefined GEM. Other unclaimed balances share the fee. When no eligible balance remains, the protocol recipient receives it.
- Buybacks send purchased GEM to `0xdead`. The independent Burn allocation goes directly to BurnPool in USDC when settlement completes its fee calculation, even if a later buy is deferred.
- A new entry epoch begins only after payment or a void.
- Voided rounds refund USDC and do not change streaks.
- Settlement and timeout refunds process at most 24 miners per batch. Anyone can continue with `processSettlement()`; another round cannot start during processing. GEM refining waits until all winner credits are posted, preserving one index across the settlement.
- HKT purchases snapshot their round budgets and distribute at most 24 winner credits per call. The cursor never rescans paid history. Fresh budgets remain separate until the current allocation finishes.
- Refining uses high-precision shares. Sub-share dust stays in the mining reserve; the final claim accounts for the remaining backing including the developer fee, leaving no orphaned refinement pool.

## Keeper operations and recovery

See the [production Keeper guide](ops/keeper/production/README.md) for the signer, restricted methods, direct quotes and receipt recovery. Use the [local journal](KEEPER-JOURNAL.md) to reconcile uncertain submissions before any restart.

### Local and Sepolia V5

The keeper verifies its role and chain, follows the test season registry, and polls one aggregated upkeep view every ten seconds when idle. A process lock prevents duplicate local loops. No per-round secrets are stored. Restarting resumes from on-chain state. Three drand HTTP mirrors serve the same requested beacon. In-flight settlement batches and mock swap retries continue independently. Manual proof submission needs no keeper role. Only the keeper may set swap bounds.

Frontend refreshes are read-only. Wallet account/network changes invalidate the session; reconnect explicitly. Approvals are for the requested amount, and a claim does not force an unrelated buy transaction.

Static output directories are limited to `dist` and `dist-sepolia`; arbitrary paths and symlink outputs are rejected. `npm run build:static` works directly under Node, including Windows.

See [HARDENING.md](HARDENING.md) for the implementation and validation checklist.

The USDC mark comes from [Cryptocurrency Icons](https://github.com/spothq/cryptocurrency-icons/blob/master/svg/color/usdc.svg) and is bundled locally.

### V5 operations

The operator can call `TestSeasons.setPaused(expectedSeason, true)`. The registry owns the current mine. Maintenance closes entry to new mining, top-ups, Stake, Burn and draw entries. It leaves the beacon and deadline of any already funded round unchanged. Existing obligations, refunds and payouts remain callable. To reopen, pass `false`. An idle restart starts a full 60-second window. Stale submissions cannot enter an earlier empty window. The maintenance control never moves funds.

Mine follows the current window. Explore lists settled or refunded played windows only. If the last funded window was 46, a clock at 51 may mean that windows 47–50 passed without any stake. The site reports gaps and token exchange queues separately. The keeper checks mock inventory before scheduling buys and backs off while insufficient. Starting a fresh season does not clear liabilities on older contracts.
