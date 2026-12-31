// Local interactive operator only. No server credentials in arguments, environment, logs or receipts.
import {join} from "node:path";
import {isIP} from "node:net";
import {pathToFileURL} from "node:url";
import {spawnSync} from "node:child_process";
import {gzipSync} from "node:zlib";
import {readFileSync,writeFileSync,lstatSync} from "node:fs";
import {createInterface} from "node:readline/promises";
import {Writable} from "node:stream";
import {windowsSshEnv} from "../windows-probe.mjs";
import {bundle,sha,selfTest} from "./build.mjs";
import {pairingNetwork} from "./telegram-network.mjs";
import {discoverTelegramChatWithDiagnostics} from "./telegram-pair.mjs";
import {createTelegramPairing,isTelegramToken,isPrivateChatId} from "../../scripts/ink-telegram.mjs";
import {checkInkReference} from "../../scripts/check-ink-reference.mjs";

const artifactNames=["SHA256SUMS","keeper.cjs","install.sh","inkmine-keeper.service","status.sh"];
const modes=["install","status","telegram","reference"];
const assert=x=>{if(!x)throw Error("Precondition failed");};
const validId=s=>typeof s==="string" && /^[a-f0-9]{64}$/.test(s);
const encode=bytes=>gzipSync(bytes).toString("base64")+"\n";
const installed="/opt/inkmine-keeper/current";
export function remoteScript(mode,id) {
  assert(modes.includes(mode) && validId(id));
  const pinned='[[ -L '+installed+' ]] || exit 31\n'+
    '[[ "$(readlink '+installed+')" == "/opt/inkmine-keeper/releases/'+id+'" ]] || exit 32';
  const probe=installed+"/status.sh || exit 33";
  const script=["set -euo pipefail","umask 077","export PATH=/usr/sbin:/usr/bin:/sbin:/bin",
    '[[ $EUID == 0 && -d /run/systemd/system ]] || exit 30'];
  if(mode==="status") return [...script,pinned,probe].join("\n");
  script.push("exec 8>/run/inkmine-keeper-transfer.lock","flock -n 8 || exit 34",
    "work=$(mktemp -d /root/inkmine-stage.XXXXXXXX)",'cd "$work"',
    'trap \'rm -f -- '+artifactNames.join(" ")+' && cd / && rmdir "$work"\' EXIT',
    'receive() { local blob; IFS= read -r blob || return 1; [[ -n "$blob" ]] || return 1; builtin printf "%s" "$blob" | base64 -d | gzip -dc > "$1"; }');
  for (const file of artifactNames) script.push("receive "+file+" || exit 35");
  script.push('[[ "$(sha256sum SHA256SUMS | cut -d" " -f1)" == "'+id+'" ]] || exit 36',
    "sha256sum --strict --check --status SHA256SUMS || exit 36");
  if(mode!=="install"){
    // Only an initial, opt-in credential. Never overwrite a previous credential.
    script.push(pinned,'dir=/etc/inkmine-keeper',
      '[[ -d "$dir" && ! -L "$dir" && "$(stat -c %u:%g:%a "$dir")" == 0:0:700 ]]',
      'target="$dir/'+mode+'.json"',
      '[[ ! -e "$target" && ! -L "$target" ]] || exit 37',
      '[[ ! -e "$dir/observer.json" ]] || exit 38',
      'tmp=$(mktemp "$dir/.incoming.XXXXXXXX")',
      'trap \'rm -f -- "$tmp"\' ERR',
      'receive "$tmp"','ln -T -- "$tmp" "$target"','rm -- "$tmp"','trap - ERR',
      'if ! /bin/bash ./install.sh; then rm -f -- "$target"; exit 39; fi');
  } else script.push("/bin/bash ./install.sh || exit 39");
  // The initial heartbeat proves process liveness. Wait for a full network cycle too.
  script.push(pinned,'for n in {1..18}; do',
    '  view=$('+installed+'/status.sh) || exit 33',
    '  [[ "$view" == *\'"pending"\'* ]] || break',
    '  sleep 2', 'done', probe);
  return script.join("\n");
}

