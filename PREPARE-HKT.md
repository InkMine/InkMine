# GEM/HKT 发行前参数复核

[核对工具](scripts/prepare-hkt.mjs)复现 [HktRouteTest](test/HktRoute.t.sol) 的两种发行人安排。它使用合成参与人和无效的演练元数据，输出 `launchOpen` 参数、哈希和待核实事项。所有结果都为 **BLOCKED**。脚本没有钱包入口，不读环境文件，不生成可发送交易，不签名，不广播。

## 当前演练选择

[发行演练配置](config/gem-rehearsal.json) 选择 GEM/HKT，发行人按 Dev 演练。总量 100,000 GEM，LP 10,000，给 Deployer 的 90,000 用于后续矿场储备。开盘目标为每 GEM 4 USDC。首发不注入 HKT、不做 Dev 首买、无需 HKT 授权。Dev 仍需支付发行费与 Gas。平台基础费 1% 另加 Hook 4%，合计 5%。其中销毁、加深 LP 和 Dev 分别占交易金额的 1%、1% 和 2%，平台基础费的分账另外计算。其他金额仍保留作历史比较。

1. `npm run prepare:gem` 按所选方案刷新演练。仅供核查，不把示例地址或演练 URI 当作正式输入。`npm run check:release -- --accounts` 复核账户余额、报价和构建。生产参数需根据签名前的最新区块重算。
2. 本地站点构建和等待页均包含 `assets/gem-metadata.json`。候选 URI 为 `https://inkmine.ink/assets/gem-metadata.json`。获准发布后运行 `npm run check:gem-content` 检查 JSON 与图标。只接受 HTTPS 直接返回的 200 响应、匹配 MIME 和逐字节一致的内容。公开文件可能改变，需事先确定长期托管方案。校验退出码 0 只表示内容匹配。
3. 发行前最终核对 Dev、储备接收地址、费率、总量、锁定条件和元数据，保存获批的 HKT 原始单位 FDV。发行后用以下只读命令将链上记录与事先确认的参数比对，不能用回执中的值代替事先批准的值。

```text
npm run check:issued -- --tx LAUNCH_TX --dev DEV --deployer DEPLOYER --zero-seed --min-quote-seed-raw 0 --metadata-uri APPROVED_URI --start-fdv-quote-raw APPROVED_FDV_RAW
```

4. 零 HKT 的初始池可能完全无法卖出。发币后继续暂停矿场。通过 `npm run check:opening -- --input keeper.json OWNER DEV` 检查矿场储备、暂停状态与 0.9、4.5、9 GEM 三笔卖出报价。验证真实卖出深度、滑点、扣费后可得金额及持续性，另行决定开矿。单次报价成功、出现首笔买盘、经过固定时间均不会自动开放。

## 本机复现

在仓库根目录安装项目依赖后运行。前两条命令无需 RPC。第三条命令使用本地 Forge 生成 [IOpen](test/HookitFork.t.sol) 的 ABI，供第四条命令独立复算哈希。若缺少 `out/HookitFork.t.sol/IOpen.json`，Forge ABI 对照测试会跳过。

```sh
node scripts/prepare-hkt.mjs
node scripts/prepare-hkt.mjs --dev-issuer
forge build
node --test test/prepare-hkt.test.mjs
```

| 演练 | 发行人及 Hookit Creator | 90,000 GEM 接收及合约部署 | 游戏手续费接收 | 需要 ETH 支付 gas |
| --- | --- | --- | --- | --- |
| 默认 | Deployer | Deployer | Dev | Deployer |
| 加 `--dev-issuer` | Dev | Deployer | Dev | Dev、Deployer 分别准备 |

Factory V3 的 Creator 跟随发行调用人。游戏的 `protocolFeeRecipient` 由矿场合约另行指定。默认安排无法把 Creator 分成直接记给 Dev。采用 `--dev-issuer` 的有种子样例时，Dev 负担 HKT 种子、ETH 发行费和授权、发行、撤销授权等交易的 gas。Deployer 接收 90,000 GEM 后独立部署、绑定和划拨。两者须分别核对 ETH 余额。角色在报告的 `roles` 和 `funding` 中列出，脚本没有读取余额。分叉测试给账户分配的 1 ETH 仅用于演练。

## 零 HKT 种子演练

显式添加 `--zero-seed` 可从任一发行人安排切换到零种子样例。省略该选项仍使用 150 USDC 等值 HKT 的历史样例。第一条命令离线运行，第二条命令使用公共 RPC 重新核对报价。

```sh
node scripts/prepare-hkt.mjs --dev-issuer --zero-seed
node scripts/prepare-hkt.mjs --current --dev-issuer --zero-seed
```

