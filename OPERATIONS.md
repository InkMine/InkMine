# InkMine 运维与主网上线检查

**当前主网状态为 `BLOCKED`。** [网络配置](config/networks.json)关闭了 Ink 主网写入。[现有 Keeper](scripts/keeper.mjs) 仅接受本地链 31337 和 Ink Sepolia 763373，自动报价依赖测试兑换器。它会拒绝主网 57073。线上 V5 未部署下文的主网购买门槛和捐赠入口。购买服务器、修改 RPC 或通过发行草稿校验都不能解除这些限制。

下文把已有的测试网行为与拟议的生产流程分开。候选合约、服务器选型、告警阈值和恢复步骤都需要演练。本仓库没有已获准的主网部署或切流命令。

## 1. 钱包与权限

建议使用 **4 个相互独立的生产地址**，与测试地址分开。上线清单记录链 ID、公开地址、控制人、审批规则和轮换责任人。运维主机只需要受限的 Keeper 执行能力。

| 角色 | 合约权限及核对方法 |
|---|---|
| 部署钱包 Deployer | 接收 90,000 GEM 储备，负责 LP 与储备去向核对、部署和绑定。[PrizeVault](src/PrizeVault.sol) 的 `deployer` 调用 `setMine`，候选 [InkV4Adapter](src/candidate/InkV4Adapter.sol) 的直接创建者调用 `bind`。有效绑定只能做一次，先核实链、目标地址和代码。 |
| 单签管理钱包 `owner()` | 可调用 `setPaused`、`setKeeper`、`setProtocolFeeRecipient`、`setSwapAdapter`、`activateSwapAdapter` 和 `retire`。主网候选另允许 Owner 在 `opening()` 返回的合约上调用 `setPurchasePolicy`。捐赠限额固定。合约未提供任意提取玩家资产的管理入口。 |
| 费用金库 `protocolFeeRecipient()` | 只有该地址能调用 `claimProtocolFees()` 领取累计协议 USDC。当前 V5 在最后一名未精炼持有人领取时，将相应 GEM 手续费直接付到该地址。若 Hookit 创作者分成也归 Dev，需要 Dev 自行发币，单独准备 HKT 和 ETH。矿场收款设置无法改变工厂的分成。 |
| 热钱包 `keeper()` | 专属权限是给 HKT、QUOTRON 和 GEM 设置 `setSwapBounds` 最低净产出及有效期。只保留有预算上限的 Gas 用 ETH，无需保管玩家 USDC、挖矿储备或 LP。报价权限影响兑换损失，必须单独监控。 |

公共中继无需额外的合约角色。任何人都可自付 Gas 提交证明、处理过期作废，或调用 `processSettlement()`、`executeBuys()` 和 AutoMiner 的 `run`。备用中继可使用独立地址，但不能代替指定 Keeper 更新报价。只读监控无需钱包。

**核对治理权。** [InkMainnetMine 候选](src/candidate/InkMainnetMine.sol) 构造器接收独立的 `governance` 地址并设为 owner，允许单签普通钱包。部署时校验部署者、管理人、收款人和 Keeper 地址非零且互不相同。主网预检要求所选管理地址没有部署或委托代码。必须在签署部署交易前确认该钱包可用、有离线备份并验证过恢复。原 V5 [InkGridMine](src/InkGridMine.sol) 的 owner 是直接创建者，经过工厂部署时可能就是该工厂。原 V5 没有交接接口。下面的双步交接只适用于新的主网候选。

### 主网应急操作

先打开[本地异常处置手册](ops/incident-guide/index.html)，独立确认网络、部署清单、两个节点的区块和角色。手册使用演练状态。真实操作由对应钱包在授权环境执行。

