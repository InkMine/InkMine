# Keeper 的 Telegram 私聊告警

[scripts/ink-telegram.mjs](scripts/ink-telegram.mjs) 是可选的单向通知模块，默认关闭。它不会读取环境文件、联系人、钱包或签名服务，也不会接收远程管理命令。Telegram 故障不能作为解锁签名、补发链上交易或判定回执成功的依据。

## 先看安装状态

先运行 `8-Keeper-Install.cmd` 完成只读服务安装。检查已有服务时可用 `9-Keeper-Status.cmd`。在本机查看 `Keeper-status.json` 的 `updatedAt` 和 `telegramCheck`。本机没有安装回执时，不能仅靠旧探针断言机器人在线。

| 结果 | 含义与下一步 |
| --- | --- |
| `disabled` | 未加载凭据。初次设置时按下列步骤运行 10 号脚本。 |
| `pending` | 服务刚启动，等待首次巡检后再运行 9 号脚本。 |
| `verified` | 服务成功向 Telegram 核对了机器人身份及目标私聊，无需重新配对。 |
| `failed` | 配置已加载，但身份或私聊核对失败。检查出站网络、令牌是否有效和目标私聊是否可用。 |

验证调用 `getMe` 与 `getChat`，不会读取对话或发送测试通知。验证通过仍需单独验收告警送达。激活服务后，真实异常可能触发通知。

## Windows 配对连通性

10 号脚本在询问令牌前先检查 Telegram 官方 HTTPS 入口。若 Windows 为该域名配置了本机 HTTP 代理，配对连接通过该代理建立 HTTPS 隧道，保留目标证书核验。只允许本机回环地址和无认证的代理配置。其他代理类型会停止操作，不会自动改写系统设置。SSH、VPS 监测和链上 RPC 均不使用这项配对设置。配对客户端只放行身份、webhook、更新和私聊查询。

- 47 表示网络或代理不可用，48 表示 Bot 身份无法确认，50 表示已有 webhook。
- 51 表示暂时没有收到命令。脚本允许在同次配对中等待后再按回车。不要重复发送相同命令。
- 54、55、56 表示过期、时钟偏差或未匹配当前挑战。请同步本机时间，使用最新命令。
- 57 至 60 表示消息历史、来源或私聊身份未通过。不要转发或分享令牌、验证码、配对命令或聊天记录。

## 首次准备

