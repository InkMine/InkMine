// Fixed scenarios for the Ink candidate only. No addresses, credentials, requests, or transactions.
(function () {
  "use strict";
  const timeline={round:60,reveal:256,adapter:172800,owner:604800,batch:24,quote:1800};
  const common=[
    "先核对 Ink 主网 57073、已审定矿场、当前 owner() 和部署版本。若地址或字节码不一致，停止操作。",
    "用两个独立 RPC 对齐相同高度的区块哈希和时间。保存轮次、抽奖期、异常状态和公开回执，不记录密钥。",
    "以下方法名仅供核对。涉及链上变更须另行复核目标、权限和模拟结果，再由对应角色在可信环境签名。"
  ];
  const subjects=[
    {
      title:"暂停与恢复",label:"轮次维护",status:"新投入需要停止",role:"Owner",
      inspect:["分别核对 paused()、purchasesPaused()、retired()，再读 currentWindow()、roundOpen() 和 jackpotDrawOpen()。",
        "有玩家的轮次按原 closesAt 或 endBlock 先到者封盘。空窗按 60 秒推进，展示编号跳过空窗不代表漏结算。"],
      action:["需要阻止新投入时，Owner 在矿场核对 setPaused(true)。重复设置相同值会回退。若兑换也有问题，需单独核对 setPurchasesPaused(true)。",
        "继续处理已有轮次及已开启的抽奖。暂停不会重置截止时间，也不会自动退款。空闲时暂停会取消原展示窗口。",
        "恢复前核实 rewardPool + gemReleased 至少为 90,000 GEM，金库与适配器已绑定本矿场，GEM 与各角色匹配。排除故障后才考虑 setPaused(false)。"],
      players:"暂停期间不能投入、开新计划、充值、质押、销毁、投入 Power 或捐赠。已入场记录继续有效，存量领取和退出权见对应章节。",
      finish:"确认 paused() 已按预期改变，空闲时恢复后的新窗口截止时间有效。若已有轮次仍在进行，其原截止时间保持不变。单独检查兑换状态。",
      variants:[["仅暂停入场","paused = true","新投入停止。兑换与有效限价仍可能继续，已有抽奖继续，新抽奖不会开启。"],
        ["仅暂停购买","purchasesPaused = true","新投入仍可能发生。新购买和设置限价被阻止，已购 HKT 仍可分发。"],
        ["两项均暂停","两种暂停均生效","维持开奖、结算、退款与存量领取。两项开关需分别核实与恢复。"]]
    },
    {
      title:"RPC 与 Keeper",label:"观测故障",status:"停止自动提交",role:"运维 / Owner",
      inspect:["核对 chainId、两端同高度哈希、最新时间、矿场代码、keeper()、ETH 余额和告警最近采样时间。监测探针仅检查固定 Quicknet 样本。",
        "对齐已确认、最新与待处理 nonce，检查本地检查点、未决交易哈希和两端回执。只读巡检未接可信回执日志时可能主动进入 hold。"],
      action:["暂停自动签名和重复提交，保留检查点。不要仅凭 nonce 增加判断交易成功，也不要通过删除日志解除阻塞。",
        "先恢复只读观察，核对原回执、对应区块与足够确认。出现失败回执时先复核原因。使用独立健康链路跟踪即将超时的轮次。",
        "若需更换 Keeper，由 Owner 在矿场核对 setKeeper。新地址须非零，且不同于 Owner 和协议收款地址。重建监测与回执基线，刷新三种代币的限价。"],
      players:"RPC 异常不代表链上暂停。确认原交易状态前不要重复投入。链上允许任意调用者提交正确证明或推进批次，调用者自付 Gas。",
      finish:"双节点重新一致、回执可追溯、无未解释 nonce 差异，Keeper 能读到正确队列且只运行一个写入实例。",
      variants:[["哈希不一致","停止写入","在两端同一高度复核哈希和矿场状态。不要从冲突读数计算新限价。"],
        ["回执未知","保持待确认","优先确认原交易及其所在区块，切换进程或重启前保留未决状态。"],
        ["Keeper 失控","优先隔离购买","Owner 评估暂停购买和更换 Keeper。停掉本地进程无法阻止其他地址调用公开入口。"]]
    },
    {
      title:"drand 超时",label:"开奖判断",status:"使用指定信标",role:"任何调用者",
      inspect:["从 upkeep() 分别读取矿场和抽奖信标。0 表示当前无对应证明需求。若正在结算或退款，转到批次处理。",
        "Quicknet 发布时间 T = 1692803367 + 3 × (信标号 − 1)。以链上区块时间判断，不能从界面归零时起算。主网候选的 revealTimeout 为 256 秒。"],
      action:["从可用镜像核对同一信标号和证明。禁止改用最新信标或自选随机值。实际校验由合约完成。",
        "在有效窗口内按对象核对 resolve(proof) 或 resolveJackpot(proof)。过期后才能核对 voidRound() 或 voidJackpotDraw()。",
        "处于 settling 或 refunding 时继续 processSettlement()，不能重新开奖或把已进入结算的轮次改为作废。"],
      players:"作废矿轮的原投入按批记入 usdcClaimable，需另行 claimUsdc()。抽奖作废后该期 Power 通过 availablePower() 恢复可用，不是 USDC 退款。",
      finish:"检查 RoundSettled 或 RoundVoided，以及 JackpotPaid 或 JackpotDrawVoided。交易提交时间不能替代实际入块时间。",
      variants:[["T − 1 秒","尚未发布","等待指定信标，不能开奖或作废。"],["T","可以提交证明","有效窗口开始。需匹配当前轮次或抽奖期。"],
        ["T + 256 秒","仍可提交证明","这是最后一个可接受时间戳。此时作废仍会回退。"],
        ["T + 257 秒","仅允许超时处置","确认尚未开始结算。矿轮走 voidRound，已开启抽奖走 voidJackpotDraw。"]]
    },
    {
      title:"结算或退款停滞",label:"队列",status:"先识别处理阶段",role:"任何调用者",
      inspect:["对比 roundOpen、settling、refunding、settlementCursor、roundMinerCount 与上次确认记录。读取实际参与轮次，排除空窗。",
        "普通结算存在矿工和赢家两个阶段。矿工游标不变时检查 MinerReward 和结算完成事件。赢家游标是内部字段，不能仅凭矿工游标认定停滞。"],
      action:["确认原交易回执后，若 settling 或 refunding 为真，按批核对 processSettlement()。每个阶段单批上限为 24 个条目，调用次数由实际人数和阶段决定。",
        "确认当前轮结束后再恢复依赖结算的购买。若相同批次持续回退，停止重复尝试，记录区块和公开回执供复核。"],
      players:"已记入的 USDC、HKT 可单独领取。settling 时需等普通结算完成才能领取 GEM。未完成的退款记账不代表资金已转入钱包。",
      finish:"确认 roundOpen、settling、refunding 均已退出对应处理阶段并有最终事件。若发现新轮，按旧轮 ID 核对结果。",
      variants:[["普通结算","settling = true","核对 MinerSettled、MinerReward 与 RoundSettled。此时 claimTokens 会回退。"],
        ["退款中","refunding = true","检查 settlementCursor 和 usdcClaimable。退款期间不允许 executeBuys。"],
        ["尚未证明","未进入批次","若轮次仍然开放，检查封盘时间与信标。此时 processSettlement 不会替代证明。"]]
    },
    {
      title:"报价与兑换故障",label:"购买队列",status:"保留待购预算",role:"Owner / Keeper",
      inspect:["检查 purchasesPaused、三个 quoteValidUntil、各 pending 预算、BuyDeferred、hktAllocationPending。分别核对矿工 HKT、Motherlode HKT、QUOTRON 与 GEM 回购。",
        "从 mine.opening() 对应控制器读取 purchaseStatus()。默认 GEM 为 50 USDC 或 30 个有效结算轮，QUOTRON 为 5 USDC 或 10 轮。首个预算轮计入，空窗和作废轮不计。以实际配置为准。"],
      action:["异常时由 Owner 核对 setPurchasesPaused(true)。停止新的兑换和设置限价，不影响矿轮和已购 HKT 的后续分发。入场暂停不会自动停买。",
        "核对实际净到账、手续费、精度与池子。未确认前保留待购 USDC。不要通过降低保护限价强行成交。若 HKT 与 GEM 池深度不足，继续等待。",
        "恢复购买后，由 Keeper 按独立报价核对 setSwapBounds。每 1 USDC 最小输出为正，期限须晚于当前链上时间且最多 30 分钟。任何人可在非结算、非退款期间调用 executeBuys。"],
      players:"兑换延期时，未完成的 HKT 分配不等同于已到账余额。可先领取已记账部分，其他金额等待对应交易和分配完成。",
      finish:"逐条检查成功或延期事件及剩余预算。executeBuys 成功不保证各笔兑换全部成交。切换购买开关、更换 Keeper、激活适配器及 Owner 交接后核对三项有效期已清零。",
      variants:[["报价过期","等待重报","只看 minOutputPerUsdc 可能仍有旧数值，quoteValidUntil 为 0 表示旧限价已失效。"],
        ["未达门槛","正常累计","达到金额或轮数任一条件才符合该策略。HKT 不使用该累计门槛，仍需有效限价。"],
        ["已购未分发","继续核对分配","检查 hktRoundCursor、MinerHkt 和 hktAllocationPending。暂停购买时可分发已买 HKT，executeBuys 仍可能触发满足条件的抽奖。"]]
    },
    {
      title:"更换适配器",label:"两步操作",status:"等待至少两天",role:"Owner",
      inspect:["核对 swapAdapter、proposedAdapter、adapterReadyAt。先评估暂停购买。提名本身不会停掉旧适配器。",
        "独立核对新实现代码、代币、池键和路径。候选 InkV4Adapter 由创建者一次性 bind 到矿场，检查 mine()、gem() 和 quote()。"],
      action:["Owner 在矿场核对 setSwapAdapter 后记录链上 adapterReadyAt。重新提名会重新计时。地址有代码并不能证明实现正确。",
        "到期且复核通过后方可核对 activateSwapAdapter()。若发现问题，原 Owner 可用 cancelSwapAdapter() 取消尚未生效的提案。",
        "激活后核查旧适配器的 USDC 授权已归零，以及三项旧报价均失效。恢复购买开关后再重新审核限价。"],
      players:"更换期间，已记账的奖励仍可按条件领取。购买预算可能延期。无需向新适配器转账或给它新增授权。",
      finish:"核对实际生效地址和绑定关系，确认待提案和计时均已清零。已激活的版本无法用取消提案回退，更换回原版本同样需要提名和等待。",
      variants:[["提名后 47 小时","未到期","旧适配器继续生效。未生效提案仍可取消。"],
        ["满 48 小时","满足时间条件","入块时间达到 adapterReadyAt 即符合时间条件，仍需 Owner 主动激活及核对。"],
        ["Owner 已交接","检查提案已撤销","新 Owner 接受后，未生效的适配器提案被清除。若仍需更换，须重新核对和提名。"]]
    },
    {
      title:"Owner 交接",label:"权限变更",status:"提名后 7 天内接受",role:"现任与候选 Owner",
      inspect:["从已核验的矿场读取 opening()。确认该控制器 parent() 指回原矿场。核对当前 owner()、keeper()、protocolFeeRecipient() 和候选地址控制权。",
        "候选地址不能为零地址、当前 Owner、Keeper、收款地址、矿场或控制器本身。接受时会再次校验。"],
      action:["现任 Owner 在 opening 控制器核对 nominateOwner。读取 pendingOwner() 和 ownerDeadline()。接受前现任 Owner 保留权限，也可在控制器调用 cancelOwnerTransfer()。",
        "新 Owner 必须亲自在矿场调用 acceptOwnership()。确认生效之前不要停用原签名安排。重新提名会更新候选地址和截止时间。",
        "交接后核对 owner()、OwnershipTransferred、提名已清空、待生效适配器已撤销、三项旧限价失效。复核 Keeper 与收款角色。"],
      players:"交接本身不会转移玩家资产，不需要玩家签署授权。入场和购买状态必须分别读取。",
      finish:"矿场 owner() 已变更且控制器无待接受人。恢复前重新核对限价、监测和角色权限。",
      variants:[["提名中","原 Owner 仍有权限","核对 pendingOwner 和 ownerDeadline。需要撤销时由当前 Owner 在控制器处理。"],
        ["恰好到期","仍允许接受","区块时间等于 ownerDeadline 时可接受。不要等到最后一秒提交。"],
        ["逾期","不能接受","超过截止时间后旧提名失效，即使 pendingOwner 仍显示地址。需要原 Owner 重新提名。"]]
    },
    {
      title:"Owner 遗失或异常",label:"权限中断",status:"无管理员找回入口",role:"项目负责人",
      inspect:["区分设备故障、密钥遗失与疑似泄露。核对可信备份状态、owner()、pendingOwner()、ownerDeadline() 和最近所有权限变更。",
        "若为合约账户，先按该账户自身已经设置的恢复机制核实控制权。矿场没有重置 Owner 的后门。"],
      action:["已有合法有效的提名时，由被提名人核对能否在期限内接受。无有效提名且完全失去控制权时，Keeper、Dev 和部署者没有替代权限。",
        "停止受影响的本地自动操作，保留公开证据。若仍有可靠控制权，优先评估暂停入场、暂停购买、取消异常提案并交接。无法控制时不得宣称链上已暂停。",
        "准备独立的新部署评估及玩家通知，保留旧合约的只读信息和领取途径。不得承诺可强制搬迁或追回旧合约资产。"],
      players:"核对原矿场地址及链上状态。可按现有规则领取、解除质押和停止剩余 AutoMiner。不要把资产交给自称恢复人员的地址。",
      finish:"只有在链上确认新 Owner 且所有权限已复核后，才能宣告管理权恢复。若无恢复路径，应持续披露受限能力。",
      variants:[["有效提名","存在待核实交接路径","被提名地址、截止时间、候选资格都必须一致。"],
        ["无有效提名","矿场不提供找回","暂停网站或关闭 VPS 不会改变链上权限。公开结算方法仍按原条件可用。"]]
    },
    {
      title:"玩家存量权益",label:"暂停后",status:"按余额和阶段核对",role:"玩家本人",
      inspect:["核对旧矿场和对应 AutoMiner、BurnPool、PrizeVault 合约。查看已记账 USDC、HKT、GEM、质押余额与剩余预付轮数。",
        "区分待结算、待分配、已记账和已到账。分别检查领取事件与实际到账记录。"],
      action:["已记账金额可按条件使用 claimUsdc、claimHkt 和 claimTokens。普通结算时暂不可领取 GEM。候选版本仅对未精炼本金扣 10%，已精炼部分不重复扣费。",
        "已有质押可用 unstake 退出并用 claimStakingRewards 领取应得收益。BurnPool.claim 领取已产生的奖励，销毁本金不可逆。",
        "AutoMiner.stop 只退还未执行的预付余额。已参与的轮次继续结算。已有抽奖继续按原截止时间开奖，未超时投入的 Power 不能任意撤回。"],
      players:"暂停入场会阻止新增投入、AutoMiner 新建与充值、质押、销毁、抽奖投入和捐赠。已有权利仍须满足具体合约条件和余额要求。",
      finish:"核对对应链上事件和钱包到账，保存未领取清单。旧 Sepolia 版本与主网候选的费用规则可能不同。",
      variants:[["停止 AutoMiner","仅退款剩余预算","示例按每轮 2 USDC、剩余 4 轮计算，停止成功退还 8 USDC。已入场轮次另计。"],
        ["GEM 领取","先看 settling","示例中未精炼 10 GEM、已精炼 2 GEM，候选规则扣 1 GEM，净领 11 GEM。"],
        ["已销毁 GEM","本金不可恢复","只核对已产生的 USDC 奖励。暂停和退休不会撤销既有销毁。"]]
    },
    {
      title:"永久退休",label:"不可逆",status:"不得作为临时暂停",role:"Owner",
      inspect:["确认确实需要永久停止入场。逐项核对未结算轮次、抽奖权重与余额、待兑换预算、未释放奖励、未使用计划、历史领取界面。"],
      action:["主网候选须先暂停入场。等待已有矿轮及已开启抽奖正式结算或按超时规则作废。确认 paused 为真，roundOpen 与 jackpotDrawOpen 均为假。",
        "先评估尚未开奖的 Power、QUOTRON 余额与后续处置。若仍有未解决权益，暂停退休决策。满足合约条件并不代表所有事项都已清账。",
        "仅经单独授权后由 Owner 考虑 retire()。这会永久关闭入场，不负责自动清算、兑换或迁移资产。"],
      players:"已记账的存量权益继续按原合约条件领取。用户仍可停止未执行的 AutoMiner 并解除已有质押。退休后不会新开抽奖。",
      finish:"核对 retired() 与 Retired 事件。退休后不能通过 setPaused(false) 恢复。持续提供旧部署的公开记录与存量操作说明。",
      variants:[["有活动轮次","先完成处理","无论是否已暂停，有活动矿轮或已开启抽奖都不能退休。"],
        ["暂时维护","不要退休","使用可恢复的入场、购买暂停开关。"],
        ["已退休","不可逆","旧部署保留存量权益，重新开矿需要另行评估新部署。"]]
    }
  ];
  const data={subjects,common,timeline};
  if(typeof module==="object" && module.exports)module.exports=data;
  else globalThis.InkMineGuide=data;
})();
