# InkMine 邮箱登录和内嵌钱包

Ink Sepolia 构建使用 Privy 的公开 App ID `cmyaeoizv00t80gjsqq8gaypx`。选择 **Connect wallet → Continue with email · Privy** 后才下载 SDK。直接选浏览器钱包和本地 Anvil 不会加载 Privy。网站不会要求提供 App Secret 或私钥。

## 先看费用

根据 [Privy 官方价格和计费说明](https://www.privy.io/pricing)，Developer 套餐按最近 30 天有活跃 Privy 会话的用户数（MAU）计费。同一用户反复登录或连接多个钱包，计作一个 MAU。

| 套餐 | MAU | 月费（美元） |
| --- | ---: | ---: |
| Free | 0–499 | 免费 |
| Core | 500–2,499 | 299 |
| Scale | 2,500–9,999 | 499 |

还要留意签名量和交易额。官方列出的每月免费额度包括 50,000 次签名和 100 万美元交易额。FAQ 列出超过 50,000 次签名或 10,000 MAU 后的按量计费规则，含 2,000 美元基础费。建议上线前核对实时价格，内测期间查看用量，接近 500 MAU 前再决定是否升级。链上交易的 Gas 另计。

## 第一步　在控制台创建测试应用

1. 打开 [Privy Dashboard](https://dashboard.privy.io/)，注册或登录。进入 **Applications**，创建应用，名称可填 `InkMine Sepolia`。以后上线主网时另建应用，隔离测试用户和生产配置。详见[创建应用](https://docs.privy.io/basics/get-started/dashboard/create-new-app)。
2. 选中新应用，进入 **Configuration → App settings → Basics**，复制公开的 **App ID**。这个流程不需要创建 App Secret。不要把 App Secret、私钥、助记词或验证码发给任何人，也不要写入静态网页。
3. 进入 **App settings → Domains → Allowed Origins**，填入 `https://inkmine.ink` 并保存。不要附加 `/#mine`、查询参数或页面路径。只有确实使用 `www` 站点时才另加 `https://www.inkmine.ink`。本地联调可在单独的开发应用中加入 `http://localhost:8422`。详见[允许访问的域名](https://docs.privy.io/recipes/react/allowed-domains)。
4. 在 **Authentication** 页面启用 **Email** 并保存，先用邮箱验证码测试。需要 Google 登录时，再按[登录方式设置](https://docs.privy.io/basics/get-started/dashboard/configure-login-methods)启用 Google，并在 **App settings → Advanced** 限制允许的 OAuth 回跳地址。公开开放前建议配置通行密钥或验证器作为第二重验证。
5. 同一个网站使用默认 Web 配置即可。若需单独管理 Web 客户端，在 **App settings → Clients → Add app client** 创建 Web 客户端，检查其域名设置并复制 **Client ID**。客户端配置可覆盖应用配置。详见[客户端设置](https://docs.privy.io/basics/get-started/dashboard/app-clients)。

**完成后交给开发者的只有公开信息**　App ID、可选的 Web Client ID、已保存的域名、选定的登录方式。不要发送包含密钥的整页截图。

## 第二步　构建测试网站

在仓库根目录安装主项目和独立登录组件的锁定依赖。以下命令适用于 PowerShell。

```powershell
npm ci
npm run setup:email
$env:INKMINE_ENV = "ink-sepolia"
npm run build:static
py -3 -m http.server 8422 --bind 127.0.0.1 --directory dist-sepolia
```

测试站允许连接的链 ID 是 763373。浏览器从本地静态文件 `privy.js` 加载 [Privy React SDK](https://docs.privy.io/basics/react/installation)，弹窗只提供邮箱登录。使用默认 Web 客户端。生产环境请单独配置允许域名和应用，勿复用测试网凭证。

组件 [web-auth/privy.jsx](web-auth/privy.jsx) 使用 [Privy 弹窗自动创建钱包](https://docs.privy.io/basics/react/advanced/automatic-wallet-creation)。登录后会等待钱包列表就绪，只选择当前账号关联的首个 Privy 以太坊钱包，切换到 Ink Sepolia 并核对地址，再将 [EIP-1193 provider 交给 ethers v6](https://docs.privy.io/wallets/using-wallets/ethereum/web3-integrations)。签名弹窗保留，玩家自行确认。测试交易仍需要测试 ETH，登录不会自动充值或代付 Gas。

## 第三步　验收

1. 先运行 `npm run test:js`。进入测试页，首次选择浏览器钱包时不应请求 `privy.js`。取消邮箱弹窗后应能重新选择。
2. 使用自己的测试邮箱登录，验证码只在 Privy 弹窗中输入。核对钱包地址和网络，主动断开后重新登录，检查同一账号地址是否一致。
3. 保留测试 ETH 后再测试授权、参与和领奖。切换浏览器钱包或退出账号后，旧账号的余额和签名状态应清除。不要把测试钱包用于主网。
