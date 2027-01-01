# Optional Auto-reload card and wallet adapter

The production app does not import this directory. `release.mjs` sets `RELEASE = null`. In that state both entry points hide the dedicated host, install no listeners, contact no RPC and send no wallet requests. The fixture addresses and tests are local only.

## Activation after deployment

Check the reviewed Forge artifacts and deployed factory before compiling a new public build.

1. Check the creation transaction and successful receipt on Ink chain 57073. Match the actual constructor’s mine argument and the exact creation code of `src/reload/ReloadMiner.sol:ReloadMinerFactory`. Check `VERSION() == 1` and `mine()`.
2. Compare both the factory and the mine runtimes against `CANDIDATE`. The factory hash includes the immutable mine address. Validate the current USDC, GEM, HKT, QUOTRON and minimum-per-tile values. Recheck all five deployment addresses against the live site’s own pinned release.
3. Run `node frontend/reload/check-artifacts.mjs` against the reviewed Forge outputs. The runtime template must use the pinned immutable references and hash. Any compiler or contract change requires another review.
4. Once verified, the reviewed production build can replace the null release in `release.mjs` with a frozen copy of `CANDIDATE` plus the verified checksummed `factory` address and its `creationTx` transaction hash. Keep the test and local builds disabled. No URL, runtime config, storage value or caller argument can enable this component.

Bundle `bridge.mjs` and its imports `snapshot.mjs`, `release.mjs`, `index.mjs` and `model.mjs`. Include `reload.css` after the regular styles. Keep the browser tests, fixtures, artifact checker and README out of the website.

## Using Auto-reload

In **Mine → AutoMiner**, switch on **Auto-reload** before starting a plan. The prepaid budget and button disappear while configuring a reload plan. Switching modes does not send a transaction. If a prepaid plan is already active, the reload switch remains accessible below the tile selector and the prepaid plan continues independently. Its refunds belong to the wallet.

1. Choose tiles and USDC per tile. Select **Create dedicated miner** once per wallet. Review the wallet transaction. Creation costs gas and moves no USDC.
2. Set a limit of 1–1,000 entries including the first. **Fund first entry** fills the shortfall after counting the miner’s idle cash and settled refunds. A larger deposit can fund more entries. **Covered after deposit** excludes unsettled and future refunds.
3. Review the exact deposit, total deployment limit and first round. Confirm the USDC approval if needed and the start transaction. Only a confirmed start enters the first round. The keeper can enter a later round if the miner has enough cash and settled refunds for the full entry.
4. Select **Manage** to pause, resume, top up or stop. **Cover next entry** fills the missing USDC amount and requires a separate top-up confirmation. Stopping returns available funds. After a final settlement, use **Withdraw available USDC** for later refunds. Claim GEM, HKT or QUOTRON and spend this miner’s Power here.

## App integration

The mainnet builder uses `scripts/reload-site.mjs` after verifying a pinned deployment. It mounts the card above the ordinary prepaid setup. Manual deployments, existing plan controls, wallet claims and round settlement stay accessible. The default switch is off. A verified creation keeps the form open, with a separate confirmation for the first deposit.

The adapter receives the exact provider chosen by the wallet picker, including for embedded wallets. Read calls use the host’s existing public RPC failover. An interrupted read leaves the last verified form disabled until fresh data arrives. The existing wallet guard for ordinary deployments never accepts arbitrary miner or factory targets.

Wallet/session changes destroy the old controller. After a successful mainnet wallet snapshot, `refresh()` coalesces overlapping reads. The host calls `sync()` after rendering its ordinary plan to refresh the board selection and busy state without additional RPC calls. The adapter releases the shared wallet lock on success or failure.

## Read and send guarantees

The adapter requests one latest Ink block, then pins all code and state reads to its height. It groups getters using Multicall3. A registered account uses two aggregate calls. It verifies the chain ID, block time, closing hash, two fixed runtimes and registered wallet binding. It compares every embedded immutable word in the miner with the exact owner, mine, factory and asset addresses before validating the masked runtime hash. It independently checks the same bindings through getters. A snapshot must be less than 19 seconds old, and no more than 3 seconds ahead of the local clock.

`connectReload` passes a private submit callback to the panel. Only an explicit review confirmation reaches it. The adapter reconstructs the calldata from the fresh snapshot, the selected board and the reviewed method. All ETH values are zero. It checks wallet account, chain and pinned block immediately before each wallet transaction.

| Target | Allowed action | Wallet USDC |
| --- | --- | --- |
| Factory | `create()` | None |
| Own miner | `start(round, sortedTiles, perTile, rounds, amount)` | Exactly amount, possibly zero |
| Own miner | `topUp(amount)` | Exactly amount |
| Own miner | `pause()`, `resume()`, `stop()`, `withdraw()` | None |
| Own miner | `run(round, revision)` | None |
| Own miner | `claimTokens()`, `claimHkt()`, `claimQuotron()` | None |
| Own miner | `enterDraw(epoch, amount)` | None |

Only a manual deposit can request USDC approval, for exactly the displayed amount and only to the registered miner. The adapter simulates the approval, waits for its receipt, revalidates the plan, wallet, window and exact allowance, then simulates the intended action. A changed review cancels the remaining request. A confirmed approval can remain after cancellation. The UI warns the user to check it.

Each receipt is checked against the chain, submitted hash, transaction sender, value, target, exact input, block hash and transaction index. An unconfirmed hash blocks duplicate sends during the session. Subsequent refreshes can reconcile the receipt but never submit an action automatically. Closing the tab ends that in-memory tracking. The user should check their wallet activity before retrying an uncertain transaction.

## Offline tests

Run from the repository root. The browser test needs Playwright and Chromium. All requests are intercepted locally. The adapter tests use in-memory JSON-RPC and EIP-1193 fixtures without accounts, keys, signatures or broadcasts.

```sh
node --test frontend/reload/model.test.mjs frontend/reload/bridge.test.mjs frontend/reload/panel.browser.mjs
node frontend/reload/check-artifacts.mjs
```
