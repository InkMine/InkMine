# InkMine 异常处置手册

仅供项目负责人在本机演练 Ink 主网候选版本。双击同目录 [index.html](index.html)，选择场景和条件查看处理顺序。页面没有网络连接、钱包、签名、任意目标输入或可执行交易。不要把本目录上传到生产站。实际部署先核对网络、版本、合约代码和角色，不能直接把以下操作套用到 Sepolia 历史矿场。

## 先确认影响范围

1. 确认链 ID 为 57073，交叉核对两个独立 RPC 在同一高度的区块哈希、时间和矿场代码。核对矿场 `owner()`、`keeper()`、`opening()` 和控制器 `parent()`。信息冲突时停止自动提交。
2. 保存受影响的轮次、抽奖期、区块、公开交易回执、队列和最后一次正常观测时间。不记录私钥、助记词、访问令牌或 RPC 密钥。
3. 选择恢复成本最低、能覆盖问题的措施。页面下线或停掉 Keeper 不能代替链上暂停。实际变更须由相应角色在独立可信环境复核并执行，事后再读状态核实。

| 现象 | 处理建议 | 如何验收 |
| --- | --- | --- |
| 新投入应暂停 | Owner 核对矿场 `setPaused(true)` | `paused()` 为真。原轮次和抽奖截止时间不变，已有抽奖继续，暂停时不开新抽奖 |
| 报价或兑换异常 | Owner 核对 `setPurchasesPaused(true)`，故障同时影响投入时分别处理两个开关 | `purchasesPaused()` 为真，三个 `quoteValidUntil` 均为零。已买 HKT 仍可分发 |
| 矿轮或抽奖无结果 | 先看 `upkeep()`、`roundOpen`、`jackpotDrawOpen` 和批次状态 | 按下表核对正确的信标、处理阶段及最终事件 |
| 生效的适配器不符 | 暂停购买，核对代码、绑定关系和待生效提案 | 核实实际生效地址、授权、报价及新实现的发行池 |
| 管理权限异常 | 核对已生效 Owner、待接受人、提名期限及异常提案 | 交接以矿场 `owner()` 和事件为准。无有效提名且原签名能力完全丧失时没有链上找回入口 |

## Keeper、RPC 和未确认交易

保留单写入实例与本地回执检查点。核对两个节点的最新及待处理 nonce、原交易是否已入块、区块归属、回执状态和 Keeper 的 ETH 余额。仅凭 nonce 增加不能证明交易成功。不要盲目重发或删除检查点。固定 Quicknet 样本探针只验证样本传输，不保证当前信标可用。

出现异常先恢复只读观测，再检查临近截止的轮次与抽奖。若要更换 Keeper，由 Owner 核对矿场 `setKeeper`，新地址不得为零地址、Owner 或协议收款地址。确认旧限价失效、新账户控制权、余额与回执日志基线，再由新 Keeper 重新核价。

## 轮次、开奖和退款

空窗按 60 秒推进，跳过无人投入的展示编号是正常现象。有人参与时，时间达到 `closesAt` 或区块达到 `endBlock` 即停止投入。抽奖开始后投入期为 60 秒。空闲暂停会取消原展示窗口，恢复后重新计时。

使用链上时间与指定信标。Quicknet 发布时间 `T = 1692803367 + (信标号 − 1) × 3`。信标号 0 表示没有对应的证明需求。不得用其他轮次的证明替代。以下公开调用均由调用者自行支付 Gas。

| 条件 | 矿轮 | QUOTRON 抽奖 |
| --- | --- | --- |
| 时间早于 T | 等待对应证明 | 等待对应证明 |
| T 至 T + 256 秒，含两端 | 正确证明可用于 `resolve` | 正确证明可用于 `resolveJackpot` |
| 从 T + 257 秒起 | 尚未进入处理时可 `voidRound` | 已开启的抽奖可 `voidJackpotDraw` |
| 正在结算或退款 | 核对 `processSettlement()`，不要重新开奖或作废 | 根据抽奖自身的信标独立判断 |

矿工、赢家与退款处理各阶段的单批上限为 24 个条目。检查 `settlementCursor`、`MinerSettled` 和 `MinerReward`。赢家阶段使用内部游标，矿工游标停住不代表整轮停滞。以 `RoundSettled`、`RoundVoided`、`JackpotPaid` 或 `JackpotDrawVoided` 确认对应结果。作废矿轮退回原投入，分批记入 `usdcClaimable` 后由玩家领取。作废抽奖的 Power 通过 `availablePower` 恢复可用。

