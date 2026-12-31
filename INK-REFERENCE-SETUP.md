# 接入外部净到账报价源

**主网状态仍为 BLOCKED。** 当前代码能校验按笔签名的报价，尚未验收供应方、签名公钥或 GEM 真实市场。自检不连接钱包，不生成交易，也不代表批准上线。

## 直接查看 Ink 主网兑换报价

运行 `npm run check:uniswap`，无需交易 API 密钥。脚本读取两个节点的共同区块，校验 [Uniswap v4 官方部署](https://developers.uniswap.org/docs/protocols/v4/deployments) 中的管理器和 StateView，按指定交易量调用链上 Quoter，输出各段的池 ID、费率、Hook 和模拟结果。默认分别用 0.24、0.12 和 5 USDC 检查三笔路径。它们是测试样本，不能直接用作生产交易限额。

| 用途 | 兑换路径 |
|---|---|
| 矿工、Motherlode | USDC → HKT，Uniswap v4 |
| QUOTRON | USDC → 原生 ETH，Uniswap v4。原生 ETH → QUOTRON，Calamari |
| GEM 回购 | USDC → HKT → GEM，待 Hookit 市场绑定核实后通过 Uniswap v4 报价 |

使用 `npm run check:uniswap -- --deployment public.json` 可核对已部署的真实预算。GEM 尚未发行时返回 `skipped`。发行后可根据公开发行交易核对 GEM 合约、`launchId` 和 `poolId`，再从工厂读取并验证池参数及方向。报价不代表多笔串行执行的实际净到账。双节点读取同一池只验证一致性，仍须为自动购买独立核价。

## 需要准备什么

| 交付项 | 验收方法 |
| --- | --- |
| 获准调用的 HTTPS 端点与固定 `sourceId` | 与供应方确认域名、路径、费率、配额、超时、故障联系人及数据使用许可。按既定范围限制出站网络与 DNS 解析。 |
| 报价专用 Ed25519 公钥 | 让供应方通过第二条可信渠道确认公钥。只收 44 字节 SPKI DER 的标准 Base64。签名私钥留在供应方。 |
| [签名协议](INK-REFERENCE.md)与下面的预检扩展 | 供应方需按 Ink 链 57073 的指定区块、路径、池和每笔 USDC 输入金额，返回扣除费用、价格影响及相关 Hook 税后的最终代币净到账原始单位。 |
| 数据和定价说明 | 记录上游市场、采集方式、时间窗口、异常行情拒报规则、流动性缺口、费用模型、故障与公钥轮换流程。独立复核并留档。 |
| 发行后的主网公开部署清单 | 在受控配置中核对六个地址、五个运行时代码哈希和 Hookit 市场的 `launchId`、`poolId`。格式见 [Keeper 演练](KEEPER-REHEARSAL.md)。 |

目前没有确认任何现成 API 直接支持这套定制协议。仅有代币美元单价的服务缺少分笔报价，通常还要由供应方或独立运营的适配服务实现净额模型和签名。现有客户端仅支持无凭据 HTTPS GET。若服务需要 API 密钥，先另行设计受限代理和访问策略。请勿将密钥写入 URL、示例文件或聊天。

### 如何筛选上游

[Uniswap Trading API 的支持网络](https://developers.uniswap.org/docs/trading/swapping-api/supported-chains) 包括 Ink。具体交易对、Hook 支持和报价时效仍需逐笔验证。记录每笔返回的池和路径，与本地路径比较。若两者最终依赖同一池的即时价格，只能做一致性检查。独立性评估还要看不同市场、可执行深度或独立估值模型的证据。[Uniswap 的预言机说明](https://developers.uniswap.org/docs/protocols/v3/concepts/price-oracles) 指出 v4 没有内置价格预言机。不能默认上线后立即拥有 GEM 的可信历史均价。

### 可以发给供应方的技术需求

> Can you provide independently estimated net token receipts for exact USDC input amounts on Ink (chain 57073), pinned to the requested block hash and pool IDs? We need separate quotes for two USDC → HKT orders, USDC → native ETH → QUOTRON, and after launch USDC → HKT → GEM. Please include price impact, both hops’ fees and applicable hook taxes. Can you support our two Ed25519 signing domains, a 4.5-second HTTP timeout, and fresh short-lived responses? Please describe your underlying markets, how you handle shallow liquidity and abnormal prices, refusal conditions, pricing, rate limits and key rotation. Please send only your public endpoint, source ID and Ed25519 SPKI public key, and confirm the key over a separate channel.

## 1. 离线检查

在已安装项目依赖的仓库根目录中运行。以下命令不需要外部服务。无参数时脚本只打印帮助。

```sh
node scripts/check-ink-reference.mjs --template
node --test test/check-ink-reference.test.mjs test/ink-reference.test.mjs test/ink-quotes.test.mjs
```

将以下四字段模板保存到仓库外的 `operator-test.json`，使用已获准测试的真实公开参数替换占位内容。保持 `independenceReviewed` 为布尔值 `false`。示例域名和公钥不可用。

```json
{
  "sourceId": "provider-test",
  "endpoint": "https://quotes.example.invalid/ink",
  "publicKey": "<44-byte Ed25519 SPKI DER in standard Base64>",
  "independenceReviewed": false
}
```

```sh
node scripts/check-ink-reference.mjs --validate /path/to/operator-test.json
```

`config-only` 仅说明配置格式符合客户端规则。该步骤无法核实公钥归属、服务可用性和价格独立性。所有 JSON 输入只接受不超过 16 KiB 的常规文件，使用 UTF-8。

## 2. GEM 发行前

下面两条命令需要联网。第一条仅查询配置中的两个公开 Ink RPC，在共同区块模拟实际兑换路径。第二条还会向指定供应方发送一次预检请求，运行前请确认对方允许测试及相关费用。

```sh
node scripts/check-ink-reference.mjs --paths
node scripts/check-ink-reference.mjs --prelaunch /path/to/operator-test.json
```

| 顺序 | 订单 | 固定样本 USDC | 输入原始单位 | 路径 |
| --- | --- | ---: | ---: | --- |
| 1 | miner | 0.24 | 240000 | USDC → HKT |
| 2 | motherlode | 0.12 | 120000 | USDC → HKT |
| 3 | prize | 5 | 5000000 | USDC → 原生 ETH → QUOTRON |

每次报价都先核对双节点区块和本地路由。使用两笔不同金额检查 HKT 分笔处理。原生 ETH 使用零地址。GEM 尚无市场时省略整个回购订单，不会虚构部署地址。固定样本只用于接入测试，不改变链上购买门槛。

**供应方预检扩展**沿用[正式协议](INK-REFERENCE.md)的 HTTPS、请求摘要、随机挑战、输出顺序、编码与时效规则，作以下调整。

- 请求字段依次为 `domain`、`sourceId`、`challenge`、`chainId`、`block`、`hash`、`timestamp`、`orders`。省略 `deployment`。订单固定为表中三笔，每笔字段仍为 `name`、`input`、`path`、`pools`。
- 预检域固定为 `InkMine/net-output/prelaunch/v1`。签名消息为 UTF-8 编码的 `"InkMine/net-output/prelaunch/v1\n" + JSON.stringify(quote)`，域后使用一个实际 LF 字节。正式域保持 `InkMine/net-output/v1`。两类签名不能混用。
- 提供方应只为已支持的域和路径报价。若定价不可用，拒绝整批并返回错误，禁止沿用缓存中的旧签名。服务端收到的请求中不含本地模拟输出。

## 3. 发行后按实际金额复测

独立审核通过后由运营方另建受控配置 `operator-reviewed.json`，复核端点和公钥，将 `independenceReviewed` 设为 `true`。预检成功不会自动修改任何配置。未完成审核时保持购买暂停。

```sh
node scripts/check-ink-reference.mjs --observed /path/to/operator-reviewed.json /path/to/deployment.json
```

本模式核对双节点状态、合约代码与绑定、本地和链上购买策略。只测当前符合条件的实际预算。若存在 GEM 回购预算，还须有已核验的 GEM/HKT 市场。HKT 分配中暂略 HKT，购买暂停、入场暂停、退役、结算及退款处理中暂缓检查。没有可测订单时返回 `idle`，不伪造测试金额。运行前后无需为这项诊断专门转账或开放挖矿。

本次检查的范围以 `orders` 为准。若结果缺少 `buyback`，本次没有验收 GEM。建议按不同金额、时段、链上费用与市场波动重复观察，记录每条路径的偏差及实际成交复核结果。报价器和真实交易执行上下文可能存在差异，仍需在独立的上线检查中完成合约模拟、回执和净到账核对。

## 4. 如何判断结果

| 状态或错误码 | 含义和处理 |
| --- | --- |
| `paths-only` | 双节点本地模拟完成，尚未访问报价方。 |
| `matched` | 本次列出的订单验签、金额、区块、时效、偏差通过。正式模式另检已有链上限价和共用 HKT 下限。 |
| `idle` | 暂无合格样本或当前状态不适合检查，退出码 2。 |
| `INVALID_CONFIGURATION` | 检查模式、四字段配置、签名公钥或主网公开清单。 |
| `RPC_OR_DEPLOYMENT_INVALID`、`LOCAL_QUOTE_UNAVAILABLE`、`BLOCK_CHANGED_OR_STALE` | 检查节点共识、合约绑定、市场、策略、区块时间和本地模拟。重新采样。 |
| `SIGNATURE_INVALID`、`REQUEST_MISMATCH`、`OUTPUTS_INVALID`、`ENVELOPE_INVALID` | 请供应方核对签名域、公钥、原始请求摘要、紧凑 JSON 和分笔金额顺序。 |
| `SOURCE_UNAVAILABLE_OR_INVALID`、`STALE` | 检查服务连通性、响应编码、双方时钟及有效期。 |
| `DEVIATION`、`BOUNDS_INCOMPATIBLE` | 逐笔检查偏差、费用、市场深度、HKT 共用保护和已有链上限价，保留原有保护。 |

`failed` 退出码为 1，其余成功执行的命令均为 0。只看退出码无法区分模板、配置检查、本地模拟和签名匹配。程序应同时核对 `mode`、`status` 与 `orders`。按原始整数比较 `abs(localOutRaw − referenceOutRaw) × 10000 ≤ referenceOutRaw × 200`。偏差允许到 2%，显示的 `deviationBpsCeil` 向上取整。签名到期须剩余超过 5 秒。

```js
import {checkInkReference} from "./scripts/check-ink-reference.mjs";

const report = await checkInkReference({mode: "prelaunch", operator});
const probePassed = report.mode === "prelaunch" && report.status === "matched";
```

所有结果都带 `executable:false` 和 `productionApproved:false`。独立观察程序可记录诊断，不能将结果作为交易参数或正式参考价复用。Keeper 正式审批时必须重新采集、验签和模拟。

## 价格独立性的边界

双 RPC 可以核对链上读数。若两个 RPC 和供应商都只复制同一个池在同一区块的现价，三者仍可能同时受到异常行情影响。新发 GEM 只有一个交易池时，无法凭第二个签名者获得第二个真实市场。独立计算历史时窗价格、核对流动性和价格影响、设置异常拒报条件可以补充观察，但仍共享市场风险。HKT 或 ETH 的其他行情也无法单独证明 GEM、QUOTRON 的合理净额。

若供应方无法解释对目标代币的独立估值依据，保持受影响购买暂停，并记录尚未覆盖的路径。任何提供方换源、换钥或方法变更均应重新核验。不要为通过验收而自行签署本地模拟结果。
