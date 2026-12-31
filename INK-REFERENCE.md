# Keeper 独立参考报价候选接口

[只读客户端](scripts/ink-reference.mjs)核对独立来源返回的净到账数量，并将结果交给[既有报价审查](scripts/ink-quotes.mjs)。当前没有配置已获授权的报价服务或公钥。仓库不提供报价服务器，接入前要与实际提供方确认下面的协议。客户端不创建交易、不访问钱包、不广播。

**签名只能验证消息与本地固定公钥的关系。** 两个 RPC 读取同一个池仍可能得到同一个异常价格。上线前需要核对提供方、定价数据来源、抵御异常价格的措施、费用及滑点模型，确认它能够独立估算各笔实际金额在目标合约中的净到账。仅复制本地池的即时报价无法满足该要求。审核过期、来源变化或公钥更换时，先停用来源再复核。

## 调用

由运营方在独立受控配置中固定以下四个字段。禁止从待验证的响应、任意用户请求或公开部署清单自动接受这些字段。

| 字段 | 含义 |
| --- | --- |
| `endpoint` | 经批准的 HTTPS 服务地址，标准端口，无凭据、查询参数或片段。运营环境还应限制实际出站目标和 DNS 解析范围 |
| `sourceId` | 最长 64 字符，以小写字母或数字开头，其余允许小写字母、数字、点、下划线和短横线 |
| `publicKey` | 独立渠道核对过的 Ed25519 公钥，44 字节 SPKI DER 编码后转为标准 Base64 |
| `independenceReviewed` | 完成独立性审核后由本地授权配置设为布尔值 `true`。客户端不接受远端自报的审核结果 |

```js
import {createInkReferenceClient} from "./scripts/ink-reference.mjs";
import {reviewInkQuotes} from "./scripts/ink-quotes.mjs";

async function reviewObservedSnapshot(snapshot, deployment, operatorPolicy) {
  let references = {};
  try {
    const getReferences = createInkReferenceClient(operatorPolicy);
    references = await getReferences({snapshot, deployment});
  } catch {
    return {action:"deferBuys", reason:"Independent reference unavailable"};
  }
  return reviewInkQuotes(snapshot, references);
}
```

使用同一份通过双 RPC 核验的 `observed` 快照，先补齐 `legs` 再请求参考报价。部署清单包含 mine、adapter、vault、gem、autoMiner、keeper 和五份合约运行时代码哈希。可传入 `publicDeployment` 规范化的对象。回购另需 `market.launchId` 和 `market.poolId`。这些参数必须来自本地审核过的部署信息。

只有正在审查的买入队列才需要访问服务。返回的冻结对象只在本轮同一快照中立即使用，不能作为可转交的身份证明或缓存到下一轮。`reviewInkQuotes` 也接受离线演练对象，单独调用时不会重新验签。不要直接传入外部 JSON 提供的 `authenticated` 或 `independent` 标记。异常时推迟买入，结算与退款保持独立。最终决策前仍须复核区块、nonce、已有链上最低到账限制与待确认交易。

## 服务协议

客户端发送 HTTPS GET 请求，唯一参数 `request` 为 UTF-8 JSON 请求原始字节的无填充 Base64URL 编码。请求禁用重定向、凭据和缓存，超时 4.5 秒。只发送公开信息，不传本地报价或交易日志。服务端须将每笔订单按指定区块和实际输入金额独立估算，输出扣除费用、税和价格影响后的代币原始单位净额。

- `domain` 固定为 `InkMine/net-output/v1`。`sourceId` 为本地授权来源。`challenge` 是每次新生成的 32 字节随机数，使用无填充 Base64URL 编码。
- `chainId` 固定为 57073。`block`、`hash` 和 `timestamp` 绑定区块号、哈希和 Unix 秒时间。`deployment` 绑定上述地址、代码哈希以及可用的市场信息，发行 ID 为十进制字符串。
- `orders` 按 miner、motherlode、prize、buyback 排序，略过金额为零的项目。每项包含 `name`、`input`、`path`、`pools`。输入为 USDC 原始单位的十进制字符串。前两项都走 USDC → HKT，必须单独报价。抽奖走 USDC → 原生 ETH → QUOTRON，零地址表示原生 ETH。回购走 USDC → HKT → GEM。路径与池 ID 按实际顺序列出。
- 服务端从收到的原始请求字节计算 SHA-256，使用小写十六进制、不加 `0x`，作为 `quote.requestHash`。不要重新排列请求字段。签名覆盖该摘要，从而同时绑定请求、一次性随机数和上下文。

响应为 HTTP 200，类型 `application/json`，最多 8192 字节。使用紧凑 UTF-8 JSON，无 BOM、额外空白、重复键或尾随换行。下例仅展示一个活跃订单的结构，省略的内容均不可用于验证。

```json
{"quote":{"requestHash":"…","observedAt":1800000000,"validUntil":1800000029,"outputs":[{"name":"miner","out":"12000000"}]},"signature":"…"}
```

提供方对 `"InkMine/net-output/v1\n" + JSON.stringify(quote)` 的 UTF-8 字节做 Ed25519 签名，使用一个 LF 字符作为分隔符。64 字节签名使用标准 Base64 编码。对象字段顺序须与签名时一致。`outputs` 与 `orders` 一一对应且顺序相同。每项只允许 `name` 和 `out`。净额使用正整数十进制字符串，无前导零，必须小于 2¹²⁷。任何一笔缺失、重复或错位都会拒绝整批。

本地快照最多滞后 20 秒，最多超前 3 秒。观察时间不能晚于当前时刻、早于区块时间 3 秒以上或距今超过 30 秒。到期时间最多晚于观察时间 60 秒，收到回复时须剩余超过 5 秒。原有审查仍会限制有效期、检验最多 2% 偏差、核对两笔 HKT 共用下限及链上既有保护。服务响应不能直接放行交易。

## 本地验证

```sh
node --test test/ink-reference.test.mjs test/ink-quotes.test.mjs
```

[离线测试](test/ink-reference.test.mjs)仅使用进程内临时 Ed25519 测试密钥与模拟 HTTPS 响应。它覆盖正常报价、合法签名但偏价、篡改、跨部署和跨路线复用、过期、超大响应及 HTTP 失败。外部服务的可用性、密钥归属和实际定价独立性均未在这些测试中核实。
