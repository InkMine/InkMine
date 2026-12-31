# Optional Auto-reload card and wallet adapter

The production app does not import this directory. `release.mjs` sets `RELEASE = null`. In that state both entry points hide the dedicated host, install no listeners, contact no RPC and send no wallet requests. The fixture addresses and tests are local only.

## Activation after deployment

Check the reviewed Forge artifacts and deployed factory before compiling a new public build.

1. Check the creation transaction and successful receipt on Ink chain 57073. Match the actual constructor’s mine argument and the exact creation code of `src/reload/ReloadMiner.sol:ReloadMinerFactory`. Check `VERSION() == 1` and `mine()`.
2. Compare both the factory and the mine runtimes against `CANDIDATE`. The factory hash includes the immutable mine address. Validate the current USDC, GEM, HKT, QUOTRON and minimum-per-tile values. Recheck all five deployment addresses against the live site’s own pinned release.
3. Run `node frontend/reload/check-artifacts.mjs` against the reviewed Forge outputs. The runtime template must use the pinned immutable references and hash. Any compiler or contract change requires another review.
4. Once verified, the reviewed production build can replace the null release in `release.mjs` with a frozen copy of `CANDIDATE` plus the verified checksummed `factory` address and its `creationTx` transaction hash. Keep the test and local builds disabled. No URL, runtime config, storage value or caller argument can enable this component.

Bundle `bridge.mjs` and its imports `snapshot.mjs`, `release.mjs`, `index.mjs` and `model.mjs`. Include `reload.css` after the regular styles. Keep the browser tests, fixtures, artifact checker and README out of the website.

## App integration

Use the wallet provider returned by the existing picker. Pass the exact provider from `choice.provider`, including for an embedded wallet. Do not look it up again through a browser global. The adapter owns a tightly scoped EIP-1193 send path for these new contracts. Keep the legacy transaction guard unchanged. Never add the factory or an arbitrary miner to the legacy wallet’s general target list.

The production builder inserts the following integration through `scripts/reload-site.mjs` only when the release is pinned. It checks the creation receipt, deployment bytecode and factory bindings before building. The controller uses the app's existing session and board.

```js
import {connectReload} from "./reload/bridge.mjs";

let reload;
const reloadHost = document.createElement("section");
reloadHost.hidden = true;
document.querySelector(".mine-layout > aside").append(reloadHost);

function attachReload(session, provider) {
  reload?.destroy();
  const version = connectionVersion;
  const current = () => chain === session && connectionVersion === version;
  reload = connectReload(reloadHost, {
    E, account: session.account, injected: provider, isCurrent: current,
    rpc: {send: (method, args) => readRPC(session.deployment).send(method, args)},
    board: () => ({
      tiles: [...selected], perTile: perTile(),
      busy: busy || connecting,
      stale: stale || !state || state.account !== session.account
    }),
    acquire() {
      if (busy || connecting || stale || !current()) throw Error("Wallet unavailable");
      busy = true;
      render();
      return () => {
        busy = false;
        render();
        if (current()) void refreshChain().catch(markFailure);
      };
    },
    notice: toast
  });
}
```

- After the wallet connection succeeds and `connectionVersion` has advanced, call `attachReload(chain, selectedProvider)`. Capture the selected provider in the successful wallet branch. Call `reload?.destroy()` and clear the reference before replacing the session, in `resetSession()` and during teardown.
- Call `void reload?.refresh()` after an accepted mainnet wallet snapshot, including the first one. It coalesces overlapping reads. Use the host’s periodic refresh cycle. No additional interval for RPC calls is needed.
- Call `reload?.sync()` at the end of `render()` to reflect new tile selections, per-tile amounts or a busy/stale host. This is synchronous and does no I/O. Do not disable manual wallet actions just because a reload plan exists.
- Return a synchronous exclusive unlock function from `acquire`. The adapter invokes it once from `finally`. Avoid swallowing a wallet change or aborting the independent wallet picker’s own disconnect handling.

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
