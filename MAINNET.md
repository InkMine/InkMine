# InkMine on Ink mainnet

The [GEM issue](https://explorer.inkonchain.com/tx/0x5f6e9c4e99c26d49d5577751495b3f41aa1a0fcab49506265fc6c4c036164c4b) used Hookit launch 8. The initial LP is permanently locked. The initial deposit included 10,000 GEM and zero HKT. The displayed price is neither a guaranteed sale price nor a measure of liquidity.

| Role | Address |
| --- | --- |
| keeper | [0xD7F59904C285779A272C10d4557ED3ed74F8599b](https://explorer.inkonchain.com/address/0xD7F59904C285779A272C10d4557ED3ed74F8599b) |
| mine | [0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38](https://explorer.inkonchain.com/address/0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38) |
| autoMiner | [0x448b4B7E286Df04b20088b57083458cE1610385f](https://explorer.inkonchain.com/address/0x448b4B7E286Df04b20088b57083458cE1610385f) |
| adapter | [0x683848727b6CF60adEbF4cf61A4C1E2d4593B569](https://explorer.inkonchain.com/address/0x683848727b6CF60adEbF4cf61A4C1E2d4593B569) |
| vault | [0xd9A4A99ABa6664d71405F893764F678ec297064E](https://explorer.inkonchain.com/address/0xd9A4A99ABa6664d71405F893764F678ec297064E) |
| gem | [0x950001ef0f9CaCD550BE41016f6cD65b26b7C8C8](https://explorer.inkonchain.com/address/0x950001ef0f9CaCD550BE41016f6cD65b26b7C8C8) |

| Ink block | Transaction |
| --- | --- |
| 65245691 | [CREATE PrizeVault](https://explorer.inkonchain.com/tx/0x662ba4458a27a1d5c12185788fcc37c1c52e4077b412b2265d8688823d0b3d42) |
| 65245723 | [CREATE InkV4Adapter](https://explorer.inkonchain.com/tx/0x8bf0c52dbaad06bf70fc86d1dd5ead3906c432a95316ea70dc2334782ef0da7b) |
| 65245754 | [CREATE InkMainnetMine](https://explorer.inkonchain.com/tx/0x91676971f6c905f058d730636ec580b48c2c8cabde7e31f2cdefef4e0ff2a3f6) |
| 65245794 | [bind(address)](https://explorer.inkonchain.com/tx/0x13de594939b9ee337e0a5344cd38103733c3ae9bc238eb7316478a19ffa770f8) |
| 65245894 | [setMine(address)](https://explorer.inkonchain.com/tx/0x86e069e8af13f2ac9fe594d28901e7c5b0163968ad5096589d2a46d590551119) |
| 65246196 | [transfer(address,uint256)](https://explorer.inkonchain.com/tx/0x82f2bcfcf5bb3998c8e04722ddd95eb1375fc0995509d844ba61a03cfea9f343) |
| 65246250 | [syncRewards()](https://explorer.inkonchain.com/tx/0x717683eb2c0f91b28c098dee40c67560e08e76671a1b2449a5a0f76850a187e6) |

The mine began paused. Read the current state on chain before submitting any transaction. Round windows last 60 seconds. If miners entered, settlement or refunds must complete before the next window. The original mine and its AutoMiner have no proxy upgrade path.

## Trading and rewards

USDC buys HKT on Uniswap v4. GEM buybacks use USDC → HKT → GEM. QUOTRON purchases use USDC → native ETH on Uniswap v4 and ETH → QUOTRON on Calamari. The Keeper compares the same order across the latest common block and blocks 60 and 180 earlier. Changes above 3% in either direction can defer a route. It sets a minimum of 99% of the quoted net output with a 120-second expiry. Two RPCs check the same pools. Sustained manipulation, low liquidity, competing orders and fees can still affect execution.

Anyone can trigger eligible purchases with live bounds. The mine retains each failed budget for a future attempt. Settlement, USDC claims and swap execution are separate. The Keeper only submits approved methods. Do not copy a journal between active services or use a second wallet process with the same Keeper.

## Verify locally

Use Node 22 and install the pinned dependencies with `npm ci` in the repository and in `web-auth`. Build the Solidity artifacts with `forge build`. Run the following commands from the root.

```sh
npm run test:js
node --test test/mainnet-site.test.mjs scripts/mainnet-open.test.mjs ops/keeper/production/engine.test.mjs
node ops/keeper/production/build.mjs --test
node scripts/build-mainnet.mjs --input config/ink-mainnet.json
```

The website build reads both Ink endpoints and checks contract code, market, bindings, reserves and roles. The browser wallet, Keeper and website publish steps each require separate operator action. Launch tools use local files outside the source tree. Do not publish wallet files or installer outputs.
