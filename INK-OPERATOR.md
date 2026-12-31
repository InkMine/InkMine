# 主网 Keeper 接入与验收

当前为候选版本，状态为 **BLOCKED**。已部署的 Ink Sepolia V5 不会获得这些新接口。不要在正式账户运行测试网 Keeper。主网的[单次运行入口](scripts/ink-operator.mjs)只做观察、报价复核、交易模拟和可选告警，不会代签或提交交易。

## 先准备独立的运行环境

- VPS 的只读报告密钥只用于查看监测。由服务器管理员在本机单独授权安装服务。为 Keeper 建立非特权系统账户、受限的持久化目录和单实例锁。将部署清单、角色地址、费率上限、参考价公钥与本地策略交由管理员配置，以只读方式提供给进程。告警密钥与签名权限分离。不要把 Owner、Dev 或 Deployer 私钥部署到 VPS。
- Keeper 使用专用低余额账户。可将交易签名交给已有的独立签名进程，经本机受限通道提供 `signTransaction(tx,review)`。检查返回账户与清单完全一致。若采用新托管签名密钥，先验证得到的地址，再决定用哪个 Keeper 地址部署或更换。用模拟交易验证禁止越权方法、转账、错误链和过高费用。审批方应独立检查交易和费用，禁止直接回传调用方提交的审批摘要。
- 主网实际发行后才可填写地址和运行时代码哈希。核对矿场、GEM、兑换适配器、奖池和 AutoMiner 的源代码、构造参数及绑定，再调用 `npm run check:opening -- --input keeper.json OWNER DEV`。核对 `mine.opening()` 和策略合约 `parent()`，与[本地门槛](config/buy-policy.json)一致。生产进程不应接受公网提供的配置或文件路径。
- 两个 RPC 读取同一区块，校验余额、nonce、队列、报价和区块哈希。单独接入[签名参考价](INK-REFERENCE.md)。服务必须按实际输入量提供扣税费后的净输出，并有可审核的独立估值依据。相同池子的另一台 RPC 仅能复核链上数据。没有可信 GEM 参考价时，暂缓该路线。不要把自己的链上报价回签为独立参考价。

## 单次演练

先根据[签名模块说明](INK-SIGNER.md)和[回执日志说明](KEEPER-REHEARSAL.md)人工核对起始 nonce、未决交易和区块基线。只在全新账户日志首次创建时调用 `initializeKeeperJournal`。此后每次读取同一份持久日志。下例中的参数由受信运行环境注入，不含私钥。

```js
import {reconcileKeeperJournal} from "./scripts/keeper-journal.mjs"
import {createInkSigner} from "./scripts/ink-signer.mjs"
import {observeKeeperCycle} from "./scripts/ink-operator.mjs"

export async function rehearseOnce({policy, directory, referencePolicy, fees, proof, previousState, probe}) {
  const {deployment} = policy
  const journal = await reconcileKeeperJournal({directory, keeper: deployment.keeper})
  const signer = createInkSigner(policy, {directory})
  return observeKeeperCycle({
    deployment, journal, referencePolicy, previousState, probe, signer, fees, proof
  })
}
```

- `fees` 包含 `gasLimit`、`maxFeePerGas`、`maxPriorityFeePerGas` 三个 bigint 和以秒计的 `validUntil`。执行费之外还需估算 L1 数据费。无匹配 Quicknet 证明时省略 `proof`。提供证明时须与当前轮次或奖池的信标一致，使用两个 RPC 对目标合约执行模拟。证明及报价失效后重新采集。
- 返回的 `sample` 是本轮观察，`review` 是可选模拟结果。仅六种维护与结算调用可以进入[签名模块](INK-SIGNER.md)。`setSwapBounds`、`executeBuys` 都只做决策预演。[购买复核模块](INK-PURCHASE-REVIEW.md)已提供交易意图、模拟与重新复核。下步需另行接入独立审批、真实签名和发送服务，对每次交易重新核对余额、完整预算、税费、到期时间及可成交金额。当前合约允许任何人触发有效限价下已达到门槛的购买。不要把 Keeper 暂缓理解为全链禁止购买。
- 每次只审批一笔交易。真实适配器须在签名端自行执行白名单和费用审核。签名后核对返回交易并记录哈希，单独交给经授权的发送服务。停机恢复先核对链上回执，未知状态保留 nonce。任何签名后内部超时都不能撤销已签交易，后续提交需额外控制。首次上线前在隔离环境完成模拟、审批、广播、确认、掉线恢复和重启演练。
- 将 `checkpoint` 原子写入该部署独有的告警状态文件，下一次作为 `previousState` 传入。默认通知关闭。显式提供 `notification` 的 `enabled: true` 和受信 HTTPS 地址才会投递。投递失败保留上次检查点以便重试。只发送固定事件字段，禁止转发整份运行结果。另设服务外的进程存活检查，服务完全离线时不能依赖自身告警。
- 运行 `npm run alerts:demo` 和 `npm run test:js` 做本地检查。真实告警验收需由接收端确认一条异常和一条恢复消息。报价服务失联、两节点不同步、余额不足、冻结回执与停滞结算都需演练。双节点及信标监测仍需覆盖完整运行窗口。签名服务、广播服务、独立报价和生产告警全部通过验收后，再决定是否开启主网挖矿。
