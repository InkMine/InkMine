# 给 InkMine 添加邮箱登录和内嵌钱包

**当前状态**　InkMine 可以连接浏览器钱包。Privy 尚未启用，网站没有加载 Privy SDK。创建应用后，还要由开发者接入登录组件并重新发布，玩家才能用邮箱登录。

如果你只需要让玩家从已安装的钱包中选择一个，直接使用网站的钱包选择器即可。下文适用于希望让没有安装钱包的玩家也能登录的情况。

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

## 第二步　接入现有网站

InkMine 目前使用原生 JavaScript 和 ethers v6。建议把 Privy 登录做成独立的小组件，只在玩家选择该入口时加载，其余页面和浏览器钱包继续使用现有流程。下列代码是接入示例，仓库中尚未安装这些依赖。

在独立组件中按 [React SDK 安装说明](https://docs.privy.io/basics/react/installation)和 [Provider 配置](https://docs.privy.io/basics/react/setup)接入 React、`@privy-io/react-auth` 和 `viem`。使用 Privy 自带的登录弹窗，可按以下方式配置。

```jsx
import { PrivyProvider } from "@privy-io/react-auth";
import { inkSepolia } from "viem/chains";

export function LoginRoot({ appId, clientId, children }) {
  return (
    <PrivyProvider appId={appId} clientId={clientId} config={{
      loginMethods: ["email"],
      defaultChain: inkSepolia,
      supportedChains: [inkSepolia],
      embeddedWallets: { ethereum: { createOnLogin: "users-without-wallets" } }
    }}>
      {children}
    </PrivyProvider>
  );
}
```

- 仅启用 [Ink Sepolia](https://github.com/wevm/viem/blob/main/src/chains/definitions/inkSepolia.ts)，链 ID 为 `763373`。使用自定义网络时参照[官方 EVM 配置](https://docs.privy.io/basics/react/advanced/configuring-evm-networks)。拒绝在 Ink 主网 `57073` 发起测试交易。
- `users-without-wallets` 会在使用 Privy 弹窗登录、且用户尚无钱包时创建钱包。若自行实现验证码登录页面，要单独处理钱包创建。详见[自动创建钱包的条件](https://docs.privy.io/basics/react/advanced/automatic-wallet-creation)。
- 登录完成后等待 `useWallets()` 就绪，按玩家选择的地址找到钱包。调用 `await wallet.switchChain(763373)`，再用 `await wallet.getEthereumProvider()` 取得 EIP‑1193 provider。将它交给 InkMine 的钱包连接入口，由现有 `ethers.BrowserProvider` 读取网络、地址和签名者。详见[Privy 与 ethers v6](https://docs.privy.io/wallets/using-wallets/ethereum/web3-integrations)。退出或切换账号时清空旧连接，重新核对地址和链 ID。
- 如果希望全程使用原生 JavaScript，官方也提供 [JS Core SDK](https://docs.privy.io/recipes/core-js)。官方要求使用前先联系 Privy 团队。该方案需要 App ID 和 Client ID，并由开发者处理登录界面、钱包 iframe 和消息通信。

### 把登录组件接到钱包选择器

组件准备好后注册下面的接口。`loginAndPickWallet` 是组件自行实现的异步函数，负责打开登录弹窗、等候登录和钱包列表就绪、返回玩家选中的 Privy 钱包。取消时应中止连接。`logout` 使用 Privy SDK 的退出方法。

```js
export function registerInkMinePrivy(loginAndPickWallet, logout) {
  const bridge = {
    async connect() {
      const wallet = await loginAndPickWallet();
      if (!wallet) throw new Error("已取消登录");
      await wallet.switchChain(763373);
      const provider = await wallet.getEthereumProvider();
      const chain = await provider.request({ method: "eth_chainId" });
      if (BigInt(chain) !== 763373n) throw new Error("请切换到 Ink Sepolia");
      return provider;
    },
    async disconnect() {
      await logout();
    }
  };
  window.inkMinePrivy = bridge;
  return () => {
    if (window.inkMinePrivy === bridge) delete window.inkMinePrivy;
  };
}
```

在选择器检查可用钱包前注册接口，将 SDK 加载和登录放在 `connect()` 内按需执行。组件卸载时调用返回的清理函数。保留浏览器原有的 `window.ethereum` 供其他钱包使用。

## 第三步　在测试网验收

1. 用未安装钱包的浏览器打开网站，确认只在点击邮箱登录后才出现 Privy 弹窗。完成验证码登录，核对钱包地址和 Ink Sepolia 网络。退出再用同一账号登录，确认地址一致。
2. 新内嵌钱包与原浏览器钱包可能是不同地址。旧地址的 GEM、质押、永久销毁记录和奖励不会自动转移。先确认地址，再给它准备少量测试 ETH 和游戏测试 USDC。
3. 测试取消授权和拒绝交易，确认没有新增部署记录。随后用最小测试金额完成一轮，检查授权额度、合约地址、交易回执和 Explore 记录。
4. 保留浏览器钱包入口，验证取消邮箱登录、网络错误、切换账号及退出后都不会继续使用上一个地址签名。若登录窗口打不开，先核对 App ID、域名、客户端覆盖设置和 Email 开关。
