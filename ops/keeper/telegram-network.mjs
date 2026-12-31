// Windows pairing only. Discover the user's Windows proxy before prompting for
// any credential. No global dispatcher change, PAC output logging or SSH access.
import {spawnSync} from "node:child_process";
import {join} from "node:path";
import {windowsSshEnv} from "../windows-probe.mjs";

const origin="https://api.telegram.org";
const query=[
  "$ErrorActionPreference='Stop'",
  "$u=[uri]'https://api.telegram.org/'",
  "$proxy=[System.Net.WebRequest]::DefaultWebProxy",
  "if ($null -eq $proxy -or $proxy.IsBypassed($u)) { Write-Output 'DIRECT'; exit 0 }",
  "$p=$proxy.GetProxy($u)",
  "if ($p -eq $u) { Write-Output 'DIRECT'; exit 0 }",
  "if ($p.Scheme -ne 'http' -or -not $p.IsLoopback -or $p.UserInfo -or $p.Query -or $p.Fragment -or $p.AbsolutePath -ne '/') { exit 2 }",
  "Write-Output $p.AbsoluteUri"
].join("; ");
const invalid=()=>Error("System proxy is not available for private pairing");

export function localProxy(value){
  const raw=String(value).trim();
  if(raw==="DIRECT")return null;
  if(!/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::[1-9][0-9]{0,4})?\/?$/i.test(raw))throw invalid();
  const url=new URL(raw);
  if(url.hostname==="localhost")url.hostname="127.0.0.1";
  return url.origin;
}

export function systemTelegramProxy(source=process.env,invoke=spawnSync){
  const env=windowsSshEnv(source);
  const exe=join(env.SystemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe");
  const result=invoke(exe,["-NoLogo","-NoProfile","-NonInteractive","-Command",query],{
    env,shell:false,encoding:"utf8",windowsHide:true,timeout:8000,maxBuffer:8192,
    stdio:["ignore","pipe","ignore"]
  });
  if(result.status!==0)throw invalid();
  return localProxy(result.stdout);
}

// Supports only the four read operations used by the local pairing protocol.
export async function pairingNetwork({proxy=systemTelegramProxy(),transport=globalThis.fetch,
  createProxy=async uri=>{
    const {ProxyAgent}=await import("undici");
    return new ProxyAgent({uri,requestTls:{rejectUnauthorized:true}});
  }}={}){
  const agent=proxy?await createProxy(localProxy(proxy)):null;
  const send=(url,options)=>transport(url,{...options,redirect:"manual",credentials:"omit",
    cache:"no-store",...(agent?{dispatcher:agent}:{})});
  let ready=false;
  return {
    viaProxy:Boolean(agent),
    async probe(){
      ready=false;
      const r=await send(origin+"/",{method:"GET",signal:AbortSignal.timeout(8500)});
      await r.body?.cancel();
      if(![200,301,302,307,308].includes(r.status))throw invalid();
      ready=true;
    },
    async fetchImpl(url,init){
      if(!ready || init?.method!=="POST" ||
        !/^https:\/\/api\.telegram\.org\/bot[1-9][0-9]{0,15}:[A-Za-z0-9_-]{30,128}\/(getMe|getWebhookInfo|getUpdates|getChat)$/.test(url))
        throw invalid();
      return send(url,{method:"POST",headers:{"content-type":"application/json"},body:init.body,signal:init.signal});
    },
    async close(){ready=false;await agent?.close();}
  };
}
