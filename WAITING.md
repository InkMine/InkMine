# GEM 已发行、矿场尚未开放时的静态页面

[构建脚本](scripts/build-waiting.mjs) 可以独立生成一页 InkMine 公告。页面显示主网 Ink 57073、GEM/HKT 池、完整的合约地址与池 ID、发行交易、区块和核对时间。会提醒用户零 HKT 开池可能导致无法卖出、不要向代币合约转账、矿场暂未开放。页面不展示报价、倒计时或收益，不包含 JavaScript、钱包、交易、充值或挖矿入口。

## 本机预览

在仓库根目录运行。首次使用通过 `npm ci` 安装依赖，不需要 Forge、RPC 或任何账户信息。

```sh
node scripts/build-waiting.mjs --demo
node --test test/waiting.test.mjs
```

双击输出目录中的 `index.html`，也可把终端打印的 `preview` 文件地址粘贴到浏览器。演示模式标注离线预览，只显示已知的 HKT 地址。GEM 地址、池 ID、发行记录留空，不能将演示页面当成发行公告。

## 发行后准备公开记录

先核实 Ink 主网上发行交易已成功确认，GEM 的合约、供应量、分配、Hookit 发行事件与池初始化记录均符合发行决定，矿场仍未开放。使用独立节点交叉核对区块和回执。保留审核记录，仅将下表列出的公开字段放进仓库外的 UTF-8 JSON 文件，文件上限为 8 KiB。文件不应含签名、私钥、钱包角色、RPC、网址或自定义文案。

| 字段 | 要求 |
| --- | --- |
| `chainId` | 数字 `57073` |
| `gem` | 发行事件中实际 GEM 合约地址。校验格式和混合大小写校验和，拒绝占位地址及配置中的已知地址冲突 |
| `pool` | 与[部署计划](PLAN-INK.md)相同的六字段对象，取自实际的 GEM/HKT 池。按地址升序填 `currency0`、`currency1`。填写数值 `fee`、`tickSpacing`、OpenHook 地址 `hooks` 以及 32 字节池 ID `id`。池键费率与交易税分开记录 |
| `launchTx` | 发行交易的完整 32 字节哈希 |
| `blockNumber` | 发行交易所在的区块高度，正整数 |
| `reviewedAt` | 实际审核时间，UTC 格式 `YYYY-MM-DDTHH:mm:ssZ`，也可带三位毫秒 |
| `miningOpen` | 布尔值 `false`，确认没有开放投入 |
| `reviewed` | 仅在核对上述公开信息和公告内容后填写布尔值 `true` |

```sh
node scripts/build-waiting.mjs --input /path/to/reviewed-launch.json
```

脚本会复算 Pool ID，核对固定的链、HKT 和 OpenHook，拒绝未知字段、重复键、错误地址、未来审核时间或计划外状态。它完全离线，不能证明交易已经发生，也不会自动追踪矿场状态。静态页面只通过用户主动点击的链接打开 Ink 区块浏览器。请在人工预览时核对两个地址、交易、区块链接和完整池 ID。

## 发布边界

每次构建会在 `out/` 下创建新的 `waiting-demo-*` 或 `waiting-review-*` 目录，含 HTML、CSS、自托管图标和字体及其许可。执行 `forge clean` 可能清除这些临时产物。脚本不修改 Sepolia 发布包、网络开关或域名，不执行上传。保留原测试网站和历史领取入口，单独批准公告发布。正式开矿前须另行验证可交互的主网前端、Keeper、资金和回退方案，并同步撤换等待公告。
