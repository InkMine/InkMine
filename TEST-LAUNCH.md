# InkMine test-launch package

This package is ready for a later Ink Sepolia test launch. It does **not** deploy, broadcast, publish a site, or touch DNS.

Product: **InkMine**. Token: **Gem** / **GEM**. Players deploy mock USDC in this package.

## Networks

| Network | Chain ID | RPC placeholder | Role |
|---|---|---|---|
| Anvil local | 31337 | `http://127.0.0.1:8545` | Current playable stack |
| Ink Sepolia | 763373 | `https://rpc-gel-sepolia.inkonchain.com` or `INK_SEPOLIA_RPC_URL` | Test-launch target after approval |
| Ink mainnet | 57073 | `https://rpc-gel.inkonchain.com` | Documented only. Disabled. |

Official Ink network details: [docs.inkonchain.com/general/network-information](https://docs.inkonchain.com/general/network-information).

## Mocks versus real assets

| Asset | Local | Ink Sepolia package | Ink mainnet |
|---|---|---|---|
| GEM | Local fixed-supply Gem, 1,000,000 supply, 900,000 mining reserve | Test Gem deployed with the mine after approval | Not launched |
| USDC | Mock USDC, 6 decimals | Mock USDC, 6 decimals | No canonical Ink USDC address is documented in this repo |
| HKT | Mock HKT | Mock HKT | `0xcf010BA185Fd6ee6027b141e2C32614D673f8258` unused |
| QUOTRON | Mock QUOTRON | Mock QUOTRON | `0xfe858a0Dd13DB45Cc11E89902B44e139865e2012` unused |
| Swap | Mock swap | Mock swap | No live adapter |

The HKT and QUOTRON addresses in this repo are Ink **mainnet** tokens. This package does not spend mainnet assets.

## Dry-run the testnet deploy script

```bash
npm run dry-run:sepolia
```

That simulates `script/DeployInkSepolia.s.sol` and writes `frontend/deployments/ink-sepolia.plan.json`. It refuses `--broadcast`.

To simulate against the public Ink Sepolia RPC **without broadcasting**:

```bash
INK_SEPOLIA_DRY_RUN_RPC_URL=https://rpc-gel-sepolia.inkonchain.com npm run dry-run:sepolia
```

A real broadcast still needs explicit approval, a funded testnet key, `--broadcast`, and `INK_SEPOLIA_BROADCAST_APPROVED=true`. The deploy script refuses mainnet and refuses an unapproved broadcast. Simulation writes `frontend/deployments/ink-sepolia.plan.json` with `ready: false`. Only an approved Ink Sepolia broadcast writes `frontend/deployments/ink-sepolia.json`. This repository will not do that on its own.

## Static frontend

The frontend reads `frontend/config.json`, or `window.INKMINE_CONFIG` if a host injects it.

```bash
# Local playable static output
npm run build:static

# Ink Sepolia static output, using the undeployed template until a real deployment file exists
INKMINE_ENV=ink-sepolia npm run build:static

python3 -m http.server 8422 --directory dist-sepolia
```

`INKMINE_ENV=ink-sepolia` points the page at chain 763373, disables the Anvil miner key, and asks the tester to connect an injected wallet. Until contracts are deployed, the page stays offline and says the test deployment is not ready.

## What still needs approval

- Broadcast a deployment to Ink Sepolia
- Host the static frontend on a public test site
- Publish the Origin draft repository
- Any mainnet deployment, token launch, or live USDC/HKT/QUOTRON/swap wiring