export function sshArgs(host,port,mode,id) {
  assert(isIP(host)===4 && /^[1-9]\d{0,4}$/.test(port) && Number(port)<=65535);
  const command=Buffer.from(remoteScript(mode,id)).toString("base64");
  const options=["StrictHostKeyChecking=yes","HostKeyAlgorithms=ssh-ed25519","ForwardAgent=no",
    "ClearAllForwardings=yes","ConnectTimeout=15","IdentityAgent=none","PubkeyAuthentication=no",
    "NumberOfPasswordPrompts=1","PreferredAuthentications=password","UpdateHostKeys=no","ForwardX11=no"];
  return ["-T","-F","none",...options.flatMap(v=>["-o",v]),"-p",String(port),"root@"+host,
    '/bin/bash -c "$(printf %s '+command+' | /usr/bin/base64 -d)"'];
}

export function transfer(files,mode,id,credential) {
  assert(validId(id) && modes.includes(mode));
  if(mode==="status")return Buffer.alloc(0);
  assert(sha(files.SHA256SUMS)===id);
  const packets=artifactNames.map(n=>encode(files[n]));
  if(mode==="telegram"){
    assert(credential?.enabled===true && isTelegramToken(credential.token) && isPrivateChatId(credential.chatId));
    packets.push(encode(JSON.stringify({enabled:true,token:credential.token,chatId:credential.chatId})));
  }
  if(mode==="reference"){
    assert(credential?.independenceReviewed===false);
    const {endpoint,sourceId,publicKey}=credential;
    packets.push(encode(JSON.stringify({endpoint,sourceId,publicKey,independenceReviewed:false})));
  }
  return Buffer.from(packets.join(""));
}

export function receipt(output,mode,id) {
  assert(modes.includes(mode) && validId(id));
  const lines=output.trim().split(/\r?\n/);
  if (mode!=="status") assert(lines.includes("Keeper release "+id+" enabled and read-only."));
  const h=JSON.parse(lines.at(-1));
  assert(["prelaunch","observer"].includes(h.mode) && ["ok","degraded"].includes(h.status) &&
    h.readOnly===true && h.executable===false && Number.isSafeInteger(h.updatedAt) &&
    (h.block===null || Number.isSafeInteger(h.block)) && ["ok","pending","unavailable"].includes(h.quicknet) &&
    typeof h.telegram==="boolean" && typeof h.reference==="boolean");
  if (mode==="telegram" || mode==="reference") assert(h[mode]===true);
  const {status,updatedAt,block,quicknet,telegram,reference}=h;
  const telegramCheck=telegram?(["verified","failed"].includes(h.telegramCheck)?h.telegramCheck:"pending"):"disabled";
  const routeCheck=["ok","on-demand","unavailable"].includes(h.routeCheck)?h.routeCheck:"pending";
  return {packageId:id,mode:h.mode,status,updatedAt,block,quicknet,telegram,telegramCheck,routeCheck,
    reference,readOnly:true,executable:false};
}

// Keep the instruction visible even if readline redraws the editing line on Windows.
export async function ask(label,hidden=false,input=process.stdin,output=process.stdout) {
  const sink=new Writable({write(chunk,encoding,done){done();}});
  const rl=createInterface({input,output:hidden?sink:output,terminal:true,historySize:0});
  const controller=new AbortController();
  const stop=()=>controller.abort();
  rl.once("SIGINT",stop);
  rl.once("close",stop);
  try {
    if(hidden) output.write(label);
    return (await rl.question(hidden?"":label,{signal:controller.signal})).trim();
  } finally { rl.close();if(hidden)output.write("\n"); }
}

export async function authorize(prompt=ask,log=console.log) {
  log("请键入 Y 再按回车确认。直接回车会重新提示。输入 N 可取消。");
  for(let i=0;i<3;i++){
    const reply=(await prompt("确认操作 [Y/N]  ")).trim().toUpperCase();
    if(["Y","YES","确认"].includes(reply))return true;
    if(["N","NO","取消"].includes(reply))return false;
    if(i<2)log("没有收到确认，请输入 Y 或 N。");
  }
  return false;
}