1. 在 Telegram 打开官方 [@BotFather](https://t.me/BotFather)，发送 `/newbot`，按提示选择名称和用户名。为 InkMine 单独建立机器人，勿与群组、客服机器人或其他程序共用。具体流程见 [Telegram 官方建 bot 教程](https://core.telegram.org/bots/tutorial#obtain-your-bot-token)。
2. 只在本机的受保护配置界面输入 BotFather 发给你的 bot token。不要发到聊天、写入仓库、截图、贴到命令行参数或放进浏览器网址。若已泄露，在 BotFather 撤销旧 token，更新本机配置并重新核对接收人。[官方凭据说明](https://core.telegram.org/bots/tutorial#obtain-your-bot-token)
3. 打开自己新建的机器人私聊，确认用户名。可先点一次 Start。在 Windows 双击已生成的 `10-Telegram.cmd`。脚本自动代入服务器、端口和已核对的部署包哈希。在本机提示处输入 bot token，无需手写凭据文件或转发 token。
4. 把本机临时生成的整条 `/start` 加随机码命令发到**自己的机器人私聊**，不要发给 BotFather、群组或第三方。10 分钟内完成核对。机器人不会自动回复。不要把命令或配对结果发给其他人。
5. 配对成功后由配置工具处理接收人 ID。无需提交 Telegram 登录验证码、手机号码或钱包私钥。配对函数不会发送消息。配对后按提示输入 `Y`，等 OpenSSH 提示时输入 VPS 密码。只有服务成功加载配置并显示 `verified`，才算完成核验。

如需核对 Windows 启动器，下面是它调用的命令格式。尖括号表示参数占位符，不要原样输入。使用启动器时无需重复运行。

```text
node ops/keeper/windows.mjs telegram <host> <port> <bundleHash>
```

配对使用 [getMe](https://core.telegram.org/bots/api#getme)、[getWebhookInfo](https://core.telegram.org/bots/api#getwebhookinfo)、[getUpdates](https://core.telegram.org/bots/api#getupdates) 和 [getChat](https://core.telegram.org/bots/api#getchat)。最后一条必须匹配本次尚未过期的私聊挑战。若上次安装失败，允许同一个用户在同一个私聊中保留先前格式正确的挑战和 `/start`。旧挑战不能授权新配对。多人、群聊、转发、编辑、其他消息、已有 webhook、计时异常、重复当前挑战、满 100 条或数量不符都会被拒绝。

失败时检查本机时钟、是否用了专用机器人、是否已有其他服务在轮询，以及消息是否直接来自预期私聊。模块不会删除 webhook、清空队列或修改消息偏移量。若待处理记录混杂且无法核实来源，请使用新的专用机器人。Telegram 的 [更新获取规则](https://core.telegram.org/bots/api#getting-updates) 说明了轮询与 webhook 的关系及更新保存期限。

## 接入约定

模块本身无命令行入口。在同一个本地进程调用，先保持发送关闭。

- `createTelegramPairing()` 生成一次性的只读对象，含 `code`、`command`、`issuedAt`、`expiresAt`。仅向本机操作者短暂展示 `command`。原对象须保留在内存，不能复制或序列化后复用。
- `await discoverTelegramChat({enabled:true, token, pairing})` 仅执行配对检查。成功返回 `{status:"paired", chatId}`，其余返回 `disabled` 或 `failed` 状态。不要打印或记录返回对象。成功使用后同一挑战不能再次配对。
- `isTelegramToken(token)` 和 `isPrivateChatId(chatId)` 校验配置格式。token 使用 BotFather 提供的原文。接收人 ID 使用无前导零的正十进制安全整数字符串。不要填写用户名、群 ID 或手机号。请使用配对结果，手工改成另一个有效私聊 ID 可能使通知送错人。
- `await sendTelegramAlerts(cycle.alerts.events, {enabled, token, chatId})` 适配 [observeKeeperCycle](scripts/ink-operator.mjs) 的事件数组。仅布尔值 `true` 启用投递。不要传入完整的 cycle、观测结果或回执。使用单一通知通道时避免同时启用通用 webhook。
- 每批最多发送一条中文纯文本。仅使用 [固定告警名单](scripts/ink-alerts.mjs) 中的事件码、对应级别、开始或提醒或恢复状态和 UTC 时间。多余字段不会进入正文。钱包地址、余额、交易哈希、RPC 地址和原始错误均不发送。Telegram 仍会接收路由所需的 token、私聊 ID 及告警文本。
- 投递前再次核对私聊类型和 ID。通过 [sendMessage](https://core.telegram.org/bots/api#sendmessage) 发送后，核对回执的目标、发件机器人、消息编号和正文。所有请求固定使用 Telegram 官方 HTTPS 接口，禁止重定向，每个请求超时 6 秒。不要开启会记录完整 URL 或请求体的网络调试日志。
- 返回 `{status, sent}`，状态为 `disabled`、`empty`、`delivered` 或 `failed`。`sent` 统计已获 API 确认的事件数。确认只代表 Telegram 接受消息，无法判定接收人是否已读。失败可能发生在发送后、收回执前。组件不会盲目重发。上层应保留待处理事件，根据事件码、类型和时间去重，不能只看通用 webhook 的检查点。

## 本地测试

```sh
node --test test/ink-telegram.test.mjs
```

测试使用合成 token、私聊和模拟的 `fetchImpl`。不需要真实机器人，也不会访问 Telegram。上线前仍需在获得明确授权后单独验证真实私聊送达。
