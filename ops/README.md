# InkMine 在 Debian 12 上的只读探针

服务每 5 分钟调用一次[仓库探针](../scripts/probe-ink.mjs)，读取 Ink 主网 57073 的两个公共 RPC 和三个 Quicknet 镜像。探针检查链 ID、区块新鲜度和同高度哈希，核对固定轮次 20,791,007 的历史证明。它无法衡量新证明的发布延迟或验证 BLS 签名。不会启动 Keeper、买入代币、签名、监听端口或读取钱包。

## 安装或更新

只复制审核过的 `ops/` 和 `scripts/probe-ink.mjs`，保留相对路径及 LF 换行。不要复制钱包、环境文件或整个工作目录。安装时使用有管理权限的账户，以下命令从两目录的共同上级执行。已是 root 时省略 `sudo`。

```sh
sudo apt-get update
sudo apt-get install --no-install-recommends nodejs ca-certificates
/usr/bin/node --version
timedatectl status
/usr/bin/node --test ops/probe.test.mjs
sudo sh ops/install-probe.sh
```

[Debian 12 的 nodejs 软件包](https://packages.debian.org/bookworm/nodejs)提供本探针所需的 API。安装器检查 `/usr/bin/node` 至少为 18.20，支持 fetch 和 AbortSignal.timeout。保持系统安全更新。无需 npm 安装。单独部署应用或 Keeper 时仍遵守其独立的运行时要求。

安装器使用 root 持有的只读文件，在 `/usr/local/lib/inkmine-probe/` 和 `/etc/systemd/system/` 更新探针及同名服务。重复执行会重启定时器并立即再采样一次。[动态账户](https://manpages.debian.org/bookworm/systemd/systemd.exec.5.en.html)运行时使用空环境。仅需出站 DNS 和 HTTPS，确保时钟已同步。未改动其它服务、网络策略或系统日志保留设置。

## 验证和汇总

```sh
systemctl list-timers --all inkmine-probe.timer
sudo journalctl -u inkmine-probe.service -n 10 --no-pager -o cat
sudo journalctl -u inkmine-probe.service --since '24 hours ago' --no-pager -o cat |
  /usr/bin/node /usr/local/lib/inkmine-probe/ops/probe.mjs --report
```

正常采样的 oneshot 服务结束后显示 inactive，定时器应为 active。单次异常退出码 2，首次安装的最后一步也会报错，已启用的定时器仍在下个 5 分钟整点重试。先看日志中的 `heads`、`commonBlock` 和 `quicknet`，区分链头过期、哈希冲突和镜像失联。默认不发送外部通知。

汇总窗口包含当前和此前 287 个 UTC 五分钟时段。重复采样计入成功率和延迟统计，但不会抵消空缺时段。查看 `missingSlots`、`successPercent` 和各端点的 p95。完整且无异常显示 `ok`，有漏采显示 `partial`，任一异常显示 `degraded`。后两种退出码均为 2。无记录或格式损坏退出码为 1。启动初期、整点采样尚未结束、重启后日志丢失或轮转均可能导致漏采。持久化取决于系统 journal 配置，建议保留导出的报告。

## 暂停和恢复

```sh
sudo systemctl disable --now inkmine-probe.timer
sudo systemctl stop inkmine-probe.service
# 恢复定时采样
sudo systemctl enable --now inkmine-probe.timer
```

## Windows 首次安装

先在云服务商面板轮换任何已经公开的登录密码。在服务商 VNC 中运行 `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`，将 SHA256 指纹与本机 OpenSSH 的首次连接提示核对。确认一致后在本机 OpenSSH 窗口输入新密码。若不一致，停止连接并向服务商核对。

在项目根目录执行以下命令。示例地址和端口须替换为自己的机器。程序使用 Windows OpenSSH，经 SSH 传输五个固定的公开文件，按需安装 Debian 的 Node.js 和证书包。它不持久化登录密码、不新增 SSH 密钥、不传输本机配置、钱包或 Git 历史。

```powershell
node ops/windows-probe.mjs install 192.0.2.1 22
node ops/windows-probe.mjs report 192.0.2.1 22
```

首轮安装后核对定时器为 active。24 小时前出现 partial 属于样本不足。此服务不执行真实交易。

### Windows 提示 255 时如何判断

程序先执行 [OpenSSH 的 `ssh -G`](https://man.openbsd.org/ssh.1#G) 在本机检查配置。自检通过后才连接服务器。旧版启动器遗漏了 [Windows OpenSSH 使用的 `ProgramData`](https://learn.microsoft.com/en-us/windows-server/administration/openssh/openssh-server-configuration)。在 Windows OpenSSH 9.5p2 上可以复现连 `ssh -V` 都无输出并返回 255 的情况。新版保留该变量并让 OpenSSH 直接使用当前终端。

- 若提示「本机 OpenSSH 自检失败」，先在普通 PowerShell 中执行 `ssh -V`、`$env:ProgramData`，检查 OpenSSH 客户端和系统环境。
- 若自检通过后出现连接超时，请核对面板中的 IP、SSH 端口及实例状态。若显示 `Permission denied`，请核对面板设置的账户和登录方式。指纹不符时停止连接，向服务商核实。
- 255 本身不能证明密码输入错误。不要在聊天中提供密码、私钥或完整日志。

## 可选的只读报告授权

运维人员可单独启用 [OpenSSH 固定命令及 restrict 限制](https://man.openbsd.org/sshd.8#AUTHORIZED_KEYS_FILE_FORMAT)。前提是本机已验证主机密钥，探针正在运行。以下示例中的地址与端口需要换成本机已经确认的服务器。只生成一把专用密钥，已有时跳过生成步骤，不得覆盖已有密钥。

```powershell
New-Item -ItemType Directory -Force "$HOME/.inkmine/ops" | Out-Null
ssh-keygen -t ed25519 -f "$HOME/.inkmine/ops/inkmine-report" -C inkmine-report-only
node ops/viewer.mjs grant 192.0.2.1 22
node ops/viewer.mjs read 192.0.2.1 22
```

`grant` 需要本机交互式授权，只发送公钥与安装脚本。登录账户 `inkmine-report` 只允许请求 `report`，没有日志组权限，不能修改授权文件。独立服务 `inkmine-publish` 每五分钟在计划采样后一分钟生成最近 24 小时的 JSON 摘要。检查摘要时间和缺失窗口，SSH 退出码 0 仅代表成功读取文件。摘要可用性不决定探针是否继续工作。

`read` 使用固定身份、已知主机、批处理模式，不调用代理或提示口令。无人值守读取需由本机权限妥善保护专用密钥。需要口令保护时可另用交互式 OpenSSH 客户端读取。禁止把这把密钥加入 root 或其他账号。更换公钥前先在服务器管理终端撤销旧授权。

```sh
sudo rm -f /var/lib/inkmine-report/.ssh/authorized_keys
sudo systemctl disable --now inkmine-summary.timer
```

撤销后原采样定时器继续运行。变更服务、安装 Keeper 或调整访问权限仍须另行授权。
