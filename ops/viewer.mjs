// Optional local viewer. Only an explicit grant goes through the interactive admin session.
// A normal read pins the existing known host and offers this one dedicated report key.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {homedir} from "node:os";
import {gzipSync} from "node:zlib";
import {isIP} from "node:net";
import {pathToFileURL} from "node:url";
import {runWindowsSsh} from "./windows-probe.mjs";

const payload=["install-viewer.sh","report-shell.sh","publish-summary.sh","inkmine-summary.service","inkmine-summary.timer"];
const identity=join(homedir(),".inkmine","ops","inkmine-report");

export function viewerInstall(publicLine){
  const match=/^ssh-ed25519 ([A-Za-z0-9+/]{68})(?: [^\r\n]*)?$/.exec(publicLine.trim());
  if(!match || !match[1].startsWith("AAAAC3NzaC1lZDI1NTE5AAAAI")) throw Error("Invalid report public key");
  const commands=["set -eu","umask 077",'work=$(mktemp -d /tmp/inkmine-viewer.XXXXXXXX)','cd "$work"',
    "trap 'rm -f "+payload.join(" ")+" && cd / && rmdir \"$work\"' EXIT"];
  for(const file of payload){
    const content=readFileSync(new URL("./"+file,import.meta.url),"utf8").replaceAll("\r\n","\n");
    commands.push("printf %s '"+gzipSync(content).toString("base64")+"' | base64 -d | gzip -dc > "+file);
  }
  commands.push("sh install-viewer.sh "+match[1]);
  return commands.join("\n");
}

export function viewerArgs(mode,host,port,publicLine){
  if (isIP(host)!==4 || !/^[1-9][0-9]{0,4}$/.test(port) || Number(port)>65535) throw Error("Invalid IP or port");
  const shared=["-F","none","-T","-o","StrictHostKeyChecking=yes","-o","ForwardAgent=no","-o","ClearAllForwardings=yes",
    "-o","HostKeyAlgorithms=ssh-ed25519","-o","ConnectTimeout=15","-o","IdentityAgent=none","-p",port];
  if (mode==="grant") return [...shared,"-o","PubkeyAuthentication=no","-o","NumberOfPasswordPrompts=1",
    "root@"+host,viewerInstall(publicLine)];
  if (mode!=="read") throw Error("Expected grant or read");
  return [...shared,"-o","BatchMode=yes","-o","IdentitiesOnly=yes","-o","PreferredAuthentications=publickey",
    "-i",identity,"inkmine-report@"+host,"report"];
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    const [mode,host,port]=process.argv.slice(2);
    if(process.platform!=="win32" || process.argv.length!==5) throw Error("Use the Windows launcher");
    if(mode==="grant"){
      if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error("Interactive approval required");
      console.log("仅添加查看报告的专用账户及定时导出。使用你已确认的主机指纹。");
      console.log("输入 VPS 密码只授权这次安装。不会保存密码、添加 root 公钥或上传钱包。");
    }
    const args=viewerArgs(mode,host,port,mode==="grant"?readFileSync(identity+".pub","utf8"):null);
    const status=runWindowsSsh(args);
    if(status!==0) console.error("报告操作未完成，退出码",status);
    process.exitCode=status;
  } catch(e){console.error(e.message);process.exitCode=1;}
}
