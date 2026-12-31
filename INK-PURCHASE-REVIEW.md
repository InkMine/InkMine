# Keeper 购买交易审批预演

[候选模块](scripts/ink-purchase-review.mjs)仅供主网发行前复核。它只模拟矿场的 `setSwapBounds` 和 `executeBuys`，不接收交易原文、外部决策或自填参考价。没有签名、提交或命令行执行入口。输出始终带有 `readOnly: true`、`executable: false` 和 `fillsVerified: false`。主网状态仍为 `BLOCKED`。

## 受信配置

由运营方独立复核并固定下列字段。策略和测试依赖都不得来自网页、行情响应或任意用户输入。

| 字段 | 要求 |
|---|---|
| `deployment` | [公开部署清单](KEEPER-REHEARSAL.md)，必须含五个部署运行时代码哈希以及已复核的 GEM/HKT 市场 ID 和池 ID |
| `owner`、`feeRecipient` | 已核实的独立治理和收款地址，与清单内的专用 Keeper 分离 |
| `referencePolicy` | [独立报价源](INK-REFERENCE.md)的固定 HTTPS 地址、来源 ID、Ed25519 公钥和独立性复核结果 |
| `maxGasLimit`、`maxFeePerGas`、`maxPriorityFeePerGas` | 每笔 Gas 上限、总费率上限和优先费率上限，后两项按 wei/gas |
| `maxExecutionFeeWei` | L2 执行费上限，另行复核 L1 数据费及其他网络费用 |
| `maxBatchUsdc` | 本次所有已达购买门槛的预算合计上限，单位为 USDC 六位原子单位，含两笔 HKT |

所有上限均使用 BigInt。`directory` 指向专用 Keeper 的[本机回执台账](KEEPER-JOURNAL.md)，必须先独立复核初始基线。对账可推进已经确认的旧记录。购买预演不会预留新 nonce，也不会主动更改链状态。测试接口 `read`、`fetchImpl`、`now` 只用于受控的离线测试。

## 两次独立检查

```js
import {createInkPurchaseReview} from "./scripts/ink-purchase-review.mjs";

const reviewer = createInkPurchaseReview(policy, {directory});
const proposal = await reviewer.simulate({
  gasLimit, maxFeePerGas, maxPriorityFeePerGas, validUntil
});
```

1. 只允许提交上面四个字段，前三项为 BigInt。`validUntil` 是整数 Unix 秒，到期必须还剩超过 5 秒，且不晚于观察时间后 30 秒、有效参考价和相关限价的截止时间。待设置的新限价采用该时刻。过期旧限价只能触发重新定价。
2. 模块自行调用双节点采集器，核对单一部署的角色、余额、队列、两种暂停状态、代码、[购买门槛](BUY-POLICY.md)和交易序号。核价采用当前实际预算和新的随机请求标识，验证独立来源对净到账量的签名。没有报价缺失时才进入整批复核。购买和入场暂停任一生效时都拒绝本模块的预演。单独分配已购 HKT 由现有调度处理。
3. 任一路需要更新限价时，按调度顺序只模拟第一项 `setSwapBounds`。代币和最低到账率来自本次受保护报价。需要多项更新时，每项均须单独核查并重新观察前一项的实际链上结果。只有合格路线的限价全部适用时才模拟 `executeBuys()`。每笔均核对指定 Keeper、固定矿场、零 ETH、Gas、费率及 nonce。
4. 两个 RPC 在同一区块分别模拟真实调用参数并复核区块和 nonce。操作员核查输出的角色、预算、独立参考净到账、本地报价、最低到账、限价、费用上限、方法和参数。保存审核过的 `approvalDigest`，禁止自动把收到的摘要当作批准。
5. 独立批准后，在同一实例内调用 `await reviewer.recheck(approvedDigest)`。仅可复核当前一份候选，每次尝试都会消耗该候选。它重新获取链状态、签名参考价、预算和限价，再次模拟。允许链头推进，须验证原区块仍在同一链上，且原观察不超过 20 秒。价格变化一个原子单位、预算或有效限价变化、轮次计数变化、服务不可用或过期都会要求重做审批。

## 模拟结果的边界

`approvalDigest` 仅将本地审核内容绑定在一起，无法证明操作人的身份。结果仅含意图、参数与摘要。即使二次检查通过，也不会向现有[受限签名模块](INK-SIGNER.md)添加购买权限。生产的签名、广播和成交核对仍须单独实现及审批。

矿场能捕获单路兑换失败并保留相应 USDC。外层调用即使成功返回 `0x`，部分兑换仍可能延期。实盘前还需验证整批路径的共享池影响、各路净到账和实际费用。日后每笔提交均须复核最新状态、交易回执、成功或延期事件和剩余负债。切勿按模拟结果记账。

`node --test test/ink-purchase-review.test.mjs` 使用本地 RPC 样本、临时台账和一次性测试报价源。测试只对合成报价消息生成和验证签名，无真实账户、交易签名、主网访问或广播。
