# 发行后双 RPC 核对

[核对脚本](scripts/check-issued.mjs)适用于 Dev 直接调用 Open V3 的单一 GEM/HKT 市场。需要公开的发行交易哈希、Dev 和 Deployer 地址，以及明确选择的种子金额。无真实回执时仅运行[合成测试](test/check-issued.test.mjs)。工具不加载钱包、不签名、不广播，不会改动网页或开放挖矿。

```sh
node --test test/check-issued.test.mjs
node scripts/check-issued.mjs --tx TX_HASH --dev DEV_ADDRESS --deployer DEPLOYER_ADDRESS --zero-seed
```

将大写占位符替换成公开值。若发行时投入 HKT，将 `--zero-seed` 换成 `--quote-seed-raw N`，N 为交易请求的正整数种子金额，使用 HKT 的 18 位原始单位。实际注入值可能更小。工具依据发行交易中的授权使用额、转入池和退回发行人的转账核对差额。

## 核对范围

- 在配置中的两个 Ink RPC 上分别读取链 ID、交易、成功回执和发行区块。检查交易在区块内的位置、日志归属、区块哈希和最终确认高度。任一失败、缺少历史状态、区块变动或两边证据不同都会阻止输出。
- 以历史分叉中观察到的工厂事件识别 GEM 和发行 ID。复算 `launchOpen` 参数、模块配置、发行费，核对 Creator、代币名称、符号、精度、总量、铸币和转账。要求 100,000 GEM 铸给工厂，10,000 转入 PoolManager，90,000 转给 Deployer，且发行区块末 Deployer 仍持有该笔储备。
- 核对工厂 `openInfo` 和 `poolKeyOfMarket`，对照 PoolManager 初始化记录，按排序后的两种资产、费率、tick spacing 和 Hook 地址重算池 ID。若同区块发生影响余额或总量的后续交易，须人工复核。
- 报告列出发行区块哈希、合约代码摘要、交易输入摘要、元数据 URI、申报 FDV 和种子用量。它无法确认最终签批的 FDV、元数据内容、钱包控制权、当前储备、剩余授权或成交深度。这些项目仍需单独复核。

## 交给等待页

成功时完整报告仍为 `BLOCKED`。追加 `--candidate` 可单独输出等待页要求的八个字段。失败时退出码为 1，错误写入标准错误，不输出候选清单。不要将命令直接重定向到线上文件。

候选清单中的 `reviewedAt` 记录工具完成时间，`reviewed` 和 `miningOpen` 均为 `false`。人工比对真实发行凭据、核对上述待办并明确批准后，在独立的发布副本中更新人工复核时间和状态，继续保持挖矿关闭。候选清单本身不能用于放行。
