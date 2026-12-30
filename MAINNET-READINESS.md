# InkMine release rehearsal

**Hold production.** The public app is on [Ink Sepolia](https://inkmine.ink/). No production GEM address, signing key or live swap integration is configured. The fork simulates issuance with a placeholder metadata URI and fresh test identities. Never publish the fork's token, pool or mine addresses.

## Reproduce the checks

Use Node 22, Foundry with Solidity 0.8.28 and the pinned optimizer settings. Run at repository root. No signers are required.

```sh
npm ci
forge build
forge test --no-match-test testFork_ --fuzz-runs 512 --summary
npm run test:js
npm run test:ink-fork
npm run check:ink
npm run check:ink -- --strict
```

The fork test needs an archive RPC for Ink block **65,079,056**. If the public RPC is unavailable, repeat the exact Forge command from package.json with an Ink archive URL. Keep the block and `--isolate`. A historical Quicknet proof matches that block's opening window. For a newer snapshot update the pinned block, timestamps and matching proof together. Never use the fixture's quote floors as operational settings.

The read-only check pins calls to one recent block. It checks chain, code, token metadata, Hookit limits, a hook preview, V4 quotes and a Quicknet proof through creation `eth_call`. Its only RPC methods are chain identification, block and code reads, and calls. No .env file is required. It reports the mine's deployed size and creation hash. Build from clean sources before recording them. A normal exit means the check ran. Strict mode exits 2 while manual release gates remain, or 1 on a failed check. Production stays disabled independently of this report.

## What the fork proves

- Both ETH and HKT market fixtures call Hookit's deployed Open V3 factory, with a 100% single market, tick spacing 60, factory default hook, no dev buy, no additional opening tax, no quote seed and default FDV. These are rehearsal parameters. Reconfirm every one before signing.
- The test uses 1,000,000 GEM, 18 decimals, a 900,000 reserve and a 100,000 pool budget. It reconciles issuance, pool deposits, the factory rounding burn and the exact reserve transfer to the mine. The ETH fixture burned 16 base units, the HKT fixture zero. The allocation address is temporary in the test. Establish a reviewed custody or atomic funding plan before issuance.
- A 25 USDC round exercises all 25 tiles, a real Quicknet proof, winner and loser accounting, pending buys, USDC refund and HKT claim. The 24 USDC on losing tiles allocates 0.96 USDC to buyback, 0.96 USDC to BurnPool and 0.12 USDC to ordinary Stake. The fixture burns GEM claimed by the winner, checks the supply reduction and claims the released Burn USDC after 24 hours. The ordinary Stake allocation stays held. Another test checks two half-QUOTRON deposits followed by payment of one whole token from the vault. Test actors receive simulated balances on the local fork.
- The adapter accepts only USDC from its one bound mine. It uses fixed Uniswap v4 USDC/HKT and HKT/native pools. GEM uses the selected Open pool. QUOTRON uses native ETH on Calamari. Each hop requires full input consumption. The existing mine independently verifies final receipt and exact USDC spend. The adapter rejects unbound calls and arbitrary callbacks. Its creator must bind it once to the intended mine.
- The 500,000 gas limit deferred the real multi-hop route. The candidate uses a finite 1,500,000 **per buy**. A complete batch costs more. During the ETH rehearsal one buy remained pending until the next attempt 30 seconds later. The HKT rehearsal completed in one call. Preserve deferred buys and independent settlement. Measure both paths again with fresh liquidity and cold transactions.

## Fee and launch decisions

The file `config/gem-draft.json` is a proposal. The user-approved hook tax is 300 bps. The split uses 1,667 / 5,000 / 3,333 bps of that tax. As percentages of trade value those are 0.5001% auto-burn, 1.5000% liquidity and 0.9999% creator. The observed 100 bps base fee takes the preview to **400 bps total**. Game protocol fees are separate. Verify who actually receives the hook creator share and the base creator share. Changing a game fee recipient does not redirect Hookit revenue.

The Open factory read 0.0005 ETH for launch and a 5,000 USD default FDV during this rehearsal. The 0.005 ETH registration bond belongs to a separate launchpad registration path. The direct fork launch did not register a launchpad. Re-read these values and estimate gas with the final parameters. Neither FDV nor a setup bond is a gas estimate.

## Conditions before production

1. Confirm the supply, the 90/10 allocation, pair, position lock, opening valuation, quote liquidity, metadata and creator payout. Rework the emission schedule and review the economics if the reserve changes. The Open factory accepted ETH and HKT and rejected USDC as a direct quote at the snapshot. Players still enter with USDC.
2. Rotate all exposed credentials. Use new production identities for issuance and fees, a dedicated keeper, and verified multisig governance. The mine sets owner to the immediate constructor caller. Verify the actual deployment method preserves governance before funding. Never use the test season factory, reset control, mock faucet or test signer in production.
3. Have the candidate adapter, mine, vault, AutoMiner and upstream experimental BLS verifier independently reviewed. Validate all contract addresses, runtime identities, exact permissions, final routes and price impact. Spot prices and sequential quoter calls are informational. Use a size-aware quote policy with independent reference data, expiry, slippage and deviation bounds. Stop quoting rather than accepting stale prices. Set alerts on old pending buys, missed beacons, low keeper balance, RPC disagreement and claim failures.
4. Rehearse all operations using production-like infrastructure. The current keeper refuses mainnet and sets rates only for explicit mocks. The Sepolia RPC fallback handles only public reads and does not forward signed writes. Production needs redundant monitored relayers with coordinated nonce ownership. Verify refunds during service outages, recovery of every pending budget, reservation of user liabilities and draw expiry.
5. Prepare a dedicated production build with no test controls, fixed chain and deployment checks, verified ABI and explorer links. The current GEM footer and Motherlode use mock rates. Connect a verified pool only after issuance. Keep the Sepolia site and prior claims available. Verify the final source hash and published bytecode, including compiler settings and the EIP-170 size check.
6. Require explicit approval for launch, transfers, pool creation and production cutover. After issuance reconcile total mint, LP rounding, reserve funding, vault binding, adapter binding, keeper, fee recipient and ownership before opening entry. On incident, suspend new traffic and quote updates, preserve claims, and finish pending settlement. Retirement permanently closes entry and requires no live round or draw. Adapter replacement has a two-day delay.

## References

- [Ink network details](https://docs.inkonchain.com/general/network-information) and [Circle native USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses)
- [Hookit Workshop](https://www.hookit.fun/workshop), [contract integrations](https://www.hookit.fun/docs/integrations), [Launch SDK 1.0.0](https://www.npmjs.com/package/hookit-launch-sdk/v/1.0.0) and [Open factory](https://explorer.inkonchain.com/address/0x30889B9CFd9AdCDd1aF95EBA34EFce855ED55A97)
- [Uniswap v4 deployments](https://developers.uniswap.org/docs/protocols/v4/deployments) and [Calamari SDK](https://www.npmjs.com/package/@calamari-dex/sdk). The ETH/QUOTRON pool key was checked against its Initialize event on Calamari and exercised on the fork.
