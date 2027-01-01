# InkMine settlement Keeper on Ink mainnet

This is a separate service from the read-only observer. It spends Keeper ETH and submits mainnet transactions when a reviewed queue is due. It has no action to open mining, transfer assets, approve tokens, replace fees or administer the mine.

## Before starting

* Check the five deployed addresses and code hashes against independently verified receipts. Use the real `deployment.json` with the strict `publicDeployment` schema. Never package a simulated or predicted deployment. Fund the full 90,000 GEM reserve and leave the initial pause in place through the first heartbeat.
* Use a clean, patched Debian 12 host. Rotate exposed SSH passwords, check login history and verify the ED25519 fingerprint through the provider's console. If host integrity is uncertain, rebuild before adding the Keeper. The helper requires a matching SSH known-hosts entry.
* Provide a supported, patched Node.js runtime at `/usr/bin/node` compatible with Node 18.20 or newer. Ensure systemd 252, systemd-creds, OpenSSH, util-linux, CA certificates, accurate UTC, HTTPS access to both Ink RPCs and drand mirrors, and adequate ETH on the designated Keeper.
* Use the dedicated Keeper account only. No external wallet activity, second operator, unfinished transactions or unexplained history on this account. Reconcile the exact next nonce and review it independently. The service will stop signing on uncertainty.
* Never transfer the Deployer, Owner or Dev keys. The VPS is trusted with the Keeper alone. Host-key encryption protects a copied credential file in isolation. Root, a compromised service, or a complete host image with the host key can expose it. See the [Debian systemd credential documentation](https://manpages.debian.org/bookworm/systemd/systemd-creds.1.en.html).

## Local build and operator authorization

From the checked-out repository root, run these commands locally.

```powershell
node --test ops/keeper/production/engine.test.mjs
node ops/keeper/production/build.mjs --test
node ops/keeper/production/verify.mjs
node ops/keeper/production/verify.mjs --sample
node ops/keeper/production/build.mjs
```

The verifier checks the paused and funded deployment and reads Quicknet. The sample uses hypothetical USDC inputs of 1 and 0.25 for HKT, 5 for QUOTRON and 50 for GEM. These local checks have no signing or submission step.

The last command reads only the public launch manifest at `../../outputs/InkMine-Mainnet/deployment.json` as deployment input. The resulting release directory is named after the first 16 hexadecimal digits of its package ID. Copy the full 64-digit ID from a trusted build. For a local PowerShell session use the following helper with the server IP and port. It checks local digests, sends only the four public release files and checksum list, then verifies them on the server before launching setup.

```powershell
.\ops\keeper\production\Install-Vps.ps1 -ServerAddress <IPv4> -Port <port> -PackageId <64-digit-sha256>
```

Alternatively upload those five files into a fresh private directory owned by root, open an interactive trusted root SSH session, enter that directory, and verify the package against the independently obtained package ID.

```bash
echo '<64-digit-sha256>  SHA256SUMS' | sha256sum --check - && sha256sum --check --strict SHA256SUMS && bash install.sh
```

1. Confirm the displayed contracts, market, code hashes, chain, Keeper, block and next nonce. Type `REVIEWED` only after the baseline agrees with the independent review.
2. Read the gas, transaction and pool-quote scope. Type `START` to authorize this mainnet Keeper. For settlement-only operation create the pause marker described below before authorizing.
3. Enter the Keeper key only at the remote systemd hidden password prompt for `0xD7F59904C285779A272C10d4557ED3ed74F8599b`. The input is handed directly to systemd-creds. Keep it out of chat, command history, environment files and uploads. The service checks the derived address before doing work.
4. Confirm a recent paused idle heartbeat, correct nonce, sufficient gas and the intended `purchasesEnabled` value. Check recurring healthy reads and the separate observer and alert channel. Enabling the service leaves the mine paused. Opening mining is a separate Owner action.

### Recovering an interrupted first installation

The original launch used Gelato and QuickNode. The replacement keeps Gelato as the sole broadcast destination and uses [PublicNode](https://ink.publicnode.com/) for the second read. Both providers must agree. Credentials and the reviewed nonce journal remain on the VPS.

For the original interrupted installation, run the updated launcher and authorize `RESUME`. Only an inactive, uncredentialed Keeper with an unused reviewed checkpoint can enter the `SWITCH` step. The helper verifies the old package and replacement endpoints, reconstructs a pinned build with only the secondary hostname changed, and checks it against both providers before an atomic replacement. It keeps the original archive. If the independent read-only probe matches the original digest, it updates that probe as well. An unrecognized probe is left intact. Reports containing samples from the earlier pair show a degraded window until those samples age out. Check the most recent provider names and fresh samples separately.

The RPC-only build retains the original minifier output. Its checksum differs from a fresh source build. The recovery helper pins both variants. A failed probe or any disagreement between nodes is reason to investigate before opening. Do not point both provider slots at one RPC or clear the journal to force a pass.

Use the original installer parameters with `-CheckOnly` to check the local package without contacting the host. If `REVIEWED` succeeded but the first paused check failed **before** credential entry, use `-Resume`. This path is pinned to the original launch package. It checks the previous files, an unused checkpoint, the reviewed nonce, and both RPCs. It will not replace a running or enabled service or a saved credential. Do not delete or rewrite the journal.

The optional `SYNC` prompt starts the installed time service on Debian. If the default servers fail, the helper tries [Cloudflare time](https://developers.cloudflare.com/time-services/ntp/usage/) through a temporary systemd-timesyncd configuration under `/run`. Use `RETRY` to recheck without changing the clock. The helper checks for an active synchronized service and two successive RPC readings within the permitted clock range. RPC errors and nonce changes do not trigger clock changes. A timeout before SSH authentication leaves the remote setup unchanged.

If a connection drops, check whether the service started. For an active or enabled installation the recovery helper checks health in read-only mode. This specific launch expects purchases enabled, a paused mine at round zero and two recent idle heartbeats with advancing blocks and timestamps. The nonce must still match the approved baseline. The check is unsuitable after opening or for a settlement-only deployment. If a saved credential exists but the service is disabled and stopped, inspect service status separately. Never rerun the original upload over that installation.

## Runtime policy

The service uses two fixed Ink endpoints, a single non-overlapping process, five pinned runtime hashes, fixed role addresses, zero ETH value, bounded EIP-1559 fees and a single persistent nonce journal. It accepts matching Quicknet signatures from at least two mirrors. Simulating the exact contract call on both RPCs exercises the deployed verifier. It handles proof-based round and jackpot resolution, settlement and refund batches, timeout recovery and AutoMiner batches of three. Those queues have priority over pool purchases.

The execution gas ceiling is 14 million gas at 0.2 gwei per gas including a priority fee of up to 0.001 gwei. Each transaction can consume up to 0.0028 ETH in execution fees plus L1 data charges. This is a per-call limit. Review cumulative costs and maintain a limited Keeper balance. The low-balance indicator is set below 0.0084 ETH, three maximum execution fees.

Before simulation and again before reserving a nonce, both nodes must provide usable block fees. FEE_CAP means the observed base fee plus the priority fee exceeds the budget. FEE_DATA means the fee data could not be validated. The service retries these conditions without signing or reserving a nonce. Investigate repeated holds before the 256-second proof window expires. An expired round can only be voided for a refund. Check the journal and receipts separately for any existing signed request.

The reader groups simple public views through [Multicall3 on Ink](https://github.com/mds1/multicall3/blob/main/deployments.json), checks its runtime hash on each sampled block and retains the submitted caller for each raw transaction simulation. It budgets 14 RPC methods per provider per 1.12 seconds and retries a throttled read once. The purchase review stops after 14 seconds and defers within 25 seconds of a pending draw or settlement beacon. A late read cannot invoke a signing callback.

The optional pool path can submit `setSwapBounds` and `executeBuys` only after two reviews of the current state and successful RPC simulations. It evaluates full eligible budgets and reserves gas for settlement. Batches of at least 250 USDC set a large-purchase flag in the local journal. The mine cannot split a leg into smaller purchases. GEM uses the USDC to HKT to GEM route and the 50 USDC or 30 settled round trigger. QUOTRON uses the USDC to ETH to QUOTRON route and the 5 USDC or 10 settled round trigger. HKT for miners and Motherlode has two separate inputs and one token floor. An active distribution can continue while its miner buy is deferred. A changed on-chain purchase policy blocks this path until the local checks are reviewed and updated.

Direct pool pricing can be manipulated. Two RPCs agree on a pool state but do not provide independent economic validation. The transaction checks a quoted minimum output. Quotes are estimates and available liquidity can move. Floor updates can remain active for up to 120 seconds. The mine accepts `executeBuys` from anyone and can internally defer individual legs. The local large-purchase flag does not limit on-chain execution. Confirm actual purchase events and any budgets that remain pending. A successful receipt alone does not establish a fill.

## Maintenance and recovery

For a local pause of future price and purchase work, create the root-controlled marker. The next cycle will continue settlement. Already active floors remain subject to their on-chain expiration and previously submitted transactions can still land. For a protocol-wide purchase pause use the separate Owner control.

```bash
touch /etc/inkmine-settlement/settle-only
systemctl status inkmine-settlement --no-pager
journalctl -u inkmine-settlement -n 20 --no-pager
cat /var/lib/inkmine-settlement/health.json
```

Remove that exact marker to resume the direct price path. To stop all signing during maintenance, pause new entries on-chain, allow queued settlements to finish, then run `systemctl stop inkmine-settlement`. To resume an existing installation use `systemctl start inkmine-settlement`. Preserve the journal, configuration, installed release and encrypted credential. The existing observer is independent of this service.

A persistent `CHECKPOINT`, signing failure, timeout or handoff uncertainty requires review. Stop the service, inspect the public journal file under `/var/lib/inkmine-settlement/journal/keeper-state.json`, both nodes, the transaction hash, canonical block and nonce history. Never clear a reservation, recreate the journal or reuse a nonce just because a timeout elapsed. Confirmed successful receipts require at least two further blocks. A verified failed receipt can advance only after an operator has independently checked its hash and block hash and resolved the original failure. With the service stopped use the following command.

```bash
runuser -u inkmine-settlement -- /usr/bin/flock -n -F /var/lib/inkmine-settlement/service.lock /usr/bin/node /opt/inkmine-settlement/runner.cjs --acknowledge-revert <txHash> <blockHash>
```

The optional independent-source comparison is read-only. To use it, independently review an HTTPS price service and its Ed25519 verification key. Install a root-owned, group-readable `/etc/inkmine-settlement/reference.json` containing only `endpoint`, `sourceId`, base64 SPKI `publicKey` and `independenceReviewed` set to true. With the service stopped use the same locked command with `--review` in place of the failed-receipt arguments. A missing or invalid source prevents this separate comparison. It does not silently switch the direct pricing policy.
