# Donate 主网候选组件

双击 [Donate 离线页](frontend/donate-preview/index.html) 即可预览。切换代币、输入金额或点击 Max，在页面下方选择测试场景。演示页面只使用合成数据，禁用网络连接，不读取真实钱包或签名。没有改动线上 Sepolia、主网等待页或静态构建脚本。

## 金额与去向

| kind | 资产 | 奖池 | 单笔范围 | 每钱包每日 | 全局每日 |
| --- | --- | --- | --- | --- | --- |
| 0 | GEM | Motherlode | 0.01–10 | 20 | 100 |
| 1 | HKT | Motherlode | 1–10,000 | 20,000 | 100,000 |
| 2 | QUOTRON | QUOTRON draw | 0.0001–0.1 | 0.2 | 1 |

所有金额按 18 位小数转换为整数。每日上限按累计金额计算，每种代币分别在 UTC 零点重置。实际单笔上限使用 `PrizeVault.donationRoom(kind, account)`。捐赠不增加 Power、抽奖权重或其他权益。

1. 授权对象为 **PrizeVault**，只为本次选定代币授权本次精确金额。示例页只显示合约名称。
2. 捐赠调用对象为 **InkMainnetMine**，参数为 `donate(uint8 kind, uint256 amount)`。GEM 和 HKT 进入矿场的 Motherlode，QUOTRON 进入 PrizeVault。
3. 暂停、退役、封盘、结算或退款时关闭捐赠。已开启抽奖或奖池余额达到 1 QUOTRON 时仅关闭 QUOTRON。显示可用额度不代表签名时仍有效。

## 复用与验证

[donate.js](frontend/donate-preview/donate.js) 提供浏览器全局对象 `InkMineDonation` 和 CommonJS 导出。无需引入负责演示的 [preview.js](frontend/donate-preview/preview.js)。

```js
const {readDonation, previewDonation} = InkMineDonation;
const snapshot = await readDonation({
  kind, provider, mine, vault, account, expectedMine, expectedVault
});
const preview = previewDonation(kind, amountText, snapshot);
```

调用方使用经核验的主网清单提供 `expectedMine` 和 `expectedVault`，以同一个只读 provider 和 `InkMineDonation.abi` 创建合约读对象。读取组件校验链 ID、地址双向绑定、限额和同高度区块哈希。快照超过 20 秒、链或数据异常时不显示可授权金额。账户、链、部署版本或资产切换时须丢弃旧快照。捐赠前仍需独立核对代币、可用余额、已有授权和最新区块的额度及状态。

本组件始终返回 `executable: false`，未提供写合约 ABI、签名或广播入口。正式钱包接入、审批和交易确认需另行验证。单元测试使用模拟的只读合约和区块，不接入 RPC。

```sh
node --test test/donate.test.mjs
```
