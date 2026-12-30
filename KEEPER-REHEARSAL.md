# Keeper scheduling rehearsal

Run `node scripts/keeper-rehearsal.mjs` for four offline examples and
`node --test test/keeper-rehearsal.test.mjs test/ink-quotes.test.mjs` for the fixtures.
Every result has `readOnly: true` and `executable: false`. Action names describe
the next item for operator review. The script never opens a wallet, loads a
private configuration, requests proofs, signs, constructs or broadcasts a transaction.
The local and Sepolia keeper remains unchanged.

## Public input

Call `rehearseKeeper([first, second], { now, proofReady, snapshot, references })`
from a read-only observer. The example runner uses synthetic values. Production
observation still requires two independently queried RPC nodes, verified deployment
addresses and a reconciled submission record. The function compares supplied records
and cannot establish their provenance.

Each observation uses the following normalized fields. The fixture builder in
[test/keeper-rehearsal.test.mjs](test/keeper-rehearsal.test.mjs) shows the complete shape.

- `chainId` is 57073. Use a common block number, hash and Unix timestamp
  in `block`, `hash`, `timestamp`. Include public `mine`, `keeper`, `adapter` addresses.
  Use safe JS numbers for block height, time and nonce. Recheck the block hash at
  both nodes after reading state. Heads over 20 seconds old or over 3 seconds ahead stop review.
- `upkeep` is a plain array from `InkGridMine.upkeep()` with timestamp, mine beacon,
  prize beacon as bigint and processing, buys, allocating as boolean. Include
  `paused`, `retired`, bigint `revealTimeout` and the bigint pair `autoDue`
  from `AutoMiner.due()`.
- Include `latestNonce`, `pendingNonce` for the designated keeper and
  `receiptPending`. Set the last field to false only after reconciling all
  in-flight and uncertain submissions, including across process restarts.
  An unknown outcome, a nonce gap or any disagreement stops the entire rehearsal.
- `proofReady` defaults to an empty list. Supply exact numeric Quicknet rounds
  only after checking the associated proof independently. The fixtures model that
  signal without verifying signatures. `now` defaults to the local Unix clock.
- For purchases use the same `amounts`, `tokens`, `live` shapes from the
  [quote reader](KEEPER-QUOTES.md) on each node. Supply its observed `snapshot`
  and authenticated independent `references` for the same block. A sample quote
  cannot satisfy this requirement. Allocation without buys requires four zero budgets.

## Order of review

1. Continue settlement or refund batches first, even during maintenance. Read fresh
   state after each action. Each observation yields at most one candidate.
2. Review a due mining round and then a due prize draw. A proof can still resolve
   at the exact timeout. Only a later block timestamp permits voiding. A missing
   proof leaves other queues available. Zero beacons create no artificial settlement.
3. Consider a batch of up to three due AutoMiner plans before the deadline.
   Maintenance suppresses new automatic entries. A retired deployment stops normal work.
4. Review outstanding buys and HKT allocation. The contract can try all budgets
   in one call. An unreviewed live floor blocks the combined action, including
   allocation. Missing or expired quotes leave those routes pending. A suggested
   new floor requires another observation before reviewing a purchase.

The rehearsal prioritizes a due prize draw ahead of new AutoMiner work and uses
one action per observation. The existing test keeper can perform multiple actions
per tick. No scheduling loop, transaction sender, durable nonce journal, gas budget
or production signing service is enabled by this rehearsal.
