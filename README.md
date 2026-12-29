# InkMine

Local playable build of a 5×5 fee-return mining game. Product name: **InkMine**. Game token: **Gem**, symbol **GEM**.

The token symbol changed from the earlier working symbol `INKGRID` to `GEM`. Names live in `src/InkGridConfig.sol`. Internal Solidity contract identifiers still use the original `InkGrid*` filenames.

This repository is a **local playable build** plus a **test-launch package** for Ink Sepolia. It does **not** deploy to Ink, launch a token, buy, mint, or trade live assets, or publish a site. See [TEST-LAUNCH.md](TEST-LAUNCH.md).

## What this v1 does

- 25 tiles. One winning tile per round, uniform 1/25, independent of stake.
- About 60 seconds per round, configured as a block count (`roundBlocks`, default 20 locally).
- Deploy USDC on one or more tiles. One deploy puts the same amount on each selected tile.
- All 25 tiles use the same split rule. On the winning tile, the round GEM reward, motherlode payout, and HKT reward are shared pro-rata by each miner's deploy on that tile.
- USDC settlement is fee-return, not losers-pay-winners. USDC refunds stay per miner.

## Fee waterfall

Players deploy **USDC**. Local and test stacks use mock USDC with 6 decimals. This repository does not document a canonical Ink mainnet USDC address, so none is wired here.

From every deployed USDC, percentages are of the original tile deploy:

- **Winning tile:** miners get **99%** back. The remaining **1%** is the protocol fee.
- **Losing tile:** miners get **88%** back. The remaining **12%** is split as:

| Slice of losing deploy | Destination |
|---|---|
| 8% | Buy back GEM and send it to `0xdead` |
| 1% | Buy HKT for that round's winning-tile miners |
| 1% | Buy QUOTRON for the grand prize vault |
| 1% | Protocol |
| 0.5% | Buy HKT and add that HKT to Motherlode |
| 0.5% | Streamed as USDC to GEM stakers over 24 hours |

Protocol fees are only the 1% slices listed above. Rounding dust from the losing-tile split stays in the staking slice so the refund remains the 88% floor.

## Staking

Users stake GEM. There is no lock, cooldown, or unstake fee. Unstake any time.

The 0.5% losing-tile slice is paid to stakers in **USDC**, pro rata to staked GEM. SatRush converts that slice into cbBTC before streaming; this package keeps USDC because the existing swap path is only for HKT, QUOTRON, and GEM buybacks, and a required conversion is not already in the contracts.

Each staking allocation streams to current stakers over 24 hours. If nobody is staked when a slice arrives, that USDC is held for later stakers. Early unstake forfeits only the portion that has not streamed yet. Already accrued USDC remains claimable.

Vesting uses cumulative amount/time sums and binary search, so exiting does not scan all streams. Each contribution retains its own exact 24-hour duration. USDC is rounded down once after aggregating vested fractions (rather than separately per stream); all allocated USDC remains accounted for. Emptying the staking pool advances a ledger generation without deleting historical arrays.

Buys run separately from settlement. If a buy cannot run, USDC stays in its pending bucket and anyone can call `executeBuys()` later. Each swap receives only its exact budget as allowance; the allowance is cleared afterwards. A self-call rolls back token movements on output or spend validation failure. Player refunds and staking balances are not swap budgets.

Every output token needs a positive `setSwapBounds(token, minimumPerUsdc, validUntil)` quote from the keeper. Quotes expire within 30 minutes, and stale or absent quotes defer buys. Actual recipient balance changes determine rewards, not the adapter's claimed return value. The bundled keeper reads fixed rates **only for explicitly marked mock deployments**. Independent live-market quoting and a live DEX adapter are still required before mainnet use.

## Game token, motherlode, refining