| 目的 | 操作与边界 |
|---|---|
| 入口维护 | Owner 在矿场调用 `setPaused(true)`。停止新入场、AutoMiner 新投入、质押、主动 Burn、投入 Power、捐赠和新抽奖。原有计时保持。继续处理证明、结算、退款及玩家提取。 |
| 停止兑换 | Owner 在矿场调用 `setPurchasesPaused(true)`。立即使三类旧报价失效，禁止发布新限价及兑换。已经购得的矿工 HKT 可继续分账。两项暂停彼此独立，全面维护需分别确认两笔交易。 |
| 更换 Keeper | Owner 调用 `setKeeper(newKeeper)`。三类限价同时失效。检查新的地址、余额、基线 nonce、未决交易和进程单写权。 |
| 撤销适配器提案 | Owner 在激活前调用 `cancelSwapAdapter()`。即使 48 小时已满也能取消。已生效的更换需走新一轮提案与等待。 |
| 更换 Owner | 先在矿场读 `opening()`，在该控制器核对 `parent()`。现任 Owner 在控制器调用 `nominateOwner(next)`，新 Owner 在 7 天内亲自在矿场调用 `acceptOwnership()`。现任 Owner 可在接受前通过控制器 `cancelOwnerTransfer()` 撤回。到期后不能接受，需重新提名。 |
| 恢复 | 检查 `owner()`、`keeper()`、费用接收地址、报价服务和资金。分别恢复对应开关，重新提交经复核的新限价。若暂停期间抽奖已满额且已有 Power，恢复后核对新抽奖是否开启。可在保持交易暂停时调用 `executeBuys()` 检查抽奖和分账，再恢复交易。 |
| 永久退役 | 候选矿场须先暂停入场，并且没有活动轮和已开抽奖。另行核对未购预算、票权和奖池剩余，避免资金长期滞留。退役不可逆，不能用于临时维护或重启。 |

**Owner 边界。** 交接会撤销待激活的适配器并清除旧限价，不会轮换 Keeper、Dev 或修改现有暂停状态。当前 Owner 保留完整权限直至新 Owner 接受。没有有效提名时，一旦私钥和备份全部遗失，其他角色均无法恢复 Owner 权限。签署前保管独立离线备份，并用新钱包实际验证接收能力。系统没有任意提款、改开奖结果或替换主逻辑的管理接口。

**Gas 核对。** `npm run gas:ink -- --accounts` 查询四个公开角色地址。检查 [Gas 场景和假设](INK-GAS.md)，并在签名前复核最新费用与真实交易模拟。

**Sepolia V5 的例外。** [TestSeasons](src/mocks/TestSeasons.sol) 是测试矿场的 owner。`operator` 通过注册表的 `setPaused(expectedSeason,value)` 和 `reset(expected)` 操作当前赛季。`admin` 是协议收款角色。注册表没有暴露全部 owner 方法。重置会永久退役旧矿场，不能当成重启或故障回滚。V4 不具备 V5 暂停接口。

<a id="local-accounts"></a>
### 本机账户配置

在自己的电脑上运行以下命令。它们分别初始化本地文件、检查四个公开地址、使用本地地址执行主网只读检查。初始化命令不覆盖已有文件。常规 CI 不依赖这份本机文件。

```sh
npm run accounts:ink -- --init
npm run accounts:ink
npm run check:ink -- --accounts
```

