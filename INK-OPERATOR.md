# 主网 Keeper 接入与验收

当前为候选版本，状态为 **BLOCKED**。已部署的 Ink Sepolia V5 不会获得这些新接口。不要在正式账户运行测试网 Keeper。主网的[单次运行入口](scripts/ink-operator.mjs)只做观察、报价复核、交易模拟和可选告警，不会代签或提交交易。

## 发行前可实施的步骤

按 [Debian 常驻服务](ops/keeper/README.md) 构建和验收只读监测。先核对共同区块与 Quicknet，再开通 [Telegram 告警](INK-TELEGRAM.md) 并完成 [独立报价源预检](INK-REFERENCE-SETUP.md)。主网合约和市场尚未产生时只能检查已有资产的兑换路径。这里的只读服务不签名，也没有加载私钥的入口。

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

## 隔离执行进程

[单次执行接口](scripts/ink-execution.mjs) 与观察服务分开部署。初始化 `createInkExecution(policy, {directory, read, approve, signTransaction, submit})` 时传入已审核的策略、绝对路径的持久日志目录和可信读取函数。审批、签名或提交适配器缺任一项时只模拟。当前未配置真实适配器。

1. 每次启动先 `await execution.reconcile()`。未决状态停止推进。每个账户只有一个写日志的进程，宿主需自行保证跨进程互斥。
2. 只将上面单次演练生成且已核对的维护请求传给 `await execution.execute(request)`。执行接口自己核对日志和模拟结果。允许动作沿用 [六项白名单](INK-SIGNER.md)，排除价格设置和购买。
3. 受信审批端按独立策略验证目标、方法、轮次、金额、时限及总费用，返回对应摘要。不要用直接回传请求内摘要的函数充当审批。签名前再次模拟。提交端必须核对原始签名交易及审批内容，限制一次提交，返回同一公开交易哈希。签名、审批和提交适配器都应在超时后禁止迟到的动作。
4. `simulated` 和 `declined` 没有授权执行。`pending` 只说明取得对应哈希。`hold` 需要复核，特别是签名或提交后超时，此时不要自动重发、跳过 nonce 或重置日志。仅在两台节点一致确认后对账推进。

## V1 维护边界

当前候选保留固定逻辑。Owner 可以暂停新入场、单独暂停购买、更换 Keeper、通过延时流程更换适配器，以及在合约规定范围内调整购买策略。暂停入场仍保留已有轮次截止时间。核心逻辑问题应按 [应急手册](ops/incident-guide/) 分类处理。可执行的结算和提款路径应保持开放。失效的核心逻辑无法靠界面或管理员指令修改。

若要改变这个边界，另开版本，明确代理管理员、独立审查、延时与退出窗口，重做初始化、子合约父地址绑定和存储布局测试。上线前核对迁移方式和资金归属。保留旧版提款渠道，不能假设新合约可以搬走旧版资产。参考 [OpenZeppelin 升级合约初始化与存储限制](https://docs.openzeppelin.com/upgrades-plugins/writing-upgradeable)。