const diagnostics=new Map([
  [30,"服务器不是预期的 systemd 管理环境，或当前账户没有管理权限。"],
  [31,"服务器找不到 Keeper 安装记录。请先运行 8-Keeper-Install.cmd。"],
  [32,"服务器与本机安装包版本不同。请先运行新版 8-Keeper-Install.cmd 更新。"],
  [33,"已安装，但服务未运行或心跳过期。请重试 9 号脚本，仍失败时检查服务。"],
  [34,"另一项安装正在进行。请等待它结束后再运行 9 号脚本。"],
  [35,"安装包传输不完整。请检查 SSH 连接后重试。"],
  [36,"安装包完整性核验失败，已中止安装。"],
  [37,"服务器已有这项配置，没有覆盖。请运行 9 号脚本核验。"],
  [38,"已进入合约观察阶段，请由管理员核对正式配置。"],
  [39,"服务器安装或服务启动失败，请核对上方安装器错误和回滚结果。"],
  [40,"本机安装包已改变。请使用与代码匹配的新版启动器。"],
  [41,"已取消，未连接服务器，也未更改服务器配置。"],
  [42,"令牌格式不正确。请在本机粘贴 BotFather 的完整令牌。"],
  [43,"未核对到本次私聊。确认命令发给了自己的专用 Bot，网络正常且未设置 webhook。"],
  [44,"未能核对服务回执。请运行 9 号脚本获取最新信息。"],
  [45,"本机 SSH 参数检查未通过，尚未连接服务器。"],
  [46,"操作中断或超时。请先运行 9 号脚本复查状态。"],
  [47,"本机无法连接 Telegram。请检查网络和 Windows 系统代理，恢复后重开 10 号脚本。"],
  [48,"机器人身份校验未通过。请在本机核对 BotFather 当前有效的令牌。"],
  [49,"Telegram 接口未返回可核验结果。请稍后重试并确认没有其他程序轮询。"],
  [50,"机器人已有 webhook。请改用专用 Bot，避免影响已有服务。"],
  [51,"没有收到配对命令。确认发到了自己的专用 Bot，且没有其他程序消费消息。"],
  [52,"消息列表发生变化或记录过多。请在专用私聊重试。"],
  [53,"本次配对已失效。请重新打开 10 号脚本，使用新命令。"],
  [54,"已超过十分钟。请重开 10 号脚本取得新命令。"],
  [55,"请先同步本机时间再重新配对。"],
  [56,"最后一条消息与本次命令不符。请重新配对并完整复制最新一行。"],
  [57,"待处理记录含普通消息。请用专用 Bot，配对时只发送规定命令。"],
  [58,"发现多个私聊，已停止。请使用专用 Bot。"],
  [59,"不能使用群聊、转发或编辑后的消息。请使用本人直接私聊。"],
  [60,"Telegram 未能核实目标私聊，已停止配置。"],
  [255,"SSH 连接或认证失败，请看 OpenSSH 上方提示。主机指纹变化时先停止连接并核对。"]
]);
export const explainFailure=code=>diagnostics.get(code)??"操作未完成，请核对上方错误。请勿发送密码、令牌或私钥。";
function fail(code){throw Object.assign(Error("Operator check failed"),{operatorCode:code});}

export function describeHealth(h){
  const result=[
    "只读服务已启动，"+(h.mode==="prelaunch"?"发行前监测":"合约观察")+"。当前"+(h.status==="ok"?"巡检正常。":"巡检尚未通过，请稍后运行 9 号脚本复查。"),
    "链上报价  "+({ok:"现有 HKT 和 QUOTRON 路径可报价，GEM 待发行",unavailable:"暂不可用","on-demand":"按实际预算查询"}[h.routeCheck]??"检查中"),
    "Telegram  "+({verified:"Bot 身份和目标私聊已核验，未发送测试消息",failed:"已加载，Bot 或私聊核验失败",
      disabled:"未配置。需要通知时运行 10-Telegram.cmd"}[h.telegramCheck]??"已加载，等待核验")
  ];
  return result.join("\n");
}

export const pairingCodes=Object.freeze({
  INVALID_TOKEN:42,NETWORK:47,BOT_AUTH:48,API_ERROR:49,WEBHOOK_ACTIVE:50,NO_UPDATES:51,QUEUE_CHANGED:52,
  CHALLENGE_INVALID:53,CHALLENGE_EXPIRED:54,CLOCK_SKEW:55,CHALLENGE_MISMATCH:56,CHAT_HISTORY:57,
  MULTIPLE_CHATS:58,NOT_PRIVATE:59,CHAT_MISMATCH:60
});