- GEM total supply is **1,000,000**. It is minted once. There is no later mint and no per-round mint.
- Hookit requires the pool to keep at least 10% of supply, so at most 900,000 GEM can be reserved for the game. This package uses **900,000 GEM** as the mining reserve. That is an assumption of this local build. GEM is not launched here.
- Rewards come from that reserved supply held by the mine. Owner and keeper cannot withdraw that pool.
- Emission is clocked by cumulative GEM released from the reserve, not by calendar time. The first tranche releases **1.2 GEM per round**: **1 GEM** to winning-tile miners and an extra **0.2 GEM** into Motherlode.
- Later tranches follow SatRush stepwise decay: each of the next seven tranches uses 75% of the previous rate, with the same round-length growth factor `0.95/0.75`. After eight tranches the total rate floors at **0.12 GEM per round** until the 900,000 reserve is exhausted. The 1 : 0.2 miner/Motherlode split stays in place at every rate. There is no SatRush $150 price guard.
- If the winning tile has no miners, this build keeps the previous undistributed-reward rule: that round's miner GEM stays in the reserve, Motherlode still receives its GEM add, and the winning-tile HKT USDC slice carries to the next round with winners.
- Motherlode hits with probability **1/625**. On a hit, **80%** of the GEM pot and **80%** of the HKT pot are paid to winning-tile miners, split by their share of that tile. The remaining **20%** seeds the next pot.
- Mined GEM is unrefined. Claiming charges 10%, redistributed to remaining unrefined balances.

## External assets (documented, mocked locally)

Live Ink **mainnet** addresses, **not used by tests, the local frontend, or the Ink Sepolia package**:

- HKT: `0xcf010BA185Fd6ee6027b141e2C32614D673f8258`
- QUOTRON: `0xfe858a0Dd13DB45Cc11E89902B44e139865e2012` (name `QUOTRONS`, symbol `QUOTRON`, 18 decimals, total supply 901)

No canonical Ink USDC address is documented in this repository. Local, test, and Ink Sepolia stacks use mock USDC.

Ink Sepolia uses mock USDC, mock HKT, mock QUOTRON, and a mock swap. Mainnet spending is not connected.

QUOTRON is a plain ERC-20. The jackpot unit is 1 QUOTRON (`1e18`).

Jackpot fills toward 1 QUOTRON, then one winner takes it, then it starts again. Tickets come only from play and are automatic in v1:

```
weight = deployedAmount * streak + deployedAmount * 25 / tilesCovered
```

Streak caps at 100. Skipping up to 2 rounds keeps the streak.

## Randomness and trust

This is **commit-reveal, not VRF**.

1. Keeper commits `hash(secret)` before the round opens.
2. After close, `winningTile = hash(secret, blockhash(endBlock)) % 25`.
3. Motherlode uses the same reveal with a separate domain: `% 625 == 0`.
4. The QUOTRON jackpot uses a separate commit-reveal draw, not tied to the tile result.
5. If the secret is not revealed within the timeout (default 256 blocks), anyone can void the round: full USDC refund, no emission.

Trust assumption: miners trust that the keeper committed before deploys, and that the future block hash is not known at deploy time. A colluding keeper and block producer can bias the draw. Upgrade path would be a VRF if one is available.

## Permissions

- Owner can set keeper and protocol fee recipient, and change round length between rounds. Adapter replacement is proposed with `setSwapAdapter`, then activated after a two-day delay with `activateSwapAdapter`.
- Protocol fee recipient can claim only the accrued protocol fees: 1% of winning-tile deploys plus 1% of losing-tile deploys.
- Owner and keeper **cannot** withdraw miners' USDC, mined rewards, the reserved reward pool, staked GEM, or staking USDC.

## Run tests

