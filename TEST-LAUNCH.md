# InkMine test-launch package

The [test site](https://inkmine.ink) runs on Ink Sepolia with mock assets. Broadcasting requires local signing credentials. Keep these out of the public site.

## Resetting a test season

The V5 season registry is [0x4764e33CE85d9C1fCDA46b145Aa591fA1bDD40b6](https://explorer-sepolia.inkonchain.com/address/0x4764e33CE85d9C1fCDA46b145Aa591fA1bDD40b6). The first mine is [0xE782312324F74e278F06A15DC1163c6CD66CE76C](https://explorer-sepolia.inkonchain.com/address/0xE782312324F74e278F06A15DC1163c6CD66CE76C).

Season 1 opened at block 69645969. The [Burn pool](https://explorer-sepolia.inkonchain.com/address/0x720a23760ce43B09c08c4dFd561515b29Bad6586) burns [test GEM](https://explorer-sepolia.inkonchain.com/address/0xc5029fC428A4a81918BA49f6d50D8cBdC43E0e71) directly. Confirm `useBurnSink() == false`. Approve the pool only for a burn, and the mine only for ordinary staking. The [Stake screen](https://inkmine.ink/#stake) tracks each USDC stream separately. [Mine](https://inkmine.ink/#mine) shows Refine APR under unrefined GEM. APR uses the last 24 hours or all available time if shorter. Active tabs update the sample every 30 minutes. The first valid sample needs a positive duration and a nonzero pool.

### Maintenance and test history

With the registry operator connected, choose **Pause** in the footer and confirm the maintenance transaction. Use **Resume** to reopen. No accumulated positions are reset. Active rounds and draws keep their original deadlines, and unused AutoMiner funds are refundable even during maintenance. New entries, top-ups, staking and burning are blocked. Leave the keeper running to settle existing obligations.

The V5 simulated exchange starts with 100,000 GEM at one GEM per USDC, 10,000,000 mock QUOTRON and 100,000,000 mock HKT. Live prices have no role in test settlement. For an unattended keeper, start only one process per signer. Before broadcasting another test deployment using that signer, confirm it has no active entries or unsettled obligations, then stop its previous keeper to prevent nonce conflicts.

The [V4 mine](https://explorer-sepolia.inkonchain.com/address/0x19F70265Ae48d2C473F29ADF876f318f12e23d40) still holds its own positions. V4 funds never migrate automatically. Its fixed-rate mock swap ran short of QUOTRON and GEM inventory. Queued purchases are separate from the settled refunds, Stake and Burn claims. An idle window without deposits does not need settlement or an Explore row.

### Reset

Connect the registry operator wallet. Choose **Reset test** next to **Test history** in the footer, confirm the dialog and sign on Ink Sepolia. This starts new contracts for everyone and costs test ETH. The transaction checks the expected season. Active rounds, prize draws, queued purchases and allocations must finish first. Previously credited rewards and stakes stay on the old contracts. Use **Test history** to claim or unstake. Power and burn positions do not transfer. [V1](https://inkmine.ink/?season=v1#mine), [V2](https://inkmine.ink/?season=v2-1#mine), [V3](https://inkmine.ink/?season=v3-1#mine) and [V4](https://inkmine.ink/?season=v4-1#mine) remain independent. After a reset, use Stop & refund in the archived season to retrieve any unspent AutoMiner budget.

Each V5 season has 60-second entry windows and its own AutoMiner. The initial [AutoMiner](https://explorer-sepolia.inkonchain.com/address/0xcc1Ec776e85b8A0E0F65918d4A350b0869322591) accepts mock USDC only. The keeper pays test gas for automated batches. Check the current mine's `autoMiner()` address after every reset.

For the current mine, read `mines(season())` from the registry. The site and relayer follow it automatically. Do not rerun the deployment script to reset.

Product: **InkMine**. Token: **Gem** / **GEM**. Players deploy mock USDC in this package.

## Networks

| Network | Chain ID | RPC placeholder | Role |
|---|---|---|---|
| Anvil local | 31337 | `http://127.0.0.1:8545` | Current playable stack |
| Ink Sepolia | 763373 | `https://rpc-gel-sepolia.inkonchain.com` or `INK_SEPOLIA_RPC_URL` | Active V5 test deployment |
| Ink mainnet | 57073 | `https://rpc-gel.inkonchain.com` | Documented only. Disabled. |

Official Ink network details: [docs.inkonchain.com/general/network-information](https://docs.inkonchain.com/general/network-information).

## Mocks versus real assets

| Asset | Local | Ink Sepolia package | Ink mainnet |
|---|---|---|---|
| GEM | Local burnable Gem, 1,000,000 supply, 900,000 mining reserve | Burnable test GEM with 1,000,000 initial supply | Not launched |
| USDC | Mock USDC, 6 decimals | Mock USDC, 6 decimals | No canonical Ink USDC address is documented in this repo |
| HKT | Mock HKT | Mock HKT | `0xcf010BA185Fd6ee6027b141e2C32614D673f8258` unused |
| QUOTRON | Mock QUOTRON | Mock QUOTRON | `0xfe858a0Dd13DB45Cc11E89902B44e139865e2012` unused |
| Swap | Mock swap | Mock swap | No live adapter |

The HKT and QUOTRON addresses in this repo are Ink **mainnet** tokens. This package does not spend mainnet assets.

## Ink Sepolia workflow

Use Node 22+, Foundry and Solidity 0.8.28. Run `npm ci` and `npm run setup:email` before building, verifying or deploying the test site. The second command installs the isolated Privy build dependencies. In this checkout the Windows launcher also detects the sibling validation-tools directory. Keep the local .env file out of version control. Use a dedicated test-only account funded with [Ink Sepolia ETH](https://docs.inkonchain.com/tools/faucets).

1. Copy .env.example to .env if it does not already exist. Set INK_SEPOLIA_RPC_URL (HTTPS) and INK_SEPOLIA_DEPLOYER_KEY locally. A separate KEEPER_KEY can be set for a second funded test account. ADMIN is the protocol fee recipient. The deployer operates the registry, which owns the mine. Never paste secret values into a chat or a web form.
2. Run `npm run check:sepolia`. This checks chain 763373, balances and Quicknet reachability, then simulates on the RPC fork. Confirm sufficient funds for the estimate. No broadcast.
3. For an approved test launch only, temporarily set INK_SEPOLIA_BROADCAST_APPROVED=true and run `npm run deploy:sepolia`. Clear the flag immediately afterward. Check deployment receipts before retrying any interrupted run. Do not redeploy a partially broadcast stack.
4. The Foundry script only writes an unready plan. After confirmation the launcher validates the live contracts, vault, swap inventory, reward reserve and a real Quicknet proof before generating frontend/deployments/ink-sepolia-v5.json and dist-sepolia. Use `npm run verify:sepolia` to repeat that step with the original plan, Foundry receipts and an RPC that serves the launch block. Never overwrite it with another simulation before verification.
5. Run `npm run keeper:sepolia` on a persistent host. Publish only dist-sepolia. No key or private RPC endpoint belongs in the public site. Each test wallet can claim 100 mock USDC once and needs separate test ETH for gas.

The public relay and Explore verification use the drand Quicknet HTTP API. Anyone can submit a proof. Test the manual button, timeout refunds, split Power entries and staking before inviting players. There is no mainnet path.

## Local simulation

With local Anvil on 31337 and Foundry on PATH, `npm run dry-run:sepolia` simulates the script without broadcasting. Use a fresh local checkout so a public deployment plan is never overwritten. Run `npm run test:js` and `forge test` for the automated checks.

## Porkbun Static Hosting for inkmine.ink

The release branch is [porkbun-sepolia](https://github.com/biskitslover/InkMine/tree/porkbun-sepolia). Its root holds the built site. The initial preview is read-only with no deployed mine. Keep the source checkout on fix/launch-hardening-ui.

1. Sign in on Porkbun yourself with a fresh password and two-factor authentication. Save a backup of any existing site before enabling sync.
2. In Domain Management, open Static Hosting for inkmine.ink and choose GitHub Connect. Grant access only to biskitslover/InkMine and select porkbun-sepolia. Check the branch before saving. [Porkbun instructions](https://kb.porkbun.com/article/145-how-to-connect-static-hosting-to-github).
3. Run `npm run preview:porkbun` in a Git checkout to build a local tree. It never publishes. After deploying and checking the contracts, use `npm run publish:sepolia` to verify the plan on chain, build the static site, and push a fast-forward commit to that branch. Git needs access to this repository. No Porkbun password is needed by the script.
4. Confirm the public config points to chain 763373. Compare the mine and verifier addresses against the deployment receipts. Smoke-test Quicknet, the faucet and wallet connection with test-only funds. The Keeper runs on a separate machine.

Use a fresh testnet-only signer. Never reuse a key disclosed in chat, a local Anvil account, or a production fee wallet. The site uses only public addresses and the official public RPC. Configure private RPC credentials and the deployer only on a trusted host. [Ink network settings](https://docs.inkonchain.com/general/network-information) and [Foundry deployment guide](https://docs.inkonchain.com/build/tutorials/deploying-a-smart-contract/foundry).
