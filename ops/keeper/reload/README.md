# Auto-reload Keeper candidate

This extension uses the original settlement service, its systemd lock, its Keeper credential and its existing nonce journal. The released Keeper does not contain this code. Players opt in by funding and starting a plan on their own `ReloadMiner` account. The candidate only adds the reviewed factory as a transaction target.

## Offline checks available now

```powershell
node --test ops/keeper/reload/scheduler.test.mjs ops/keeper/reload/upgrade.test.mjs ops/keeper/production/engine.test.mjs
node ops/keeper/reload/build.mjs --dry-run
```

These checks use public fixtures and an in-memory build. The dry bundle has no active factory configuration and rejects service, preflight and activation commands. No release directory, journal, credential, wallet operation or network connection is needed.

## Future release after deployment and independent review

1. Verify the deployed `ReloadMinerFactory` source, constructor, factory version, creation code and runtime hash using the receipt and chain explorer. Confirm the account implementation and mine bindings. Prepare a public `../../outputs/InkMine-Mainnet/reload.json` beside the original `deployment.json` with exactly these fields.

| Field | Required value |
| --- | --- |
| `chainId` | Numeric `57073` |
| `mine` | `0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38` |
| `factory` | Actual checksummed deployed factory address |
| `factoryHash` | `0xd5489d2aa915716b2ba46f690bcf1bced10e0189857452c29740d11a2ff76b38` |
| `reviewed` | Boolean `true` following independent verification |

2. Run `node ops/keeper/reload/build.mjs --release` locally. It checks the original manifest digest, reviewed source revision, both RPCs, five core runtime hashes, Keeper, Owner and fee roles, factory runtime, version and mine binding. Mismatch prevents a release. The separate release folder contains the new runner, public reload manifest, upgrade script and checksum list. Keep the complete package ID and local files for rollback.
3. Test the new release on an isolated fork with the same runtime and dummy accounts before service activation. Check actual batch results, gas costs, the primary settlement path and the service heartbeat. Never copy the live Keeper credential or production journal into the fork.
4. For the reviewed release use local interactive PowerShell. Supply the real server IPv4 address, SSH port and release ID. Confirm the SSH fingerprint out of band. The transfer uses a previously verified ED25519 host key.

```powershell
$parameters = @{
  ServerAddress = '<server IPv4>'
  Port = <port>
  PackageId = '<64 digit release ID>'
}
.\ops\keeper\reload\Upgrade-Vps.ps1 @parameters -Mode upgrade -CheckOnly
.\ops\keeper\reload\Upgrade-Vps.ps1 @parameters -Mode upgrade
```

5. The first command checks only the local files. The second requires `UPGRADE` in the local terminal before uploading exactly four public files. The server independently verifies the package and original unit, binary and manifest checksums. It checks both public RPCs before requesting `upgrade` at the remote terminal. No wallet key is requested. Choose a quiet maintenance window and allow outstanding receipts to confirm first.
6. The switch stops the original service and exclusively locks its existing `service.lock`. An unfinished journal write, pending reservation, nonce discrepancy, mismatched code, or altered checkpoint blocks the switch. A backup of the original runner is kept in `/opt/inkmine-settlement/runner-before-reload.cjs`. The journal and credential stay in place. The installer atomically replaces only the executable and authorizes the pinned manifest. No new unit or timer is created.
7. Confirm a fresh heartbeat from `/var/lib/inkmine-settlement/health.json`, the expected `reloadFactory`, `reloadEnabled` set to true and an advancing primary queue. Check `journalctl -u inkmine-settlement -n 20 --no-pager`. Review the first opt-in player's events and compare actual execution costs against the local fork.

## Disable and rollback

Create the root-owned marker `/etc/inkmine-settlement/disable-reload` to disable further reload work. The service checks authorization at the start of each cycle and again immediately before reserving a reload nonce. An in-flight transaction may still land. Original settlement and purchase work continues. Removing this marker requires the installed authorization manifest to match the compiled pin and a fresh dual-RPC factory check before reload resumes.

To restore the previous executable, run `.\ops\keeper\reload\Upgrade-Vps.ps1 @parameters -Mode rollback` with the same release ID and authorize both prompts. Rollback checks the original backup, transaction journal and both RPC nonce observations. It does not depend on the factory still being healthy. It keeps on-chain accounts, existing subscriptions and pending claims intact. Players can still use the account contract directly.

A failure before handoff attempts to restore the previous runner under the service lock. After possible handoff the installer never rolls back an uncertain transaction. A failed upgrade heartbeat disables further reload work. Check the service and journal before a manual rollback. Never delete, restore an older copy of, or reinitialize the nonce journal.

## Runtime integration

`compose.mjs` verifies the existing production service source hash before wrapping it in memory and removes the bootstrap CLI paths. `bridge.mjs` uses the root-controlled authorization manifest and performs a fresh factory check at startup and after opt-out. It passes the original foreground context to `createReloadTick`. Any unavailable or rejected authorization leaves primary work running. The queue code verifies contract runtime and identities again on each sampled block. No alternate signer, RPC credentials, raw transaction inputs or HTTP control endpoint are introduced.

## Scheduling and limits

* Settlement, refunds, Quicknet draws, timeouts, existing AutoMiner plans and ambiguous receipts have priority. If a newly due task interrupts review, the scheduler discards the proposal and checks primary work again. A purchase opportunity takes precedence on the next eligible tick after a reload attempt.
* At most 12 active positions are scanned from a rotating cursor per pass. At most three distinct accounts enter a batch. The scheduler checks registration, factory and owner mappings, all token and mine bindings, plan terms, remaining rounds, deadline and revision. Each account has a distinct immutable owner, so the reviewed factory creation code and two-way registration bind the identity.
* An unavailable account is skipped. The first dual-RPC simulation returns a success mask. Only successful entries go to the second independently pinned simulation. A changed window, revision, account, runtime, insufficient gas reserve, nonce mismatch or inconsistent simulation prevents the proposed batch from being handed to the signer. Read-only work has an 11-second timeout. Empty queues are checked again after 10 seconds.
* The only additional method is `runBatch(uint256,address[],uint256[])` with zero ETH value. No player amount, beneficiary or tile selection enters Keeper calldata. The miner's `due()` includes existing credit and settled USDC refunds. Its `run()` claims those refunds and funds one full entry atomically. The Keeper cannot increase a player's deposit or withdraw to a different account.
* The service checks both RPCs' pinned and latest base fees before each simulation and once more before reserving a nonce. A base fee above 0.199 gwei plus the 0.001 gwei priority fee would exceed the 0.2 gwei cap. The service reports `FEE_CAP` for that condition and `FEE_DATA` for missing or inconsistent fees. Both leave the nonce free for the next cycle.
* The overall execution cap is 14 million gas or 0.0028 ETH. A three-account batch uses at most 12.25 million gas or 0.00245 ETH. Two full settlement fees remain reserved, so that batch requires a balance of at least 0.00805 ETH. Variable L1 data fees are additional. Throughput depends on RPC latency, queue length, block inclusion, budget and competing settlement work. Execution in every window is not guaranteed.
* A successful transaction receipt can still contain no played accounts if player state changed during inclusion. Count actual `Played` and `BatchPlayed` events. The report's `attempts` is the submitted batch size. `RELOAD_SIGNING_UNCERTAIN` and `RELOAD_SUBMISSION_UNCERTAIN` require the same journal review as any other Keeper transaction. Do not reset its nonce or bypass pending-receipt checks.
