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
import {createTelegramPairing,discoverTelegramChat,isTelegramToken,isPrivateChatId} from "../../scripts/ink-telegram.mjs";
import {checkInkReference} from "../../scripts/check-ink-reference.mjs";

const artifactNames=["SHA256SUMS","keeper.cjs","install.sh","inkmine-keeper.service","status.sh"];
const modes=["install","status","telegram","reference"];
const assert=x=>{if(!x)throw Error("Precondition failed");};
const validId=s=>typeof s==="string" && /^[a-f0-9]{64}$/.test(s);
const encode=bytes=>gzipSync(bytes).toString("base64")+"\n";
const installed="/opt/inkmine-keeper/current";
export function remoteScript(mode,id) {
  assert(modes.includes(mode) && validId(id));
  const pinned='[[ "$(readlink '+installed+')" == "/opt/inkmine-keeper/releases/'+id+'" ]]';
  const script=["set -euo pipefail","umask 077","export PATH=/usr/sbin:/usr/bin:/sbin:/bin",
    '[[ $EUID == 0 && -d /run/systemd/system ]]'];
  if(mode==="status") return [...script,pinned,installed+"/status.sh"].join("\n");
  script.push("exec 8>/run/inkmine-keeper-transfer.lock","flock -n 8",
    "work=$(mktemp -d /root/inkmine-stage.XXXXXXXX)",'cd "$work"',
    'trap \'rm -f -- '+artifactNames.join(" ")+' && cd / && rmdir "$work"\' EXIT',
    'receive() { local blob; IFS= read -r blob; [[ -n "$blob" ]]; builtin printf "%s" "$blob" | base64 -d | gzip -dc > "$1"; }');
  for (const file of artifactNames) script.push("receive "+file);
  script.push('[[ "$(sha256sum SHA256SUMS | cut -d" " -f1)" == "'+id+'" ]]',
    "sha256sum --strict --check --status SHA256SUMS");
  if(mode!=="install"){
    // Only an initial, opt-in credential. Never overwrite a previous credential.
    script.push(pinned,'dir=/etc/inkmine-keeper',
      '[[ -d "$dir" && ! -L "$dir" && "$(stat -c %u:%g:%a "$dir")" == 0:0:700 ]]',
      'target="$dir/'+mode+'.json"',
      '[[ ! -e "$target" && ! -L "$target" ]] || { echo "Credential exists. Review it locally." >&2; exit 1; }',
      '[[ ! -e "$dir/observer.json" ]] || exit 1',
      'tmp=$(mktemp "$dir/.incoming.XXXXXXXX")',
      'trap \'rm -f -- "$tmp"\' ERR',
      'receive "$tmp"','ln -T -- "$tmp" "$target"','rm -- "$tmp"','trap - ERR',
      'if ! /bin/bash ./install.sh; then rm -f -- "$target"; exit 1; fi');
  } else script.push("/bin/bash ./install.sh");
  script.push(pinned,"sleep 8",installed+"/status.sh");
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
  return {packageId:id,mode:h.mode,status,updatedAt,block,quicknet,telegram,reference,readOnly:true,executable:false};
}

async function ask(label,hidden=false){
  const sink=new Writable({write(chunk,encoding,done){done();}});
  const rl=createInterface({input:process.stdin,output:hidden?sink:process.stdout,terminal:true,historySize:0});
  rl.once("SIGINT",()=>rl.close());
  try {
    process.stdout.write(label);
    return (await rl.question("")).trim();
  } finally { rl.close();if(hidden)console.log(); }
}

async function pair() {
  console.log("使用新建的专用机器人。令牌不会回显，不要在聊天中分享。");
  const token=await ask("Bot token  ",true);
  assert(isTelegramToken(token));
  const pairing=createTelegramPairing();
  console.log("请在 10 分钟内私聊自己的机器人，发送下面整行。请勿转发或在群里发送。");
  console.log(pairing.command);
  await ask("发完后按 Enter 核对私聊  ");
  const chat=await discoverTelegramChat({enabled:true,token,pairing});
  assert(chat.status==="paired");
  console.log("已核对私聊。启用后服务器将向此会话发送异常与恢复通知。");
  return {enabled:true,token,chatId:chat.chatId};
}

async function main() {
  const [mode,host,port,id,file,...extra]=process.argv.slice(2);
  assert(process.platform==="win32" && process.stdin.isTTY && process.stdout.isTTY &&
    extra.length===0 && (mode==="reference"?Boolean(file):file===undefined));
  const args=sshArgs(host,port,mode,id);
  const env=windowsSshEnv();
  const ssh=join(env.SystemRoot,"System32","OpenSSH","ssh.exe");
  const options={env,shell:false,timeout:210000,stdio:["pipe","pipe","inherit"]};
  assert(spawnSync(ssh,["-G",...args],{...options,stdio:["ignore","ignore","inherit"]}).status===0);
  let files,credential;
  if(mode!=="status"){
    files=await bundle();
    if (sha(files.SHA256SUMS)!==id) { console.error("安装包版本与启动器不一致。"); return 1; }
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
    if (await ask("输入 YES 继续，其余输入取消  ")!=="YES") return 1;
  }
  const input=transfer(files,mode,id,credential);
  const out=spawnSync(ssh,args,{...options,input,encoding:"utf8"});
  input.fill(0);
  if(out.status!==0) {
    console.error("SSH 或服务器操作未通过，请检查上方错误并用状态工具复查。");
    return out.status||1;
  }
  const confirmation=receipt(out.stdout,mode,id);
  const line=JSON.stringify(confirmation);
  console.log(line);
  if(confirmation.status!=="ok")console.warn("服务已运行，数据尚未全部通过。稍后再次查询状态。");
  const directory=new URL("../../../../outputs/InkMine-Launch/",import.meta.url);
  if(lstatSync(directory,{throwIfNoEntry:false})?.isDirectory()){
    writeFileSync(new URL("Keeper-status.json",directory),line+"\n");
  }
  return 0;
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  try {process.exitCode=await main();}
  catch {console.error("检查未通过。请核对版本、机器人私聊、配置和 SSH 提示。请勿分享密码或令牌。");process.exitCode=1;}
}
