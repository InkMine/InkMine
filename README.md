# InkGrid

Working name for a local v1 of a 5×5 fee-return mining game. Token symbol: **INKGRID**. Names live in `src/InkGridConfig.sol` and `frontend/` so they are easy to change.

This repository is a **local playable build**. It does **not** deploy to Ink, launch a token, or buy, mint, or trade live assets.

## What this v1 does

- 25 tiles. One winning tile per round, uniform 1/25, independent of stake.
- About 60 seconds per round, configured as a block count (`roundBlocks`, default 20 locally).
- Deploy native ETH on one or more tiles. One deploy puts the same amount on each selected tile.
- 10 solo tiles and 15 split tiles, reshuffled each round and visible before deploy.
  - Split: tile reward is pro-rata by ETH on the tile.
  - Solo: one miner on that tile receives the whole tile reward, chance proportional to ETH on that tile.
- ETH settlement is fee-return, not losers-pay-winners.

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
| ~7.9% | Buy back the game token (sent to `0xdead` in this v1) |

There is **no second developer cut** from the protocol fee.

If a buy cannot run in the same settlement, the ETH stays in a pending bucket and anyone can call `executeBuys()` later. Player ETH refunds are never reduced to fund a buy.

## Game token, motherlode, refining

- The game token is minted once. There is no later mint.
- Rewards come from a reserved supply held by the mine. Owner and keeper cannot withdraw that pool.
- Each round pays `remainingRewardPool / 60000` to the winning tile.
- Motherlode receives `roundReward / 5` each round and hits with probability 1/500, paying the accumulated token pot to winning-tile miners.
- Mined tokens are unrefined. Claiming charges 10%, redistributed to remaining unrefined balances.

## External assets (documented, mocked locally)

Live Ink addresses, **not used by tests or the local frontend**:

- HKT: `0xcf010BA185Fd6ee6027b141e2C32614D673f8258`
- WIRED: `0xc7d264d906b488ef6660005af5450c979f58006c`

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

Tests cover refunds, fee split accounting, emission, solo/split, motherlode, refining, commit-reveal, timeout refund, HKT reward accounting, and WIRED jackpot fill/draw. They use mock HKT, mock WIRED, a mock swap, and a local game token. They do not call mainnet.

## Run the frontend locally

```bash
npm install
npm run dev
```

Then open [http://127.0.0.1:8422](http://127.0.0.1:8422).

`npm run dev` starts a local Anvil chain, deploys mocks, starts a local keeper, and serves the frontend. The page can also open in mock mode if the chain is not running:

```bash
python3 -m http.server 8422 --directory frontend
```

The local miner button uses Anvil account #1. That key is public and only for this local chain.

## What is not deployed

- No Ink mainnet or testnet deployment
- No live HKT, WIRED, or DEX calls
- No token launch, mint, buy, or trade
- No autominer, staking, or owner treasury beyond the 1% admin fee
- Contracts are unaudited

## Design choices in this v1

- Round opens on the first deploy after a keeper commitment.
- ETH refunds, HKT, and admin fees use pull claims.
- Solo/split applies to game-token, motherlode, and HKT rewards. ETH refunds stay individual.
- If the winning tile is empty, that round's tile emission stays in the pool and the HKT ETH slice carries to the next round with winners.
- If nobody is left with unrefined tokens, the last claimer receives the 10% instead of leaving it stuck.
- Buybacks burn by sending purchased game tokens to `0xdead`.
- Ticket weights reset onto a new epoch when a jackpot draw opens.
- Voided rounds refund ETH and do not change streaks.
