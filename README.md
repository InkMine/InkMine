# InkMine

Local playable build of a 5×5 fee-return mining game. Product name: **InkMine**. Game token: **Gem**, symbol **GEM**.

The token symbol changed from the earlier working symbol `INKGRID` to `GEM`. Names live in `src/InkGridConfig.sol`. Internal Solidity contract identifiers still use the original `InkGrid*` filenames.

This repository is a **local playable build** plus a **test-launch package** for Ink Sepolia. It does **not** deploy to Ink, launch a token, buy, mint, or trade live assets, or publish a site. See [TEST-LAUNCH.md](TEST-LAUNCH.md).

## What this v1 does

- 25 tiles. One winning tile per round, uniform 1/25, independent of stake.
- About 60 seconds per round, configured as a block count (`roundBlocks`, default 20 locally).
- Deploy native ETH on one or more tiles. One deploy puts the same amount on each selected tile.
- All 25 tiles use the same split rule. On the winning tile, the round GEM reward, motherlode payout, and HKT reward are shared pro-rata by each miner's deploy on that tile.
- ETH settlement is fee-return, not losers-pay-winners. ETH refunds stay per miner.

## Fee waterfall

From every deployed ETH:

1. **1% admin fee** — developer revenue. The recipient can claim this slice only.
2. Remainder is settled by tile:
   - **Winning tile:** miners get **99%** of their deploy on that tile back.
   - **Losing tile:** miners get **89.1%** back. After the 1% admin, 10% of the remainder is protocol fee (**9.9%** of the losing deploy).

The losing-tile protocol fee is split as:

| Slice of losing deploy | Destination |
|---|---|
| 1.0% | Buy HKT for that round's winning-tile miners |
| 1.0% | Buy WIRED for the grand prize vault |
| ~7.9% | Buy back GEM (sent to `0xdead` in this v1) |

There is **no second developer cut** from the protocol fee.

If a buy cannot run in the same settlement, the ETH stays in a pending bucket and anyone can call `executeBuys()` later. Player ETH refunds are never reduced to fund a buy.

## Game token, motherlode, refining

- GEM is minted once. There is no later mint.
- Rewards come from a reserved supply held by the mine. Owner and keeper cannot withdraw that pool.
- Each round pays `remainingRewardPool / 60000` to the winning tile.
- Motherlode receives `roundReward / 5` each round and hits with probability 1/500, paying the accumulated GEM pot to winning-tile miners.
- Mined GEM is unrefined. Claiming charges 10%, redistributed to remaining unrefined balances.

## External assets (documented, mocked locally)

Live Ink **mainnet** addresses, **not used by tests, the local frontend, or the Ink Sepolia package**:

- HKT: `0xcf010BA185Fd6ee6027b141e2C32614D673f8258`
- WIRED: `0xC7d264d906B488ef6660005af5450c979F58006c`

Ink Sepolia uses mock HKT, mock WIRED, and a mock swap. Mainnet spending is not wired.

WIRED is 404-style: 1 WIRED corresponds to 1 NFT, and a normal holder sync can mint NFTs, with a sync limit of 64. The prize vault calls `setSkipNFT(true)` when the token supports it.

Jackpot fills toward 1 WIRED, then one winner takes it, then it starts again. Tickets come only from play and are automatic in v1:

```
weight = deployedAmount * streak + deployedAmount * 25 / tilesCovered
```

Streak caps at 100. Skipping up to 2 rounds keeps the streak.

## Randomness and trust

This is **commit-reveal, not VRF**.

1. Keeper commits `hash(secret)` before the round opens.
2. After close, `winningTile = hash(secret, blockhash(endBlock)) % 25`.
3. Motherlode uses the same reveal with a separate domain: `% 500 == 0`.
4. The WIRED jackpot uses a separate commit-reveal draw, not tied to the tile result.
5. If the secret is not revealed within the timeout (default 256 blocks), anyone can void the round: full ETH refund, no emission.

Trust assumption: miners trust that the keeper committed before deploys, and that the future block hash is not known at deploy time. A colluding keeper and block producer can bias the draw. Upgrade path would be a VRF if one is available.

## Permissions

- Owner can set keeper, admin fee recipient, swap adapter, and round length between rounds.
- Admin fee recipient can claim only the accrued 1% admin fees.
- Owner and keeper **cannot** withdraw miners' ETH, mined rewards, or the reserved reward pool.

## Run tests

Needs [Foundry](https://getfoundry.sh) and Node 20+.

```bash
forge test
```

Tests cover refunds, fee split accounting, emission, winning-tile pro-rata rewards, motherlode, refining, commit-reveal, timeout refund, HKT reward accounting, WIRED jackpot fill/draw, GEM name/symbol, and tile miner views. They use mock HKT, mock WIRED, a mock swap, and a local GEM token. They do not call mainnet.

## Run the frontend locally

```bash
npm install
npm run dev
```

Then open [http://127.0.0.1:8422](http://127.0.0.1:8422).

`npm run dev` starts a local Anvil chain, deploys mocks, starts a local keeper, and serves the frontend. The playable page talks to that local chain. It is not a disconnected mock.

The page auto-connects Anvil account #1 for local testing. Connect can also use an injected wallet on chain 31337. The Anvil key is public and only for this local chain.

A tester can:

1. Connect (automatic on the local page).
2. Select tiles, set ETH per tile, and Deploy.
3. Wait for the round to close and the keeper to reveal.
4. Claim ETH refund, GEM, and HKT from the Rewards panel.

## What is not deployed

- No Ink mainnet or testnet deployment
- No live HKT, WIRED, or DEX calls
- No token launch, mint, buy, or trade
- No autominer, staking, or owner treasury beyond the 1% admin fee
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
- Any Ink mainnet deployment, GEM launch, or live HKT/WIRED/swap wiring
- Keeper operations on a public testnet, which need a non-Anvil keeper key

Contracts remain unaudited, and commit-reveal still trusts the keeper and the future block hash.

## Design choices in this v1

- Round opens on the first deploy after a keeper commitment.
- ETH refunds, HKT, and admin fees use pull claims.
- Winning-tile GEM, motherlode, and HKT rewards are shared pro-rata. ETH refunds stay individual.
- If the winning tile is empty, that round's tile emission stays in the pool and the HKT ETH slice carries to the next round with winners.
- If nobody is left with unrefined tokens, the last claimer receives the 10% instead of leaving it stuck.
- Buybacks burn by sending purchased GEM to `0xdead`.
- Ticket weights reset onto a new epoch when a jackpot draw opens.
- Voided rounds refund ETH and do not change streaks.
