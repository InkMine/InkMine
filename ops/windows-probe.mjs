// This interactive launcher only sends the five public probe files, even from a dirty checkout.
import {readFileSync} from "node:fs";
import {isIP} from "node:net";
import {spawnSync} from "node:child_process";
import {gzipSync} from "node:zlib";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

export const files = [
  "scripts/probe-ink.mjs","ops/probe.mjs","ops/install-probe.sh",
  "ops/inkmine-probe.timer","ops/inkmine-probe.service"
];

export function remoteCommand(mode) {
  if(mode==="report") return "set -eu\nsystemctl is-active inkmine-probe.timer\njournalctl -u inkmine-probe.service --since '24 hours ago' --no-pager -o cat | /usr/bin/node /usr/local/lib/inkmine-probe/ops/probe.mjs --report";
  if(mode!=="install") throw Error("Choose install or report");
  const lines=[
    "set -eu", "export PATH=/usr/sbin:/usr/bin:/sbin:/bin", "umask 077",
    ". /etc/os-release", '[ "$ID" = debian ] && [ "$VERSION_ID" = 12 ] && [ "$(id -u)" = 0 ] || exit 1',
    'work=$(mktemp -d /tmp/inkmine-probe.XXXXXXXX)', 'cd "$work"', "mkdir scripts ops",
    "trap 'rm -f "+files.join(" ")+" && rmdir scripts ops && cd / && rmdir \"$work\"' EXIT"
  ];
  for (const name of files) {
    const data=readFileSync(new URL("../"+name,import.meta.url),"utf8").replaceAll("\r\n","\n");
    const archived=gzipSync(data).toString("base64");
    lines.push("printf %s '"+archived+"' | base64 -d | gzip -dc > "+name);
  }
  lines.push("if ! command -v node >/dev/null || [ ! -s /etc/ssl/certs/ca-certificates.crt ] || ! /usr/bin/node -e 'const [m,n]=process.versions.node.split(String.fromCharCode(46)).map(Number);process.exit(m>18 || (m===18 && n>=20) ? 0 : 1)'; then",
    "  apt-get update", "  DEBIAN_FRONTEND=noninteractive apt-get install --no-remove --no-install-recommends -y nodejs ca-certificates", "fi",
    "rc=0", "sh ops/install-probe.sh || rc=$?", "systemctl is-active inkmine-probe.timer",
    "journalctl -u inkmine-probe.service -n 5 --no-pager -o cat", 'exit "$rc"');
  const script=lines.join("\n");
  if(script.length>28000) throw Error("Bundle too large for a Windows command");
  return script;
}

export function sshArgs(host,port,mode){
  if(isIP(host)!==4 || !/^[1-9][0-9]{0,4}$/.test(port) || Number(port)>65535) throw Error("Invalid IPv4 address or port");
  return ["-T","-F","none","-o","StrictHostKeyChecking=ask","-o","HostKeyAlgorithms=ssh-ed25519",
    "-o","ForwardAgent=no","-o","NumberOfPasswordPrompts=1","-o","ConnectTimeout=12",
    "-p",port,"root@"+host,remoteCommand(mode)];
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    const [mode,host,port]=process.argv.slice(2);
    const args=sshArgs(host,port,mode);
    if(process.platform!=="win32" || process.argv.length!==5 || !process.stdin.isTTY || !process.stdout.isTTY)
      throw Error("Open this launcher in your own Windows terminal.");
    console.log("InkMine 只读监测  "+host+"  "+port);
    console.log("先在服务商面板重置已暴露的密码。首次连接请核对 ED25519 指纹。");
    console.log("服务商 VNC 控制台核对命令   ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub");
    console.log("相符才输入 yes。密码仅在 OpenSSH 的 password 提示下输入，不会回显。");
    console.log(mode==="install"?"即将安装 Debian 12 只读探针、缺失的 Node.js 与证书。不会配置钱包或开放端口。":"读取探针报告，未满一天可显示 partial。");
    const child=spawnSync(join(process.env.SystemRoot,"System32","OpenSSH","ssh.exe"),args,
      {shell:false,stdio:"inherit",env:{SystemRoot:process.env.SystemRoot,USERPROFILE:process.env.USERPROFILE,TEMP:process.env.TEMP}});
    if(child.error || child.status===null) throw Error("OpenSSH failed to start");
    if(child.status!==0) console.error("请留意上面的 SSH 或采样结果，退出码",child.status);
    process.exitCode=child.status;
  } catch(e) {console.error(e.message);process.exitCode=1;}
}
