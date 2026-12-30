# GEM 发行后的离线部署核对

[计划工具](scripts/plan-ink.mjs)只生成供人工复核的七步清单。GEM 要先完成发行，GEM/HKT 池、储备持有人和四个角色都要能独立核验。工具不连接 RPC、不加载环境文件、不打开钱包、不签名、不广播。每份结果都保留 `BLOCKED`。清单不含开矿交易。

## 本机演练

从仓库根目录运行。需要本机已安装 Node.js、项目依赖和 Foundry。使用干净的源码及 [编译设置](foundry.toml) 重新生成 Forge 产物。

```sh
forge build
node scripts/plan-ink.mjs --demo
node --test test/plan-ink.test.mjs
```

`--demo` 采用合成的角色、代币、池、区块和 nonce，输出 `syntheticDemo: true`。示例的每格最低 0.01 USDC、费率和 tick spacing 仅用于演练。禁止将示例地址或池参数当成已发行的配置。若本机缺少编译产物，真实产物的集成测试会跳过，CLI 会停止。演练成功须确认该测试实际运行。

## 发行后准备公开数据

将以下字段写入仓库外独立的 UTF-8 JSON 文件，格式可以参考演练中的 `syntheticInput`。只使用确认过的公开数据，文件中不得包含口令、私钥、签名、RPC 网址或其它字段。

| 字段 | 类型和核对依据 |
|---|---|
| `chainId` | 数值 57073。核对实际网络。 |
| `blockNumber`, `blockHash` | 已确认的参考区块高度和 32 字节哈希。通过两个独立节点确认一致。 |
| `launcher` | 本次直接部署的普通钱包，也是持有储备的实际转出地址。若发行使用了不同的托管或合约钱包，停止并另行审查。 |
| `owner`, `feeRecipient`, `keeper` | 分别为单签管理、协议收款和报价地址，与 launcher 四者互异。单独验证控制权及备份。 |
| `latestNonce`, `pendingNonce` | 发行、授权等先前操作均确认后，再读部署者最新 nonce 和待处理 nonce。二者均为非负安全整数且必须一致。 |
| `gem`, `gemDecimals` | 从 Hookit 发行回执及经验证的资产记录取得代币地址和数值 18。 |
| `launcherGemBalanceRaw` | 字符串。部署者持有的 GEM 最小单位数量。核对至少 90,000 GEM 并复核最初铸币、LP 存入和舍入销毁。 |
| `minimumPerTileUsdc` | 字符串。已审定的每格 USDC 最低金额，正数且精度最多六位。 |
| `pool` | 对象，完整记录工厂的 `currency0`、`currency1`、`fee`、`tickSpacing`、`hooks`，再加上回执中的 `id`。两币按地址升序，费率及间距用数值。这里的 fee 是池键字段，与 4% hook 税分开。 |
| `creationHashes` | 对象，键为 `PrizeVault`、`InkV4Adapter`、`InkMainnetMine`。值由独立复核的构建提供，分别对各自 Forge 产物的 `bytecode.object` 原始字节求 Keccak-256，不含构造参数。 |

```sh
node scripts/plan-ink.mjs --input /path/to/public-manifest.json
```

工具检查文件结构、构造器 ABI、编译配置、源码哈希、创建码哈希、EVM 尺寸、池键哈希和钱包分离情况。输入文件里的区块、余额、nonce、合约身份和控制权仍须外部核实。编译文件里的源代码哈希与当前工作目录匹配，只能说明元数据一致，独立重编译与链上代码比对仍然必要。

## 逐笔复核

计划假设 launcher 直接按顺序发送七笔零 ETH 操作。每笔 gas 单独估算，实际费用未计入。不得通过不同地址、工厂、批处理或智能账户替代直接 CREATE。

| 顺序 | 操作 | 继续前的核验 |
|---|---|---|
| 1 | 创建 PrizeVault | 核验实际地址、代码、QUOTRON 和 deployer。 |
| 2 | 创建 InkV4Adapter | 核验 GEM、HKT、实际池键和绑定状态。 |
| 3 | 创建 InkMainnetMine | 核对三个实际地址及代码、四个角色、子合约、最低投入、暂停状态和初始 GEM 余额为零。 |
| 4 | 适配器 `bind(mine)` | 此绑定仅可设置一次，读回绑定地址。 |
| 5 | 奖池 `setMine(mine)` | 同样仅可设置一次，核验双向关联、余额和暂停状态。 |
| 6 | GEM `transfer(mine, 90000 × 10¹⁸)` | 逐项核对转账日志和两个余额差，禁止重复转储备。 |
| 7 | 矿场 `syncRewards()` | 核验奖励池恰为 90,000 GEM，已释放为零，保持暂停并结束。 |

每笔核验交易状态及实际部署地址后才处理下一步。任何未决回执、nonce 漂移、地址变化或执行失败都要停止。已经完成部分部署时，应根据链上回执单独核对剩余步骤，禁止直接从头重放计划。

- `dataHash` 对完整创建码加构造参数或完整调用数据求 Keccak-256。创建交易的 `to` 为空，`predicted` 使用部署者和 nonce 计算。
- `intentHash` 对 ABI 编码的链 ID、部署者、nonce、目标、原生币金额、数据哈希求 Keccak-256。类型依次为 uint256、address、uint256、address、uint256、bytes32。创建操作在这个编码里以零地址代表目标。
- `planHash` 对省去 `planHash` 字段后的整个 `plan` 对象按原键顺序执行 `JSON.stringify`，再对 UTF-8 字节求 Keccak-256。这些都是本地复核摘要，不是交易哈希或授权签名。

命令退出码 0 只表明成功生成核对清单。正式发行、生产报价、Keeper、前端、应急演练和独立复核仍按[上线条件](MAINNET-READINESS.md)及[运维清单](OPERATIONS.md)执行。
