# Contributing to InkMine

InkMine runs on Ink Sepolia with test assets. Start with the [game rules](README.md) and the [test environments](TEST-LAUNCH.md). If a report involves funds, account access, private data or another security concern, follow [SECURITY.md](SECURITY.md) before opening an issue or pull request.

## Run the local checks

Use Node.js 22 or newer, npm and [Foundry](https://getfoundry.sh/). The Solidity compiler and optimizer settings are in [foundry.toml](foundry.toml). The repository includes Forge Standard Library.

From a fresh checkout, run these commands at the repository root. They require no funded wallet, deployment credentials or Privy account.

```sh
npm ci
forge build
forge test
npm run test:js
```

The default contract tests use local fixtures. Fork-only cases can be skipped on the local chain. If you change contracts, run `forge build --sizes` and check both runtime and deployment size. When the mine's public interface changes, regenerate the tracked browser ABI and review the diff.

```sh
forge inspect InkGridMine abi --json > frontend/abi/InkGridMine.json
```

## Check the browser

For layout and navigation checks, build the local site and serve the generated directory on loopback. This preview needs Python 3. A playable board also needs the local chain.

```sh
npm run build:static
python3 -m http.server 8422 --bind 127.0.0.1 --directory dist
```

For a playable session, use the [local development instructions](README.md#run-the-frontend-locally) in an isolated environment. The development script starts or reuses the RPC on port 8545, deploys mocks, and restarts matching keeper and web server processes. Use a dedicated Anvil instance on chain 31337 and disposable local accounts. Keep this environment separate from any running operator services.

The email wallet build has its own [lockfile](web-auth/package-lock.json). See [PRIVY.md](PRIVY.md) for the optional setup. Test account changes, cancellation and disconnects with simulated providers. Public deployment and publishing are separate operator tasks.

## Submit a change

- Describe the behavior you observed, what you expected and the smallest reproducible example. For game results, include the release, season and round when available.
- Add a regression test for behavioral changes. For accounting changes, state units, rounding, who receives each payment and how old seasons are affected. Include a claim or refund case where applicable.
- For UI changes, check a narrow screen and a desktop viewport. Include redacted screenshots when useful. Keep read-only views usable without a wallet.
- List the commands you ran and any skipped checks. Flag changes to contract interfaces, deployments or historical data. Update the relevant documentation in the same pull request.
- Review the staged diff. Keep credentials, personal data, local deployments, broadcast logs and generated site directories out of the submission.

Contribute only material you have the right to share under the applicable terms. Original project code uses the [MIT License](LICENSE). Preserve upstream notices and record new dependencies, fonts and artwork in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