Needs [Foundry](https://getfoundry.sh) and Node 20+.

```bash
forge test
```

Tests cover refunds, fee split accounting, USDC accounting, emission tranches, winning-tile pro-rata rewards, motherlode 1/625 and 80/20, staking slice streaming and unstake, refining, commit-reveal, timeout refund, HKT reward accounting, QUOTRON jackpot fill/draw, GEM name/symbol, and tile miner views. They use mock USDC, mock HKT, mock QUOTRON, a mock swap, and a local GEM token. They do not call mainnet.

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
3. Wait for the round to close and the keeper to reveal.
4. Claim USDC refund, GEM, and HKT from the Rewards panel.
5. Open Stake, stake claimed GEM, and claim streamed USDC yield.

## What is not deployed

- No Ink mainnet or testnet deployment
- No live USDC, HKT, QUOTRON, or DEX calls
- No token launch, mint, buy, or trade
- No autominer
- Contracts are unaudited

## Test-launch package

Ink Sepolia chain id is **763373**. The public RPC placeholder is `https://rpc-gel-sepolia.inkonchain.com`, overridable with `INK_SEPOLIA_RPC_URL`. Copy `.env.example` for those placeholders. Do not commit secrets.

```bash
npm run dry-run:sepolia
INKMINE_ENV=ink-sepolia npm run build:static
```

The frontend is configurable through `frontend/config.json` or `window.INKMINE_CONFIG`. Local mode can use the Anvil miner. Ink Sepolia mode requires an injected wallet and does not embed a private key.

## What still needs approval before a public test launch

The package can be dry-run and statically built. These steps still need explicit approval:

- Broadcast contracts to Ink Sepolia
- Host the static frontend on a public test site
- Publish the Origin draft repository
- Any Ink mainnet deployment, GEM launch, or live USDC/HKT/QUOTRON/swap wiring
- Keeper operations on a public testnet, which need a non-Anvil keeper key

Contracts remain unaudited, and commit-reveal still trusts the keeper and the future block hash.

## Design choices in this v1

- Round opens on the first deploy after a keeper commitment.
- USDC refunds, HKT, and protocol fees use pull claims.
- Winning-tile GEM, motherlode, and HKT rewards are shared pro-rata. USDC refunds stay individual.
- If the winning tile is empty, that round's miner GEM stays in the pool and the HKT USDC slice carries to the next round with winners.
- If nobody is left with unrefined tokens, the last claimer receives the 10% instead of leaving it stuck.
- Buybacks burn by sending purchased GEM to `0xdead`.
- Ticket weights reset onto a new epoch when a jackpot draw opens.
- Voided rounds refund USDC and do not change streaks.
- Settlement and timeout refunds process at most 24 miners per batch. Anyone can continue with `processSettlement()`; another round cannot start during processing. GEM refining waits until all winner credits are posted, preserving one index across the settlement.
- HKT purchases snapshot their round budgets and distribute at most 24 winner credits per call. The cursor never rescans paid history. Fresh budgets remain separate until the current allocation finishes.
- Refining uses high-precision shares. Sub-share dust stays in the mining reserve; the final holder receives the remaining backed balance, leaving no orphaned refinement pool.

## Keeper operations and recovery

The keeper verifies the RPC chain against the deployment, allows only local / Ink Sepolia, and verifies its wallet role before signing. Its loop is serialized. It persists reveal state atomically under `.keeper/<chain>-<mine>.json` **before** committing; keep that directory private and backed up. `KEEPER_STATE_DIR` can place it on a durable volume. The directory is gitignored. Do not run two keepers against the same deployment; a process lock guards the state file.

After restart, matching saved commitments are resumed. Missing round state waits for the timeout and full refund instead of attempting a reveal. The keeper resumes settlement/refund batches, expires overdue jackpot draws, and retries pending buys with a 30-second interval. Do not delete state during an active round.

Frontend refreshes are read-only. Wallet account/network changes invalidate the session; reconnect explicitly. Approvals are for the requested amount, and a claim does not force an unrelated buy transaction.

Static output directories are limited to `dist` and `dist-sepolia`; arbitrary paths and symlink outputs are rejected. `npm run build:static` works directly under Node, including Windows.

See [HARDENING.md](HARDENING.md) for the implementation and validation checklist.