- `quoteSeed`、`minQuoteSeed` 和 `devBuyQuoteIn` 均为零。该样例无需发行人准备 HKT 或为发行新增 HKT 授权。检查 `funding.hktApprovalRequired` 为 `false`，`hktSeedPayer` 为 `null`。工具没有检查或撤销以前的授权。
- 发行人仍须用 ETH 支付发行费和 gas，发行费见 `snapshot.launchFeeWei`。部署人仍需支付部署和划拨的 gas。零种子演练没有设定实盘预算。
- 市场仍是 GEM/HKT。10,000 GEM 分配给初始 LP，90,000 GEM 分配给 Deployer。HKT 报价仍用于换算目标 `startFdvQuote`，不能据此推断池中已有可卖出的 HKT 深度。
- **首笔买入或外部补充 HKT 流动性之前，卖出 GEM 可能回退或没有 HKT 到账。** 在独立分叉中检查发行前后 HKT 余额、授权和 `openInfo` 的实际注入量。先测买入前卖出，再测真实买入后按不同规模卖出，核对净到账、税费和剩余深度。只读参数报告无法验证这些成交结果。

## 复查快照

默认使用 Ink 区块 `65129447`，UTC 时间为 2026-12-30 10:50:58。区块哈希位于 `snapshot.blockHash`。按 [预检代码](scripts/check-ink.mjs) 在同一区块读取 USDC/HKT 池的 `getSlot0`、发行工厂参数和 Hook 的 `previewLaunch`，或运行以下命令对照历史分叉和新报价。两条命令都需要公共 RPC，分叉演练交易仅在本地 EVM 中执行。

```sh
npm run test:hkt-fork
node scripts/prepare-hkt.mjs --current --dev-issuer
```

- `--current` 调用公开只读预检。它核对网络、代币和小数位，以原始 `sqrtPriceX96` 复算报价。若区块时间晚于本机时钟、距今已满 180 秒、报价不一致或预检失败，命令会报错，不回退到历史结果。报告生成后不会自动更新。
- USDC 是 currency0，HKT 是 currency1。分别计算 `floor(USDC 原始单位 × sqrtPriceX96² / 2¹⁹²)`。GEM 与 HKT 采用 18 位小数，USDC 采用 6 位。总量 100,000 GEM，矿池储备 90,000 GEM，LP 10,000 GEM。单一 HKT 市场的 `bps = 10000` 表示该市场获得全部市场份额。
- 按 4 USDC/GEM 的目标换算，历史 `startFdvQuote` 为 50,960,726.366114813369158133 HKT。**150 USDC 仅供举例**，历史 `quoteSeed` 为 19,110.272387293055013434 HKT。实际注入量要核对 `openInfo` 和发行人余额变化。开盘成交价和资金深度仍需报价核验。
- 演练中 `hookId = 0` 沿用工厂默认选择，快照的默认 ID 为 12。Hook 配置分配 1% 销毁、1% 加深流动性、2% Creator。历史费率预览合计 500 bps，含 100 bps 基础费。历史发行费为 0.0005 ETH，gas 单独核算。若工厂最低 LP 份额、HKT 许可、Hook ID、发行费或总费率发生变化，工具会停止供人工复查。
- `--strict` 在正常输出阻断报告后返回退出码 2，普通模式返回 0。参数无效或预检失败返回 1。三种情况都没有发布授权。

## 复算哈希和放行前检查

[测试](test/prepare-hkt.test.mjs)用 Forge ABI 对两个具名结构体重新编码。`argumentsHash` 是参数编码的 Keccak-256，`callHash` 还包含函数选择器 `0x5715d3c2`。同一快照及种子金额下，两种发行人的参数可以完全相同。切换种子金额会改变 `argumentsHash`、`callHash` 和 `reviewHash`。以下对照值仅适用于历史区块 `65129447`。

| 发行样例 | `callHash` |
| --- | --- |
| 150 USDC 等值 HKT | `0xafe2c19bd438cc1921a69f905d396374affc1b2928e09d238079278b45bf464a` |
| 零 HKT | `0xba5970cf18f98775149298251625849be46f9f91a2d7fc204c564dfcf68d5ca9` |

`reviewHash` 额外绑定链、工厂、预览 Hook、发行人、游戏收款人、储备接收人、发行费、区块哈希、原始报价和默认 Hook ID。更换发行人会改变该摘要。该摘要仅用于比对清单，不能作为签名或链上交易凭据。

发布前还需确认预算和种子范围、实际 HKT 数量、`minQuoteSeed`、`lockSeconds`、LP 托管、授权回收和完整费用去向。样例中部分字段为零，不能据此假定已有最低资金或锁仓保证。`example.invalid` 永远是占位符。正式元数据需要单独验证 URI 可达性、内容摘要、名称、符号和图标。使用最终参数重新进行独立分叉复核，经明确批准后再考虑发行。发行完成后以实际 GEM 地址、池和储备持有人进入[合约部署核对](PLAN-INK.md)。

## 元数据草稿

[元数据 JSON](config/gem-metadata.draft.json) 仅用于复核。以正式域名托管时，先验证页面及图标与发布版本一致，再核对内容类型和下载文件的 SHA-256。若使用固定内容地址，需要更新文档并重新核对发行摘要。仓库中的草稿尚未发布为代币 URI，预演继续使用保留的占位域名。

```powershell
Get-FileHash config/gem-metadata.draft.json,frontend/assets/gem-icon.png -Algorithm SHA256
```