## 购买故障和适配器

- 从 `mine.opening()` 找到控制器，核对 `purchaseStatus()`。默认 GEM 预算达到 50 USDC 或累计 30 个有效结算轮，QUOTRON 达到 5 USDC 或 10 轮。含产生预算的首轮，排除作废和空窗。实际阈值可调整，HKT 不受这两个累计门槛限制。
- 保留待购预算，分开核对矿工 HKT、Motherlode HKT、QUOTRON 和 GEM 回购。检查净到账、费用、池深与报价期限。任意调用者在非结算及非退款时可推进 `executeBuys()`。成功回执可能同时包含 `BuyDeferred`，须逐笔核对。已购未分发的 HKT 可继续分配。
- 购买暂停时无法设置新限价。恢复后 Keeper 依据独立核价检查 `setSwapBounds`，每 1 USDC 最小输出须为正，有效期晚于当前链上时间且最长 30 分钟。切换购买开关、更换 Keeper、激活适配器及 Owner 交接会清除三种旧限价的有效期。旧的数值字段仍可能保留。
- 更换前核实新适配器代码和池键，候选实现由创建者一次性 `bind` 到矿场。Owner 核对 `setSwapAdapter` 后等待 2 天。提名并不禁用旧适配器，重新提名重新计时。生效前可用 `cancelSwapAdapter()` 取消。链上时间达到 `adapterReadyAt` 后才可 `activateSwapAdapter()`。核对旧授权归零、新绑定及报价失效。更换回原版本也须重新提名和等待。

## Owner 更换和遗失

现任 Owner 在 `opening` 控制器核对 `nominateOwner`。候选地址不得为零、原 Owner、Keeper、协议收款人、矿场或控制器。检查 `pendingOwner` 和 `ownerDeadline`。现任 Owner 可在控制器取消提名 `cancelOwnerTransfer()`。提名后 7 天内由被提名人在**矿场**核对 `acceptOwnership()`。恰好到截止时间仍可接受，逾期后需要重新提名。接受时重新校验候选资格，随后取消尚未生效的适配器提案并使旧限价失效。

原 Owner 遗失时先检查其自身的备份恢复能力及有无有效提名。无有效提名且控制权无法恢复时，协议没有代为找回权限。单独评估是否需要新部署，持续提供旧合约存量领取信息。无法控制原 Owner 时不得声称链上已暂停，也不能承诺强制迁移资产。

## 玩家权益与恢复条件

暂停入场后，新增投入、AutoMiner 新建及充值、质押、销毁、抽奖投入和捐赠均受阻。已有领取仍须符合余额及具体阶段要求。

| 权益 | 可行操作 |
| --- | --- |
| 已入账 USDC、HKT | 分别核对 `claimUsdc`、`claimHkt` |
| GEM | `settling` 时等结算完成再 `claimTokens`。候选版只对未精炼本金扣 10% |
| 质押和销毁 | `unstake`、`claimStakingRewards` 以及 `BurnPool.claim`。销毁的本金不能返还 |
| AutoMiner | `stop()` 按剩余轮数乘每轮成本退回未执行 USDC，已参与的轮次照常处理 |

恢复入场前复核 `rewardPool + gemReleased` 至少 90,000 GEM、金库与适配器双向绑定、GEM 地址和角色分离。必要时核对 `setPaused(false)`，购买开关独立恢复。**永久退休不可撤销**。主网候选须先暂停入场，确认没有开放矿轮或已开启抽奖。另行核实未开奖的 Power、奖池、买入预算、预付计划和存量权益，未妥善处理前不要退休。退休不会自动清算或迁移资产。

## 复核与演练

依据 [矿场](../../src/InkGridMine.sol)、[主网候选及控制器](../../src/candidate/InkMainnetMine.sol)、[适配器](../../src/candidate/InkV4Adapter.sol)、[AutoMiner](../../src/AutoMiner.sol)、[BurnPool](../../src/BurnPool.sol) 和 [PrizeVault](../../src/PrizeVault.sol)。在仓库根目录运行 `node --test test/incident-guide.test.mjs`。测试核对场景切换和源码中的重要边界，无法证明线上部署已包含这些接口。