export async function pair({open=pairingNetwork,prompt=ask,discover=discoverTelegramChatWithDiagnostics,
  log=console.log}={}) {
  let network;
  try {
    try {
      network=await open();
      await network.probe();
    } catch {fail(47);}
    log(network.viaProxy?"Telegram 已连通，使用 Windows 本地系统代理。":"Telegram 已直连。");
    log("使用专用机器人。令牌不会回显，不要在聊天中分享。");
    const token=await prompt("Bot token  ",true);
    if(!isTelegramToken(token))fail(42);
    const pairing=createTelegramPairing();
    log("请在 10 分钟内私聊自己的机器人，发送下面整行。请勿转发或在群里发送。");
    log(pairing.command);
    for (let n=0;n<3;n++){
      await prompt("发完后按 Enter 核对私聊  ");
      let code=43;
      const chat=await discover({enabled:true,token,pairing,fetchImpl:network.fetchImpl,
        onDiagnostic:key=>{if(Object.hasOwn(pairingCodes,key))code=pairingCodes[key];}});
      if (chat.status==="paired") {
        log("已核对私聊。启用后服务器将向此会话发送异常与恢复通知。");
        return {enabled:true,token,chatId:chat.chatId};
      }
      if (code!==51 || n===2)fail(code);
      log("还没有收到这条命令。确认已发送后稍等几秒再按 Enter，无需重复发。");
    }
    fail(43);
  } finally { await network?.close().catch(()=>{}); }
}

async function main() {
  const [mode,host,port,id,file,...extra]=process.argv.slice(2);
  assert(process.platform==="win32" && process.stdin.isTTY && process.stdout.isTTY &&
    extra.length===0 && (mode==="reference"?Boolean(file):file===undefined));
  const args=sshArgs(host,port,mode,id);
  const env=windowsSshEnv();
  const ssh=join(env.SystemRoot,"System32","OpenSSH","ssh.exe");
  const options={env,shell:false,timeout:210000,stdio:["pipe","pipe","inherit"]};
  if(spawnSync(ssh,["-G",...args],{...options,stdio:["ignore","ignore","inherit"]}).status!==0)fail(45);
  let files,credential;
  if(mode!=="status"){
    files=await bundle();
    if (sha(files.SHA256SUMS)!==id)fail(40);
    selfTest(files["keeper.cjs"]);
  }
  console.log("InkMine Keeper  "+mode+"  "+host+"  "+port);
  console.log("请先在服务商面板更换曾暴露的密码。只在 OpenSSH 的 password 提示中输入新密码。");
  if(mode==="telegram") credential=await pair();
  if(mode==="reference"){
    const st=lstatSync(file);
    assert(st.isFile() && st.size>0 && st.size<=16384);
    credential=JSON.parse(readFileSync(file,"utf8").replace(/^\uFEFF/,""));
    const result=await checkInkReference({mode:"prelaunch",operator:credential});
    assert(result.status==="matched");
  }
  if(mode!=="status"){
    console.log("将安装或重启只读服务。不会上传钱包、签名或交易。");
    if(!await authorize())fail(41);
    console.log("已确认。请输入 VPS 密码，输入时不显示字符。服务首次检查可能需要约一分钟。");
  }
  const input=transfer(files,mode,id,credential);
  const out=spawnSync(ssh,args,{...options,input,encoding:"utf8"});
  input.fill(0);
  if (out.status!==0) fail(out.status??46);
  let confirmation;
  try { confirmation=receipt(out.stdout,mode,id); } catch { fail(44); }
  console.log(describeHealth(confirmation));
  console.log(JSON.stringify(confirmation));
  record("Keeper-status.json",confirmation);
  return 0;
}

function record(name,fields){
  const directory=new URL("../../../../outputs/InkMine-Launch/",import.meta.url);
  if(!lstatSync(directory,{throwIfNoEntry:false})?.isDirectory())return;
  const path=new URL(name,directory);
  const st=lstatSync(path,{throwIfNoEntry:false});
  if(st && (!st.isFile() || st.nlink!==1))return;
  writeFileSync(path,JSON.stringify(fields)+"\n");
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  try {process.exitCode=await main();}
  catch (error) {
    const code=error.operatorCode??(error.name==="AbortError"?41:1);
    console.error(explainFailure(code));
    process.exitCode=code;
  }
  if (process.platform==="win32" && process.stdin.isTTY && modes.includes(process.argv[2])) {
    try {record("Keeper-last-operation.json",{mode:process.argv[2],at:Math.floor(Date.now()/1000),code:process.exitCode});}
    catch {console.warn("未能保存本地操作结果。");}
  }
}
