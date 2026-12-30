# Keeper 只读报价与限价复核

[报价工具](scripts/ink-quotes.mjs)不签名、不广播、不读取本机账户。现有 [Keeper](scripts/keeper.mjs) 的主网限制保留。上线还需独立参考数据、部署清单、签署授权、交易模拟、余额和回执监控。

## 快速检查

```sh
node --test test/ink-quotes.test.mjs
node scripts/ink-quotes.mjs
```

命令行示例使用 25 格各投入 1 USDC 时的四笔预算。所有兑换都只调用公开 RPC 的读取方法。退出码 0 表示两笔 HKT 和奖池的示例报价都已返回。退出码 1 表示无法建立可信快照，2 表示样例中的部分报价不可用。GEM 池未创建时没有 GEM 报价。所有示例均返回 `executable: false`。

| 支出 | 示例预算 | 路径 |
|---|---:|---|
| miner | 0.24 USDC | USDC → HKT |
| motherlode | 0.12 USDC | USDC → HKT |
| prize | 0.24 USDC | USDC → 原生 ETH → QUOTRON |
| buyback | 0.96 USDC | USDC → HKT → GEM |

工具检查 [Ink 主网](https://docs.inkonchain.com/general/network-information) 的双 RPC 是否位于 57073，同高度区块哈希、时间及相关返回值是否相同。代码内固定的 [Uniswap v4 Quoter 和 PoolManager](https://developers.uniswap.org/docs/protocols/v4/deployments) 与 [USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses) 必须与最终部署核对。两路 RPC 只是对同一链状态的复核，不能替代独立价格来源。

## 对真实部署进行只读复核

使用 Node 22 或更高版本。以下调用由运维应用在内存中完成。无部署清单时，`collectInkQuotes()` 始终使用 `mode: "example"`，可以传入 `sample` 指定四笔演练金额。各金额都是 BigInt，按 USDC 六位小数的最小单位计。

```js
import {collectInkQuotes, reviewInkQuotes} from "./scripts/ink-quotes.mjs";

const snapshot = await collectInkQuotes({deployment});
const result = reviewInkQuotes(snapshot, references);
```

- `deployment` 包含 `mine`、`adapter`、`vault`、`gem`、`keeper` 五个已复核地址。`hashes` 包含 `mine`、`adapter`、`vault`、`gem` 的实际运行时代码 keccak256。先独立核对包含 immutable 值的部署结果，再记录哈希。不要将当前未核验的 RPC 响应直接填回清单。
- `deployment.market` 包含 `launchId`（正 BigInt）和 `poolId`（32 字节十六进制）。从 Hookit Open 工厂核对市场索引 0 的完整池键、资产排序、Hook、tick spacing 60 以及池 ID。没有可信市场时，仅暂缓 GEM。
- `mode: "observed"` 时，程序从同一高度读取真实待购金额、现有链上限价和到期时间、结算及分配状态，并核对绑定关系。报价按输入全额逐跳模拟，输出单位为目标代币最小单位。多个兑换可能共用同一池，逐跳结果不能保证整批成交。
- `references` 以 `miner`、`motherlode`、`prize`、`buyback` 为键。每条含 `chainId: 57073`、校验和格式 `token`、实际输入 `input` 和对应净到账 `out`（均为 BigInt）、`observedAt`、`validUntil`（整数 Unix 秒）。调用方必须独立验证数据来源、签名、交易规模、税费和时效后，才能标记 `independent: true`、`authenticated: true`。标记由可信集成层提供，本工具不验证来源签名。不能把外部 JSON 的布尔值当成验证通过，不能将当前 Quoter 输出回填成独立参考价。
- 输出按代币分组。没有预算时为 `idle`，证据不全或不可成交时为 `defer`，满足候选条件时为 `review`。后者只供人工核对 `minimumPerUsdc`、`validUntil` 及各笔最低收款。即便有建议，也不提供发送交易的入口。

## 待批准的候选阈值

- 区块最大年龄 20 秒，允许链时钟领先 3 秒，两路链头相差不超过 8 个区块。最终重新读同一高度，哈希发生变化就丢弃。
- 参考净到账量最多 30 秒前观测，有效期最长 60 秒。报价与参考量的相对偏差不超过 2%。建议到期时间取区块时间加 30 秒和各条参考到期时间中的最早值，须剩余超过 5 秒。
- 单笔最低净收款取本地报价的 99.5% 和独立参考量的 98% 中较高者，向上取整。再向上换算为每 1 USDC 的最低收款，按合约取整复算。两笔 HKT 使用同一条链上限价，取较严格者，若无法同时满足则暂缓 HKT。既有更高限价仍有效时不会建议降低。
- 结算及退款期间暂缓报价。已有 HKT 分配未完成时暂缓 HKT 组。单个市场失败不影响其他代币独立复核。报价工具的 `defer` 不会撤销既有链上限价。`unreviewedLive` 列出已暂缓却仍可能成交的代币，须单独处置。
- `executeBuys()` 会处理多条路线。未来集成在拟签署前需要重读预算、核对所有既有限价、重新模拟整个批次并处理共享池价格变化。任何预算、配置或报价变化均应放弃旧建议并复核。不得把示例阈值、历史结果或 `review` 状态直接用于自动签名。
