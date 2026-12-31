# Keeper 离线签名候选

[策略模块](scripts/ink-signer.mjs)只面向 Ink 主网的专用 Keeper。它没有命令行签名入口，不读取环境文件或钱包，不包含私钥和发送交易的方法。默认可预览，签名必须单独接入外部适配器、已初始化的本机[交易日志](scripts/keeper-journal.mjs)与明确批准。当前没有配置真实适配器。

## 允许的操作

| 调度结果 | 合约方法 | 限制 |
| --- | --- | --- |
| `processSettlement` | Mine 的 `processSettlement()` | 已在结算或退款，按合约固定批次处理 |
| `voidRound` | Mine 的 `voidRound()` | 已超过本轮 Quicknet 验证期限 |
| `voidJackpotDraw` | Mine 的 `voidJackpotDraw()` | 已超过抽奖 Quicknet 验证期限 |
| `autoRun` | AutoMiner 的 `run(windowId,3)` | 窗口仍开放，ID 与 `due()` 一致，批量固定为 3 |
| `resolve` | Mine 的 `resolve(proof)` | 当前轮次的 48 字节证明，在有效期内通过两节点的合约调用模拟 |
| `resolveJackpot` | Mine 的 `resolveJackpot(proof)` | 当前抽奖的 48 字节证明，独立核对抽奖信标 |

合约地址与角色来自本地审核过的部署清单。模块重新运行调度，不接受外部指定的任意 calldata、目标、方法、转账金额或 nonce。合约部署、开矿、管理操作、代币授权、改报价和实际购买均不在允许范围内。

## 使用边界

1. 从 `collectInkUpkeep` 取两份同高度公共观察，使用 `reconcileKeeperJournal` 得到同一 Keeper 的最新日志状态。首次启用前，单独核对基线后使用 `initializeKeeperJournal`。同一钱包只允许一个日志写入者，保持日志目录位于受保护的持久存储中。
2. 通过 `createInkSigner(policy, options)` 构造实例。运营方独立固定策略。禁止把外部服务或未审核 JSON 直接作为策略、签名适配器或审批结果。
3. 对无需证明的操作可先使用 `preview(request)` 完全离线查看。所有签名都要求先运行 `await simulate(request)`。这一阶段需要两个公开 RPC。它核对链、固定区块哈希与时间、部署运行时代码、角色、队列、nonce，并对实际调用做 `eth_call`。如果配置了日志目录，它也会复核日志，可能登记已确认的回执。证明由固定部署上的矿场合约验证。仅提供一个信标编号不能通过模拟。
4. 独立审核模拟结果、参数、费用和截止时间。只有明确授权的调用方才可向同一实例传入批准的 `approvalDigest`。该摘要是比对依据，其本身不证明谁授权。切勿把模拟返回值自动当成批准。
5. `await signer.sign(request, approvedDigest)` 在本地核对同一份请求，先持久化 nonce 占用，再调用一次外部签名器。签名返回后按 EIP-1559 解码，恢复 Keeper 地址，逐字节比对完整未签名交易和规范编码。验证成功后先将交易哈希绑定到日志，再返回结果。任何不确定情况都保留占用记录，不自动重签或换 nonce。
6. 对象中只有 `takeSignedTransaction()` 可以在本地有效期内一次性取出签名字节。不要记录、保存或公开返回的原始字节。模块不会广播。若签名器失联、迟到、交付失败或未广播，保留日志并人工核对已签交易的去向。时间流逝无法证明 nonce 可重新使用。

**有效期限于本地批准与交付。** 普通以太坊交易本身没有这里设置的自动失效机制。外部签名器也须拒绝过期请求、限制可签内容、设置超时，并保证签名服务不会自行提交。任何后续提交方都需重新核对最新状态、nonce、费用和审批。

## 输入格式

`policy` 仅有以下字段。地址为公开值，费用和 gas 采用 `bigint`，必须由运营方逐项设定。

| 字段 | 要求 |
| --- | --- |
| `deployment` | 原始公开部署清单，链 ID 为 57073，与 `publicDeployment` 接受的字段一致，包含 5 份经审核的运行时代码哈希 |
| `owner`、`feeRecipient` | 独立于 Keeper 和目标合约的治理及收入地址 |
| `maxGasLimit` | 单笔 gas 数量上限 |
| `maxFeePerGas`、`maxPriorityFeePerGas` | 单位为 wei/gas。优先费不得超过总费率 |
| `maxExecutionFeeWei` | 单笔 L2 执行费上限。工具检查 `gasLimit × maxFeePerGas`。另行核算 L1 数据费及其他网络费用 |

`request` 必须包含 `observations`、`journal`、`gasLimit`、`maxFeePerGas`、`maxPriorityFeePerGas` 和 `validUntil`。三项 gas 和费率参数为 `bigint`，时间为整数 Unix 秒。有效期距本地当前时间须超过 5 秒，且不超过观察时间之后 30 秒。观察最多 20 秒前。AutoMiner 受自身窗口限制，证明操作额外受验证期限限制。仅证明请求可增加 `proof`，结构为 `{beacon, signature}`，分别是正安全整数及带 `0x` 前缀的 48 字节十六进制证明。

`options` 可注入 `directory` 和 `signTransaction(tx, review)`。适配器接收冻结的类型 2 交易字段与复核信息，只返回带签名的交易十六进制字符串。适配器应由独立控制的安全签名服务实现。测试接口 `now` 和 `read` 只能由可信的本地测试程序提供。

```js
import {createInkSigner} from "./scripts/ink-signer.mjs";

async function observeOnly(policy, request) {
  const keeper = createInkSigner(policy);
  return keeper.simulate(request);
}
```

## 离线测试

```sh
node --test test/ink-signer.test.mjs test/keeper-journal.test.mjs
```

[测试](test/ink-signer.test.mjs)使用进程内随机测试 EOA、临时日志目录和模拟 RPC。它覆盖六种方法的编码、错误角色、过期、预检失败、返回签名不一致、nonce 占用和重复交付。测试没有连接真实 Keeper，也没有验证真实 Quicknet 证明或外部签名服务。
