# Keeper scheduling rehearsal

Run `node scripts/keeper-rehearsal.mjs` for four offline examples and
`node --test test/keeper-rehearsal.test.mjs test/ink-quotes.test.mjs test/ink-upkeep.test.mjs`
for the fixtures.
Every result has `readOnly: true` and `executable: false`. Action names describe
the next item for operator review. The script never opens a wallet, loads a
private configuration, requests proofs, signs, constructs or broadcasts a transaction.
The local and Sepolia keeper remains unchanged.

## Collecting public state from Ink

Use `node scripts/ink-upkeep.mjs --input public-manifest.json` after independently
verifying the deployed contracts. The CLI reports both observations, always
keeps the receipt gate closed and exits 2 on hold. Invalid state, wrong code or
an RPC observation failure exits 1. No private file or signing account is needed.

The public JSON has exactly these fields.

| Field | Value |
|---|---|
| `chainId` | 57073 as a number |
| `mine`, `autoMiner`, `adapter`, `vault`, `gem`, `keeper` | Six reviewed addresses |
| `hashes` | An object with `mine`, `autoMiner`, `adapter`, `vault`, `gem` containing the reviewed runtime bytecode hashes, including immutable values |
| `market` (optional) | An object with decimal string `launchId` and 32-byte `poolId` for the verified GEM/HKT market |

For a trusted observer, use the module API and supply the reconciled journal separately.

```js
import {collectInkUpkeep} from "./scripts/ink-upkeep.mjs";
import {createInkReferenceClient} from "./scripts/ink-reference.mjs";

const getReferences = createInkReferenceClient(approvedSource);
const result = await collectInkUpkeep({
  deployment, journal, proofReady, getReferences
});
console.log(result.decision.action, result.alerts);
```

The observer reads two independent responses at the lower of the two recent
heads. It cross-checks the six `upkeep()` fields against queue flags, pending
budgets and active beacon mappings. It also checks the AutoMiner bindings and
current window, 60-second rounds, 256-second reveal timeout and separate roles.
Both nodes must agree on the final hash at that height. Discard the entire run
on rejection. Do not reuse a previous decision.

`journal` must come from a trusted reconciler. It supplies numeric `chainId`
57073, checksummed `keeper`, numeric `nextNonce`, and `receiptPending` set to
false only when every previous submission is accounted for. Without this
confirmation the decision remains `hold`. The pinned, latest and pending counts
must match the journal on both RPC nodes. Quoting uses the same block and checks
nonce again afterwards. Settlement, refunds and pending receipts skip price reads.

The [purchase policy](BUY-POLICY.md) checks GEM at 50 USDC or 30 settled
rounds and QUOTRON at 5 USDC or 10 settled rounds, whichever comes first.
The observer reads the mine's immutable `opening()`, verifies its `parent()`
and compares `purchaseStatus()` on both nodes at the common block. GEM and
QUOTRON each return a threshold in micro-USDC, required settled rounds and
current settled count. The first positive settlement counts. Only a successful
purchase resets that asset. Retries and restarts retain progress. Idle windows
and voided rounds do not count. No historical log scan is needed.

The optional `getReferences({snapshot, deployment})` callback receives only
eligible, locally quoted orders. Unrequested amounts and inputs are zero in
this copy. It takes priority over pre-supplied `references`. Never reuse old
references after an error. The full decision snapshot preserves chain balances.
`alerts` distinguishes `PURCHASE_POLICY_INVALID`, `PURCHASE_POLICY_MISMATCH`, `PURCHASE_STATUS_DISAGREEMENT`,
`PURCHASE_STATUS_UNAVAILABLE`, `LOCAL_QUOTE_UNAVAILABLE_*`,
`REFERENCE_UNAVAILABLE` and `REFERENCE_MISSING_*`. Purchase failures do not
block active settlement or refund reviews.

The returned `observations` are separately decoded. The optional `snapshot`
contains price reads only for the buy queue. The `decision` is an operator aid.
Independent references, proof validation and a persistent receipt journal are
external inputs. Never accept these attestations from a deployment file.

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
- For purchases include the `opening` address and `purchaseStatus` as a
  six-bigint array in both observations and snapshot. Use the same `amounts`, `tokens`, `live` shapes from the
  [quote reader](KEEPER-QUOTES.md) on each node. Supply its observed `snapshot`
  and authenticated independent `references` for the same block. A sample quote
  cannot satisfy this requirement. Allocation without buys requires four zero budgets.

## Purchase timing and recovery

See [GEM and QUOTRON review thresholds](BUY-POLICY.md) for amount and round rules.
Use [the local receipt journal](KEEPER-JOURNAL.md) with an operator-reviewed initial
checkpoint. If that check fails, hold the queue. The CLI has no signer or trusted journal.

## Order of review

1. Continue settlement or refund batches first, even during maintenance. Read fresh
   state after each action. Each observation yields at most one candidate.
2. Review a due mining round and then a due prize draw. A proof can still resolve
   at the exact timeout. Only a later block timestamp permits voiding. A missing
   proof leaves other queues available. Zero beacons create no artificial settlement.
3. Consider a batch of up to three due AutoMiner plans before the deadline.
   Maintenance suppresses new automatic entries. A retired deployment stops normal work.
4. Review outstanding buys and HKT allocation. The contract can try all budgets
   in one call. An unreviewed live floor on an eligible route blocks the combined action, including
   allocation. Missing or expired quotes leave those routes pending. A suggested
   new floor requires another observation before reviewing a purchase.

The rehearsal prioritizes a due prize draw ahead of new AutoMiner work and uses
one action per observation. The existing test keeper can perform multiple actions
per tick. No scheduling loop, transaction sender, durable nonce journal, gas budget
or production signing service is enabled by this rehearsal.
