# Ink 四角色启动费用复核

[预算工具](scripts/ink-gas.mjs)分别检查 Dev、Deployer、Owner 和 Keeper。它只评估一种启动方案。Dev 直接调用 Open V3，使用 GEM/HKT 零种子、零开发者预购。Deployer 执行[七步部署计划](PLAN-INK.md)。Owner 负责开矿及维护。Keeper 以 20 笔操作为一个示例批次。若改用 HKT 种子、其他发行人或不同调用序列，需重新编制预算。

## 运行

默认不访问网络或本机账户，输出固定的说明性预算。所有余额判断均为 `null`。下面两条命令只运行离线样例和本地测试。

```sh
node scripts/ink-gas.mjs
node --test test/ink-gas.test.mjs test/ink-funding.test.mjs
```

有权使用本机公开地址配置的操作员可运行下面的只读查询。该命令沿用[原有账户核对](scripts/ink-accounts.mjs)的 `localRoles()`，核对公开地址模板和已有加密账户元数据，不解锁或签名。**两个公共 RPC 都能看到被查询的四个地址及其关联性。** 工具的输出省略账户地址、各账户精确余额和 RPC 原始报错。结果中的区块哈希属于公开核对依据。

```sh
node scripts/ink-gas.mjs --accounts
```

已有四个公开地址时也可调用 `await checkInkGas({launcher, owner, feeRecipient, keeper})`。此处 `launcher` 是 Deployer，`feeRecipient` 是实际出资发行的 Dev。与[资产检查](scripts/ink-funding.mjs)一样，两节点都必须在 Ink 57073，区块时间滞后不足 90 秒，时钟超前不超过 3 秒，节点高度相差不超过 12。工具选较低高度减 2，全部查询都固定在该高度，并在查询前后交叉核对区块哈希、时间与基础费。任一节点缺失记录、区块变化、返回值不同或费用预言机不可用时，命令以退出码 1 停止。不会退回到离线数字。

## 区分余额和预算

| 字段 | 含义 |
| --- | --- |
| `hasEth`、`allHaveEth` | 对应地址或全部地址在核对高度有正数 ETH。1 wei 也符合 |
| `coversScenario`、`allCoverScenario` | 余额达到各自的模拟预算。不同地址的余款不能互相抵扣 |
| `dev.coversFactoryFeeAlone` | 仅覆盖工厂发行费，未计 gas |
| `owner.coversOpeningAlone` | 仅覆盖一次开矿，完整方案另含暂停和恢复 |
| `keeper.sampleWholeActions` | 以单笔假设成本对 Keeper 余额向下整除。该数字会间接反映大致余额，勿公开报告 |
| `keeper.meetsDefaultAlertFloor` | 对照现有默认余额告警线 0.001 ETH，此项独立于 20 笔预算 |
| `assumptions.feeMatchesDraft` | 核对本次发行费是否仍为 0.0005 ETH。若发生变化，报告使用实际读数，发行前另行复核 |

即使全部为真，报告也保持 **BLOCKED**。这一时点的余额尚未扣除未上链的支出，也不能证明账户控制权、当前网络状态或钱包的签名能力。

## 可复算的预算

下表是一组留有余量的预算假设。操作次数、gas 和未签名交易字节均为场景输入。交易打包前，应使用实际 calldata、nonce、费用参数及最新合约重新模拟。

| 角色和操作 | 次数 | 每次 gas | 每次字节 |
| --- | ---: | ---: | ---: |
| Dev 发行 | 1 | 3,500,000 | 3,072 |
| Deployer 部署 PrizeVault | 1 | 1,500,000 | 6,144 |
| Deployer 部署 InkV4Adapter | 1 | 2,500,000 | 16,640 |
| Deployer 部署 InkMainnetMine 及内部子合约 | 1 | 15,000,000 | 49,408 |
| Deployer 绑定适配器、转入 90,000 GEM、同步奖励 | 各 1 | 200,000 | 256 |
| Deployer 设置 PrizeVault 矿场 | 1 | 350,000 | 256 |
| Owner 开矿、暂停、恢复 | 各 1 | 250,000 | 256 |
| Keeper 操作样例 | 20 | 3,000,000 | 384 |

七步部署的执行预算合计 19,950,000 gas。可通过 [HktRouteTest](test/HktRoute.t.sol) 的零种子分叉案例逐笔检查，避免把整个测试函数的消耗当成某一笔链上交易。[单元测试](test/ink-gas.test.mjs)在已有 Forge 产物时还会检查构造参数加部署字节码和 256 字节封装余量是否落在表内，并粗查运行时代码存储与输入成本。缺少产物时该项跳过。先从当前源码重新 `forge build` 再复查。此项未计入全部子合约初始化成本，不能代替实际 gas 模拟。Keeper 不同证明、批次及退款可能相差很大，估算次数不代表实际可执行轮数或维持天数。

每次的 L2 执行预算取 `gas × (2 × baseFeePerGas + 1,000,000 wei)`。基础费取固定区块读数，优先费为固定假设。另按同一区块向 Ink 的 `0x420000000000000000000000000000000000000F` 查询 `getL1FeeUpperBound(预算字节数)` 和 `getOperatorFee(预算 gas)`。将三项逐次相加，Dev 再加一次工厂 `launchFee()`。预言机的上界取决于当时链上参数及给定字节长度，不能覆盖未来价格波动或超出该长度的交易。

离线演练假定基础费 1,500,000 wei/gas、同一优先费、每个预算字节 100,000,000 wei 的模拟 L1 费、零额外运营费及 0.0005 ETH 发行费。离线数值不能作为实时费率。两种模式均未计入钱包入金、跨链、HKT 购买、其他平台服务、注册保证金、失败重试或长期 Keeper 运营。
