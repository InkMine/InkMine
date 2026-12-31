# Keeper 本机回执台账

[台账模块](scripts/keeper-journal.mjs)用于单进程运行的主网候选 Keeper。
它只向公开 RPC 请求链状态，只在指定的本机目录持久化公开字段。
不接触签名材料、签名交易原文或 VPS。检查命令为
`node --test test/keeper-journal.test.mjs`，测试只用临时目录和模拟 RPC。

## 首次建立基线

只在确认地址属于专用 Keeper、没有在途交易或未知提交，并独立核对历史后建立基线。
选择固定的已确认区块，核对区块哈希与该区块的下一笔交易序号。
不要从程序返回值自动填入初值。禁止把公开部署清单当作授权或回执证明。

```js
import {
  initializeKeeperJournal, reconcileKeeperJournal,
  reserveKeeperNonce, bindKeeperHash
} from "./scripts/keeper-journal.mjs";
import {collectInkUpkeep} from "./scripts/ink-upkeep.mjs";

const options = {directory, keeper: deployment.keeper};
await initializeKeeperJournal({ ...options, baseline });
```

- `directory` 指向专用的本机新目录，例如已限制访问的 `.keeper` 下的 `ink`。父目录须存在。首次创建时拒绝覆盖已有目录。
- `baseline` 的 `chainId` 为数字 57073，`keeper` 为校验和格式的公开地址，`block` 和 `nextNonce` 为安全整数，`hash` 为 32 字节区块哈希。独立确认后才能设置 `reviewed: true`。此标记由可信操作方提供，程序无法证明人工审查已经发生。
- 两个节点均须返回相同的基线哈希和序号。程序还核对共同区块、最新区块和待处理交易的三种计数。初始化仅做一次，重启后禁止自动重新初始化。

## 每次启动及每次决策前

```js
const journal = await reconcileKeeperJournal(options);
const result = await collectInkUpkeep({ deployment, journal, proofReady, references });
console.log(result.decision);
```

每次使用新的对账结果。若 `receiptPending` 为真，调度暂停。网络超时、节点分歧、序号有缺口、未知交易、替换交易、区块变化或本机记录不完整都会阻止放行。交易长时间无回执时不会自动重发或释放序号。

未来接入外部签名服务时，先在单写进程中执行 `reserveKeeperNonce({...options, nonce, to})`，再由外部服务处理已经批准的意图。取得确切公开交易哈希后，必须在任何广播前执行 `bindKeeperHash({...options, nonce, txHash})`。这两个方法只做本地登记，均不调用钱包。没有绑定哈希的预留会跨重启保留。发生中断时先从可信签名记录恢复确切哈希，无法确认则保持暂停。禁止猜测哈希或删除记录重试。

## 确认与故障处理

1. 两个 RPC 分别核对交易哈希、链、发送地址、目标、零 ETH 金额、序号以及回执和区块内交易索引。区块必须在先前检查点之后，且共同链头至少再前进两个区块。这个深度是候选值，仍可能发生重组。每次重启都会重查上次检查点。
2. 成功回执和序号一致才推进检查点。状态为 0 的失败回执保持暂停。操作方独立核查失败原因、资金变化和下一步处置后，才能专门调用 `reconcileKeeperJournal({...options, reviewedFailure: {txHash, blockHash}})` 记录已消耗的序号。旧失败哈希不可复用。不要将函数返回的失败字段自动回填。失败不会触发自动重试。
3. 仅在本地文件系统中写入 `keeper-next.json`，刷盘后替换 `keeper-state.json`。若启动时存在未完成的临时文件，停止进程、保存两份原件，并从独立记录核对后恢复。禁止自动删除临时文件。Windows 不执行目录刷盘，断电恢复仍需专项演练。
4. 文件保存最新检查点、最近一笔已处理结果和一笔在途记录。完整历史需另行留存。校验和只能发现意外损坏，无法阻止本机篡改或旧备份回滚。应保护文件权限、独立备份并禁止多个写入者。
5. 当前模块只核对已登记的公开交易身份及包含状态。调用授权、目标白名单、调用数据、费用、交易事件和实际业务结果仍需上游独立检查。整套工具不启动主网交易。
