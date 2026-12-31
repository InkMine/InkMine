# Ink Keeper 监测服务

此版本只读，`readOnly: true` 和 `executable: false` 固定。独立的签名代码不打进服务包。安装成功不代表发行、开矿、自动结算或交易广播已获批准。现有五分钟探针及其 SSH 报告账户保持原样。

## 在 Windows 授权

1. 先通过服务商面板轮换任何已经暴露的密码。通过独立控制台核对服务器的 ED25519 主机指纹，确保 Windows OpenSSH 保存的主机记录正确。安装器严格匹配主机记录，不会接受新指纹。
2. 从受信的源码目录运行 `npm ci` 和 `npm run keeper:package`，核对 64 位十六进制的 `packageId`。在项目的本机发布目录中可直接用预先固定版本的启动器。启动器、主机信息和状态回执均留在仓库之外。
3. 先运行 `8-Keeper-Install.cmd`，需要时运行 `9-Keeper-Status.cmd`。安装和新增配置需在本机输入 `Y` 再按回车。也兼容 `YES`，大小写不限。直接按回车会重新提示，输入 `N` 取消。OpenSSH 提示时在本机输入密码。退出码 255 时先看 OpenSSH 提示，主机指纹变更时不要跳过核验。服务状态未知时先查状态再重试。
4. 首次接入 [Telegram 私聊](../../INK-TELEGRAM.md) 才使用 `10-Telegram.cmd`。机器人令牌仅通过本机隐藏输入、Telegram HTTPS 请求与 SSH 标准输入传输。启用后服务可发送故障及恢复通知。配置成功后仍须完成真实投递演练。无需提供钱包或聊天记录。
5. [报价源自检](../../INK-REFERENCE-SETUP.md) 通过后，可用下列 `reference` 命令给发行前服务添加报价测试。须提供公开配置文件路径。该入口不会批准生产报价。已存在的配置禁止通过启动器覆盖。

手动命令中的大写参数为占位符。每次只执行所需的一项。

```text
node ops/keeper/windows.mjs install HOST PORT PACKAGE_ID
node ops/keeper/windows.mjs status HOST PORT PACKAGE_ID
node ops/keeper/windows.mjs telegram HOST PORT PACKAGE_ID
node ops/keeper/windows.mjs reference HOST PORT PACKAGE_ID OPERATOR_JSON
```

安装使用固定文件清单和逐项哈希。请在受信设备核对源码和发布版本，摘要不能证明作者身份。连接使用原有 SSH 服务。无远程软件包下载、端口开放或 SSH 授权变更。Debian 12 需要 systemd、CA 证书、支持项目运行时 API 的 Node.js（最低 18.20，生产应选仍受支持并持续更新的版本）及正常 DNS 和 HTTPS 出站。版本发布到 `/opt/inkmine-keeper/releases`，当前软链接为 `current`。启用前用临时用户断网自检。激活失败尝试恢复上一版本及服务配置，回滚失败保留恢复目录并提示人工处理。

## 如何判读结果

- 首次安装约每 20 秒核对两台 Ink RPC 的共同区块与哈希，以及三个 Quicknet 镜像中至少两个对同一轮签名的共识。它只说明镜像传输一致。结算证明还需由矿场验证器检查。约每五分钟直接检查 HKT 和 QUOTRON 的链上报价路径，并核验已配置的 Telegram 私聊及可选的独立报价端点。失败后约一分钟复查。
- `prelaunch` 表示尚未配置真实矿场。此时 `ok` 仅表示已启用的检查正常，未接入的报价与通知分别显示 `reference: false` 和 `telegram: false`。这两个布尔值只代表是否已配置。`telegramCheck: verified` 表示服务已核对机器人和目标私聊。`routeCheck: ok` 表示现有兑换路径可返回非零报价。
- `degraded` 表示启动尚未完成、出现异常或通知投递失败。安装验收只证明进程持续写入新心跳，初次显示降级时等待一次完整巡检并复查。管理员可在 VPS 执行 `/opt/inkmine-keeper/current/status.sh`。Windows 用户在本机发布目录查看 `Keeper-status.json`，以 `updatedAt` 判断时间，旧回执不能证明当前在线。
- 管理员在 VPS 查看 `/var/lib/inkmine-keeper/health.json` 的 `active` 与 `delivery` 字段。服务按部署与私聊保存告警状态，连续异常默认每 15 分钟提醒。投递未确认会重试，网络超时可能造成重复。须另行监测主机和心跳，整机掉线时自身无法发出通知。

## Windows 退出码

`Keeper-last-operation.json` 保存最近一次运行的操作名、时间和退出码。失败不会覆盖上次成功的 `Keeper-status.json`。请先核对两个文件的时间。退出码 0 仅表示安装或查询命令成功，具体功能状态以回执为准。

| 退出码 | 处理 |
|---|---|
| 31、32 | 服务器缺少当前安装，或版本不匹配。重新使用 8 号脚本。 |
| 33、39 | 进程、心跳或安装过程异常。查看上方错误与回滚提示，再用 9 号脚本核验。 |
| 35、36 | 上传不完整或哈希不一致。校验本机发布版本和 SSH 连接。 |
| 37 | 已经配置，不会覆盖。用 9 号脚本检查现有结果。 |
| 41 | 本机取消，未进入远程操作。 |
| 42、43 | 检查本机令牌格式、专用机器人及一次性私聊挑战。 |
| 47 至 60 | 按 [Telegram 连通性与私聊说明](../../INK-TELEGRAM.md) 排查本机网络、机器人身份和配对消息。 |
| 255 | 检查 SSH 连接、主机指纹和本机输入的密码。 |

## 主网合约部署后

配置目录 `/etc/inkmine-keeper` 属于 root，权限 0700。可选文件为 root 持有的 0600 普通文件，禁止软链接。经 systemd 的 LoadCredential 交给非特权服务进程。配置变化需重新执行安装器以更新凭据清单。删除或轮换凭据时先停止服务，离线保留原配置并完成验证。已泄露的令牌须先撤销。

- `telegram.json` 由本机配对工具生成。无需提供任何 SSH 之外的管理权限给机器人。
- `observer.json` 只能含 `deployment` 和 `baseline`。前者按 [Keeper 清单](../../KEEPER-REHEARSAL.md) 填写真实地址、代码哈希和市场。后者为已人工审查的 `chainId`（57073）、`keeper`（校验和地址）、`block`（区块高度）、`hash`（小写区块哈希）、`nextNonce` 和 `reviewed`（true）。先核对最终确认、待处理和历史交易，禁止用当前 nonce 覆盖悬而未决的回执。
- `reference.json` 在观察模式仅接受经独立性审查的正式策略。切换模式时应移除预检配置或替换为正式配置。没有合格报价时暂停依赖该报价的交易。若需链上全面停止购买，由 Owner 使用购买暂停。
- `observer` 约每 5 秒检查一次。对具备条件的轮次或抽奖优先在两台 RPC 以 `eth_call` 模拟一次证明。进程不会推进起始 nonce、补签、重发或自动清理未决交易。基准改变后需人工复核。该模式适合启用签名前的观察期。

[执行侧准备和放行要求](../../INK-OPERATOR.md) 单独验收。签名服务上线时须由持久交易日志驱动，固定基准的只读观察器不能代替交易日志。