- 地址文件在 `~/.inkmine/mainnet/.env`。只填 `INK_DEPLOYER_ADDRESS`、`INK_OWNER_ADDRESS`、`INK_DEV_ADDRESS`、`INK_KEEPER_ADDRESS` 四个公开地址。固定 `INK_CHAIN_ID=57073`。不使用仓库里的测试网环境文件。未知字段、重复字段、校验和错误、地址冲突和已披露的测试地址都会导致检查失败。
- 自托管钱包可以全程只配置地址。Owner 建议由单签硬件钱包保管，Dev 在此配置中只提供公开地址。如选 Dev 发币，由其使用自己的钱包在本机核对、授权和签名。需要本地软件签名时，在独立终端使用 [Foundry 加密钱包](https://www.getfoundry.sh/best-practices)。例如在初始化后执行 `cast wallet import inkmine-deployer --keystore-dir "$HOME/.inkmine/mainnet/keystores" --interactive`。仅在 Foundry 隐藏输入框中键入私钥及强口令，分开离线备份，别把它们写进环境文件或聊天记录。
- Windows x64 可在 `~/.inkmine/bin/cast-1.7.1.exe` 准备官方 `@foundry-rs/cast-win32-amd64@1.7.1` 的二进制，运行 `node scripts/setup-ink-wallets.mjs`。该菜单校验文件摘要后直接启动本机 Foundry，不接受命令行私钥。支持的加密钱包名称是 `inkmine-deployer`、`inkmine-owner` 和 `inkmine-keeper`。部分 Foundry 加密文件不含地址。文件存在仅能证明已导入，菜单 5、6、7 可在本机解锁并核对对应地址，不签署消息。
- 本地配置工具不签名、不广播。部署时由 Deployer 核对交易后在本机解锁签名。核验合约和储备后由 Owner 另行授权开矿。没有常驻进程需要部署、Owner 或 Dev 私钥。自动 Keeper 的限额签名器、独立报价和报警需另外部署。不要把本地账户目录复制到服务器。

- `npm run funding:ink -- --accounts` 将四个公开地址提供给两个 Ink 公共 RPC。脚本在同一高度检查区块、ETH、HKT 余额及对 Open V3 工厂的 HKT 授权，仅输出是否有余额、是否能覆盖示例金额及授权是否为零。结果不含估算 Gas。若任一节点超时、数据有分歧或区块过旧，暂停核对。
- 请按[发行预演](PREPARE-HKT.md)、[部署核对](PLAN-INK.md)、[按金额报价](KEEPER-QUOTES.md)、[调度演练](KEEPER-REHEARSAL.md)和[前端预览](INK-PREVIEW.md)分阶段复核。定时采样的主机可以单独[授权固定的报告命令](ops/README.md)，后续管理仍由管理员在本机确认。

## 2. VPS 选型与区域验证

当前目标为新加坡 Debian 12、2 vCPU、4 GB 内存、20 GB 磁盘。先按[只读探针说明](ops/README.md)验证网络。服务每五分钟采样，无需钱包。安装成功与主网 Keeper 工作正常需分别确认。

- Keeper 通过外部 HTTPS RPC 读取和提交交易，通过 Quicknet 镜像取证明。主机无需保存整条链。20 GB 磁盘要给操作系统和更新留空间，日志轮转后异机保留。把编译、分叉压测、链归档和大型监控数据库放到其他环境。
- 以 30 天计，750 GB 约合每天 25 GB，持续平均约 2.3 Mbps。50 Mbps 是端口带宽，连续跑满会提前消耗月流量。监控实际计费方向、流量和磁盘余量。
- 将新加坡与香港、日本、美国洛杉矶列为候选。用相同版本的**只读探针**覆盖至少 24 小时，比较两路 RPC 的区块时间差、延迟第 95 百分位、超时和限流比例，以及固定轮次 Quicknet 证明的取得时间。优先选最少落后、超时最少且证明能及时取得的区域。没有实测前不能断言哪一区最快。
- 备用机应位于独立故障域，平时只读。两台同价实例的服务器预算约 10 美元/月，需另计 RPC、告警、备份和链上 Gas。生产容量以峰值结算和故障切换演练结果为准。

## 3. 运行依赖与网络边界

| 环境 | 链 ID | 仓库配置的 HTTPS 主、备 RPC | 用途 |
|---|---:|---|---|
| Ink Sepolia | 763373 | [gel](https://rpc-gel-sepolia.inkonchain.com) · [qnd](https://rpc-qnd-sepolia.inkonchain.com) | 测试资产与 V5 演练 |
| Ink 主网 | 57073 | [gel](https://rpc-gel.inkonchain.com) · [PublicNode](https://ink-rpc.publicnode.com) | 当前仅只读检查 |

这些是仓库中的公共端点，单次连通不代表持续可用或具备生产配额。每次启动或切换都核对 `eth_chainId`、同高度区块哈希、链头时间、目标合约代码、ABI 和角色。两个端点读数冲突时，先停止自动写入并查明原因。

### 在候选 VPS 上只读测量

使用 Node.js 22，单独复制 [probe-ink.mjs](scripts/probe-ink.mjs) 即可运行。以下示例从仓库根目录执行。探针无需安装依赖、配置钱包或提供环境文件。它固定访问上述两条主网 RPC 和三个 Quicknet 镜像，拒绝重定向和自定义目标。RPC 只使用 `eth_chainId` 和 `eth_getBlockByNumber`。

```sh
# 先跑离线测试，再进行一次连通性检查
node --test test/probe.test.mjs
node scripts/probe-ink.mjs

# 每分钟一次，采集 12 次
node scripts/probe-ink.mjs --samples 12 --interval 60

# 每五分钟一次，首尾覆盖约 24 小时。请按区域分别保存结果
node scripts/probe-ink.mjs --samples 289 --interval 300 > ink-probe-sg.json
```

每次运行采样 1–289 次，默认一次。`--interval` 表示相邻两轮开始时间的目标间隔，范围 15–300 秒，默认 60 秒。上一轮未完成时不会启动下一轮。多轮进度写到标准错误，结束后汇总 JSON 写到标准输出。每轮最多发出 5 个 RPC 请求和 3 个证明请求。RPC 单次超时 9 秒，证明请求单次超时 3.5 秒。

| 输出字段 | 阅读方法 |
|---|---|
| `heads` | 每个端点分别核对链 ID 和最新区块。看 `successPercent`、`freshCount`、`p95ChainMs`、`p95LatestMs` 和 `p95AgeSeconds`。请求延迟用毫秒，区块年龄用本机收到响应时的 UTC 时间减去区块时间，单位为秒。负值应先核对时钟。 |
| `commonBlock` | 两端高度不一致时，在较新的端点补查较低的高度，再核对同一区块的哈希。`last.commonBlock` 记录最近一次的高度差和哈希，同高冲突需要复核。 |
| `quicknet` | 三个镜像分别请求固定公开轮次 20,791,007，与[仓库样本](test/InkReadProbe.sol)逐字节比对。这里测的是已发布证明的获取时间，无法反映新证明的首次发布时间，也没有执行链上 BLS 验证。 |
| `status` | 退出码 0 表示所有轮次的两条 RPC 有效、区块年龄均在 −5 至 30 秒内、同高哈希一致，且三个镜像均通过。任一轮异常返回 `degraded` 和退出码 2。参数或程序错误返回 1。 |

成功率以尝试次数为分母。p95 只统计成功读数，将其从小到大排列后取第 `ceil(0.95 × 成功数)` 个。无成功读数时为 `null`。单次 p95 等于该次延迟。比较区域时请统一采样窗口和间隔，同时查看失败率，避免只根据一次成功请求决定部署位置。

### 测试 Keeper 的额外依赖

**现有测试 Keeper 需要** Node.js 22、锁定版本的 ethers、[矿场 ABI](frontend/abi/InkGridMine.json)、已核验的部署清单、可写的本地状态目录、可靠 DNS 和时钟同步。允许出站访问对应 RPC，以及 [Quicknet 客户端](frontend/quicknet.mjs) 指定的 `api.drand.sh`、`api2.drand.sh`、`api3.drand.sh`。正常工作无需对公网开放业务监听端口。

- [Sepolia 启动脚本](scripts/sepolia.mjs) 的 `keeper:sepolia` 入口校验 V5 清单和执行地址。底层脚本兼容 V4/V5 测试注册表，会检查赛季、矿场、AutoMiner 和 BurnPool 绑定。该入口会发出测试交易，不能用作只读健康检查。
- [备用 RPC 逻辑](scripts/testnet-rpc.mjs) 只对符合条件的纯只读请求做一次链 ID 校验后的切换。nonce、估算 Gas、签名交易广播及含这些操作的混合批次都不会转发到备用端点。主读请求超时为 9 秒，备用为 7 秒。备用读通并不代表写入恢复。
- 空闲轮询通常为 2–10 秒，处理批次时约 1 秒，连续错误退避上限 30 秒。测试兑换器输出库存不足时复查间隔最长 5 分钟，其他可完成的兑换和 HKT 分配继续推进。生产兑换需要独立报价服务。

## 4. 主网候选部署顺序

以下是待审查的依赖顺序。每步保留区块号、交易哈希、代码哈希、外部地址和核对结果。任何绑定不符都先停止后续操作。

1. **冻结版本与责任人。** 锁定源码、编译器、优化设置、依赖和 ABI。核对单签管理权限及备份、收款人、独立 Keeper、应急中继和费用预算。用 [发行草稿](config/gem-draft.json) 和 [主网检查说明](MAINNET-READINESS.md) 核对发行与六档排放方案。当前测试矿场的 900,000 GEM 储备不能用来验证拟议的 90,000 GEM 生产储备。
2. **确认发行和池。** 新提案为 100,000 GEM，其中 10,000 用于初始 LP，90,000 用于挖矿。4 USDC 是目标价。先核实 Hookit 交易对、费率、池 ID、tick spacing、实际深度、储备托管和 dev 收款。验证 GEM 支持 `burn(amount)` 且总供应量相应减少。主网 BurnPool 没有测试代币的转账兼容模式。
3. **准备奖池和兑换器。** 核对主网固定的 USDC、HKT、QUOTRON 地址、精度及代码。先准备 PrizeVault 和与最终 GEM 池匹配的候选适配器。本次选 GEM/HKT。按未中奖格投入计，4% 通过 USDC → HKT → GEM 回购并发送至销毁地址，1% 通过 USDC → 原生 ETH → QUOTRON 直接进入 PrizeVault。另有 1% 和 0.5% 分别买入矿工和 Motherlode 的 HKT。报价必须按未完成的实际金额计算。预演 HKT、QUOTRON、GEM 三条路线，验证净到账、滑点和失败后预算保留。适配器具备候选路线不代表已经有生产报价服务。
4. **检查暂停状态的矿场候选。** `InkMainnetMine` 继承基础矿场。核实构造参数 `gem`、`vault`、`adapter`、`governance`、`treasury`、`relayer`、`minimumPerTile`，其中每格最低额必须大于零，按 USDC 最小单位计。检查 `paused()==true` 和 `owner()==governance`。基础矿场与测试部署并不提供同样的默认暂停保证。核对矿场自行创建的 AutoMiner、BurnPool 和 Quicknet 验证器。
5. **完成绑定与储备核验。** 分别核对 `PrizeVault.mine()`、适配器 `mine()`、`AutoMiner.mine()` 和 `BurnPool.mine()` 都指向同一目标。禁止在绑定或治理路径不明时注资。候选方案要求首次开矿前至少入账 90,000 GEM，六档累计释放上限同为 90,000 GEM。必要时通过 `syncRewards()` 同步，再对账 `rewardPool()`、已释放量、奖励负债和独立池余额。验证储备不足时无法开矿，额外转入也不突破累计上限。
6. **先旁路监控，再决定开放。** 只读运行生产候选服务，演练报价偏离、断网、换机、暂停、过期退款和恢复。独立审查及发行、资金操作、公开入口切换均获明确批准后，治理方才能考虑解除暂停。公开入口绑定最终地址并保留旧测试赛季的领取入口。

**代码空间。** 当前候选运行时代码为 24,336 / 24,576 字节，剩余 240 字节。含七个构造参数的创建代码为 46,706 / 49,152 字节，剩余 2,446 字节。最终构建须重新测量并复核哈希。

**解除暂停的链上检查。** 候选的 `InkOpeningCheck` 要求 `rewardPool() + gemReleased() >= 90,000 GEM`，同时检查奖池和适配器的矿场绑定、适配器的 GEM 地址，以及治理、金库和 Keeper 三者互不相同。首次开放时已释放量应为零，后续恢复时将已释放量计入。通过这项检查仍需单独核对实际余额、合约身份和兑换价格。

### 购买门槛与调整权限

- 主网候选在链上执行[购买条件](BUY-POLICY.md)。GEM 预算达到 50 USDC 或累计 30 个已结算轮次，QUOTRON 预算达到 5 USDC 或累计 10 个已结算轮次，即可进入各自的报价复核。首次产生余额的已结算轮计作第 1 轮。空窗、退款及作废轮不计入，失败和追加预算不清零。购买成功仅重置对应资产。两笔 HKT 预算不等轮数。
- 通过两路 RPC 在同一区块查询 `opening()`，确认其 `parent()` 指回矿场，核对 `purchaseStatus()` 与[本地配置](config/buy-policy.json)。Owner 可用 `setPurchasePolicy(isGem, thresholdUsdc, maxRounds)` 调整，GEM 传 `true`，QUOTRON 传 `false`。金额按 USDC 六位原子单位填写，范围为 10,000 至 10,000,000,000，轮数为 1 至 1,440。核对 `PurchasePolicyChanged`、当前余额及累计轮数。
- 调整即时生效并保留已有轮数。下调前先检查未过期的保护价，任何地址都可以调用 `executeBuys()`。达到门槛后旧限价可能立即允许成交。发现参数不符时暂停购买建议，保留结算和退款。历史分叉中的小额单轮成交由测试 Owner 特意将轮数门槛调低至 1。

### 捐赠验收

按 [PrizeVault 固定限额](MAINNET-READINESS.md#candidate-donations)逐项测试 GEM、HKT 和 QUOTRON 的单笔上下限、单钱包和全局 UTC 日上限。检查 `donationRoom(kind, donor)`，只向 PrizeVault 授权本次金额，再由捐赠人调用矿场 `donate(kind, amount)`。核对 `Donated` 事件、实际到账、Motherlode 余额或 QUOTRON 奖池。捐赠不增加 Power 或抽奖权重。暂停、退役、活动轮封盘、结算和退款期间禁止捐赠。开奖进行中或已有至少 1 QUOTRON 时禁止追加 QUOTRON。[预览页](DONATE-PREVIEW.md)使用离线数据。

**候选排放验收。** 以矿场累计释放的 GEM 为准，每释放 15,000 GEM 减半。单轮最多释放当前档剩余额度。在各边界前后核对实际释放、剩余量和下一轮速率。达到 90,000 GEM 后新增释放应为零。

| 累计释放起点（GEM） | 0 | 15,000 | 30,000 | 45,000 | 60,000 | 75,000 | 90,000 |
|---|---:|---:|---:|---:|---:|---:|---:|
| 每轮速率（GEM） | 1.2 | 0.6 | 0.3 | 0.15 | 0.075 | 0.0375 | 0 |

### 发币后、开矿前

若选用零 HKT 方案，Dev 仍需 ETH 支付工厂费和 Gas，跳过 HKT 的授权及清零交易。依据[发行回执](CHECK-ISSUED.md)逐笔核对储备与 LP。复核通过再制作[等待页](WAITING.md)。先完成暂停状态的部署和精确注资，避免储备长期留在操作钱包。等待时间不保证交易深度。按[开矿检查](BUY-POLICY.md)复核双向成交、未结算项和首次开矿时的状态。生产签名器与[本地回执台账](KEEPER-JOURNAL.md)仍需单独接入并验收。

## 5. 值班监控与处置

使用独立只读监控，在同一区块记录矿场 `upkeep()`、`paused()`、`retired()`、轮次、抽奖期和资产余额。以下阈值是建议起点，需根据实测调整。[本地告警模块](INK-ALERTS.md)可用 `node scripts/ink-alerts.mjs --demo` 演练。命令行不投递告警。上线前按部署持久化告警状态和失败队列，另行批准 HTTPS 接收端，演练首次触发、提醒和恢复，并独立监控进程存活。

| 信号 | 建议动作 |
|---|---|
| 心跳中断 60 秒、RPC 链头持续落后、时钟漂移或多次限流 | 立即核对两路 RPC、进程状态、时间同步和最后成功区块。若有待提交证明，按链上剩余秒数优先处理。 |
| 矿场或开奖的 Quicknet 轮次非零 | 可提交时间为 `1692803367 + 3 × (beacon − 1)`。截止时间再加链上 `revealTimeout()`，默认 256 秒。到时 30 秒仍无确认就预警，距截止不足 60 秒升级值班。每个镜像最多等待 3.5 秒，始终请求合约指定轮次。 |
| 结算、退款、HKT 分配或自动参与没有进展 | 核对 `settling`、`refunding`、`settlementCursor`、`hktAllocationPending()` 和 `AutoMiner.due()`。结算游标到达矿工数后仍可能有赢家支付。自动参与一次最多处理 3 份计划。 |
| 报价过期、连续 `BuyDeferred`、待购预算长时间不下降 | 分开监控 `pendingHktUsdc`、`pendingMotherlodeHktUsdc`、`pendingQuotronUsdc`、`pendingBuybackUsdc`。先排除门槛内正常累计，再查策略变更、两节点一致性、净到账、流动性和交易回执。保留预算，不能为消除告警而降低有效保护价。 |
| Gas 或服务器资源不足 | 用高峰 Gas 消耗估算剩余可运行时间，低于 24 小时预警。磁盘或月流量超过 80% 时检查日志、请求量和异常重试。 |
| 资产短缺、角色异常变更、合约地址或代码哈希变化 | 立即升级为事故，停止自动报价，通知治理方评估暂停新参与并保存同高度证据。 |

使用 [InkMineDiagnostics](src/InkMineDiagnostics.sol) 的计算口径核对下列最低覆盖额。诊断合约是可选工具，不能默认主网上已经部署。余额超过覆盖额也不代表可提取。

| 资产位置 | 应覆盖的负债 |
|---|---|
| 矿场 USDC | `totalUsdcLiabilities` |
| 矿场 GEM | `rewardPool + motherlodePot + totalUnrefined + totalStaked + pendingSettlementGem` |
| AutoMiner USDC | `reserved` |
| BurnPool USDC | `totalFundedUsdc − totalClaimedUsdc` |

另查 PrizeVault 的 QUOTRON 实际余额、开奖承诺及 HKT 领取和分配记录。以上四项检查不会覆盖这些资产。

## 6. 暂停、恢复与交接

**暂停新参与。** V5 或具备相同接口的生产候选由正确的治理路径执行 `setPaused(true)`，确认 `MaintenanceChanged` 和链上状态。新部署、进入抽奖、Stake、Burn、自动计划启动及续费停止。用户仍可按合约条件退出质押、停止自动计划和领取，正在结算时部分领取仍需等待。

**已有义务继续推进。** 暂停不会延长证明期限，也不会禁止 `executeBuys()`。在有效时间内推进 `resolve` 或 `resolveJackpot`，严格超过截止时间后才可使用 `voidRound` 或 `voidJackpotDraw`，后续批次继续 `processSettlement()`。暂停期间仍须监控新出现的已满足条件的开奖任务。

**报价或执行地址异常。** 先暂停购买，检查三种代币的 `quoteValidUntil` 已清零，再隔离异常源。需要时轮换 Keeper。仅暂停入场不会清除限价。更换兑换器需先提议，等待链上 `adapterReadyAt` 指定的两天延迟后再激活。先核对新代码、池、绑定、最低到账和正确接收人。激活时旧授权清零，旧报价失效。使用[双节点购买预演](INK-PURCHASE-REVIEW.md)重新检查预算。外层调用成功后逐条确认成交事件及余额。

**备份与切换。**

1. 每次发布异机保存源码版本、依赖锁、ABI、公开部署清单、配置校验值、回执、监控规则和最后核对的区块。运行日志脱敏、限量轮转，避免把签名材料或访问凭据写入快照。定期在隔离环境恢复只读服务。
2. 主备只能有一个实例使用同一执行地址。先隔离旧实例的写入能力，再确认它已退出。测试 Keeper 的 `.keeper` PID 锁只在本机按链和部署地址生效，待确认交易保存在进程内。主网候选使用[单写回执台账](KEEPER-JOURNAL.md)保存最近检查点和一笔在途记录。重启逐笔对账，未知记录保持暂停。两者都不提供跨机互斥。
3. 交接时核对最后交易哈希、回执、主 RPC 的 `latest` 和 `pending` nonce，以及最新链上任务。测试脚本等待回执 30 秒后会核对状态，疑似丢失的交易至少等待 120 秒并检查占用情况。超时本身不能证明交易失败。状态仍不明时禁止盲目重发或双机同时接管。
4. 备用机先复核链 ID、角色、绑定、Gas 和余额，确认旧实例已隔离后再获得执行权限。读取最新 `upkeep()`，优先处理最早到期的证明，随后核对结算、退款和待购预算。记录首笔确认、积压消退和告警恢复时间。
5. 确认事故原因已消除、余额足额、报价可信且中继稳定，再由治理方恢复新参与。重新读取 `currentWindow()`，丢弃旧窗口请求。`retire()` 是永久退役，不能用于临时维护。

## 7. 仍未满足的主网条件

- 最终发行、完整六档排放及末轮舍入、真实交易对、治理归属、单次绑定和主网候选的独立审查与分叉演练。
- 独立的生产 Keeper 和报价服务。测试脚本只读取 mock 的固定汇率。[参考价客户端](INK-REFERENCE.md)可核验来源签名，仍需审核并配置真实来源。按实际金额验证净到账、偏离、流动性、时效和交易费用。
- [受限签名模块](INK-SIGNER.md)只覆盖结算、作废、开奖和 AutoMiner 的六种调用。需双节点模拟、经复核的台账、逐次批准和外部签名器。它不能签署购买、更新限价、开矿或管理操作，也不广播。正式签名服务、报价与购买的执行路径、提交和恢复流程、跨机单写、告警投递及值班响应仍需接入和验收。
- 生产前端、最终地址及 ABI 核验，资金与切流审批，以及暂停、恢复和只读回退演练。只读预检报告为 `BLOCKED` 时保持主网关闭。
