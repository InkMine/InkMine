# Keeper 本地告警

[告警脚本](scripts/ink-alerts.mjs) 只接收上游观察结果，默认不访问任何服务，不读取环境、密钥或账本。它不调度交易，也不能解除交易限制。

```sh
node scripts/ink-alerts.mjs --demo
node --test test/ink-alerts.test.mjs
node scripts/ink-alerts.mjs --stdin < sample.json
```

前两条用合成样本演练，测试网络请求全部由桩函数替代。第三条适用于支持输入重定向的终端，PowerShell 可用 `Get-Content -Raw sample.json | node scripts/ink-alerts.mjs --stdin`。输入是单个 JSON 对象，含 `sample` 与上轮输出的 `state`，首次可省略状态。命令行不支持投递。退出码 0 表示本次检查正常，2 有活跃告警，1 输入错误。

对主网候选，采集器同时读取 `purchasesPaused`、`paused`、`ownerDeadline` 和 `adapterReadyAt`。交易暂停时抑制预期的购买延迟提示。入场暂停、交易暂停和适配器提案单独告警，Owner 提名按严重事件处理。过期未清除的提名仍会提示复核，直到撤销或成功交接。告警模块无解除暂停的权限。详见[应急演练](ops/incident-guide/README.md)。

## 集成

```js
import {evaluateInkAlerts} from "./scripts/ink-alerts.mjs";
const result = evaluateInkAlerts({
  ...upkeep,
  balanceWei,
  receipt,
  progress,
  probe
}, previousState, {now: Math.floor(Date.now()/1000)});
```

- `upkeep` 使用 `collectInkUpkeep()` 的只读报告，含 `observations` 与 `decision`。采集报错时仍按时调用并传入空对象触发 RPC 异常。每个部署单独保留 `result.state`，按采集顺序交给下一次调用。进程退出期间需要独立的存活监测。
- `balanceWei` 使用 Keeper 余额的十进制字符串或 bigint。可设置 `minBalanceWei`，默认示例阈值为 0.001 ETH，实际应按运营预算设置。缺失时会报告未知，不会清除已有的低余额告警。
- `receipt` 由可信的回执检查映射为 `none`、`pending`、`confirmed`、`failed` 或 `unknown`。跳过检查不能清除已知失败。回执失败经人工处理并确认后，配合 nonce 已对账的状态传入 `confirmed` 或 `none`。正常待确认超过 `receiptSeconds` 默认 60 秒时告警。
- `progress` 可传入 `{cursor,total}`，记录当前任务的已处理数和总量。结算或退款持续 20 秒后提示，游标连续 90 秒不前进时升级。游标缺失时提示进度未知，无法据此判断资金状态。其他工作缺少游标时参考已确认的 nonce，无法保证实际完成。
- `probe` 是可选的 `ops/probe.mjs --report` 汇总。首次接入后持续检查最后一次采样时间，区分最新失败、窗口缺测和历史退化。探针检查固定的 Quicknet 样本，实时轮次依赖链上观察。
- `now` 和所有时长均按秒。默认 `staleSeconds=20`、`probeSeconds=900`、`stallSeconds=90`、`quoteSeconds=120`、`reminderSeconds=900`。报价延期不包括明确处于正常累计窗口的空闲任务。双节点分歧或采样失效时保留未确认恢复的告警。

## 投递边界

`result.status` 为 `ok`、`warning` 或 `critical`。查看 `active` 获取活跃代码，`events` 仅在首次触发、到达提醒间隔或观察到恢复时包含 `opened`、`reminder` 或 `recovered`。调用方负责按部署持久化状态和失败事件队列。相同事件可按代码、事件类型及发生时间去重。

只有运营方另行批准并配置可信接收端后，才使用 `sendInkAlerts(result.events, {enabled:true, url})`。只允许 HTTPS，禁止重定向，超时 5 秒。返回 `{sent,status}`。仅发送固定服务名、链 ID 及白名单事件的代码、级别、类型和时间，忽略原始节点错误、地址、金额、哈希与额外字段。请勿把接收端网址保存在仓库、日志或采样对象中。
