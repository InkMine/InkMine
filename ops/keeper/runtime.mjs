// Public monitoring and simulation only. Never load a signer, account file or transaction transport.
import {readFileSync,lstatSync,writeFileSync,renameSync} from "node:fs";
import {join} from "node:path";
import {randomUUID,createHash} from "node:crypto";
import {Interface,toQuantity} from "ethers";
import {beaconTime,beaconURL} from "../../frontend/quicknet.mjs";
import {rpc} from "../../scripts/check-ink.mjs";
import {openInkReadView} from "../../scripts/ink-quotes.mjs";
import {collectInkUpkeep,publicDeployment} from "../../scripts/ink-upkeep.mjs";
import {checkInkReference} from "../../scripts/check-ink-reference.mjs";
import {createInkReferenceClient,createInkPrelaunchProbe} from "../../scripts/ink-reference.mjs";
import {evaluateInkAlerts} from "../../scripts/ink-alerts.mjs";
import {isTelegramToken,isPrivateChatId,verifyTelegramChat,sendTelegramAlerts} from "../../scripts/ink-telegram.mjs";

const net=JSON.parse(readFileSync(new URL("../../config/networks.json",import.meta.url))).inkMainnet;
const clock=()=>Math.floor(Date.now()/1000);
const need=ok=>{if(!ok)throw Error("Invalid Keeper configuration or read");};
const exact=(obj,names)=>obj && typeof obj==="object" && !Array.isArray(obj) &&
  Object.keys(obj).length===names.length && names.every(k=>Object.hasOwn(obj,k));
const chain=[net.rpcUrl,net.rpcUrlSecondary];
const proofAbi=new Interface(["function resolve(bytes)","function resolveJackpot(bytes)"]);

// No implicit fallback from a configured but invalid deployment to prelaunch.
function readJson(dir,name,limit=16384) {
  if (!dir) return;
  const path=join(dir,name);
  const st=lstatSync(path,{throwIfNoEntry:false});
  if (!st) return;
  // systemd may use a named read ACL. Its mask appears as group-read in stat.
  const systemCredential=process.platform==="linux" && dir==="/run/credentials/inkmine-keeper.service" &&
    dir===process.env.CREDENTIALS_DIRECTORY && st.uid===0 && (st.mode & 0o777)===0o440;
  need(st.isFile() && st.size>0 && st.size<=limit &&
    (process.platform==="win32" || (st.mode & 0o077)===0 || systemCredential));
  return JSON.parse(readFileSync(path,"utf8"));
}
export function settings(dir) {
  const telegram=readJson(dir,"telegram.json");
  const reference=readJson(dir,"reference.json");
  const observer=readJson(dir,"observer.json");
  if (telegram!==undefined) need(exact(telegram,["enabled","token","chatId"]) && telegram.enabled===true &&
    isTelegramToken(telegram.token) && isPrivateChatId(telegram.chatId));
  if (observer!==undefined) {
    need(exact(observer,["deployment","baseline"]));
    const d=publicDeployment(observer.deployment);
    const b=observer.baseline;
    need(exact(b,["keeper","chainId","block","hash","nextNonce","reviewed"]) && b.chainId===57073 &&
      d.keeper===b.keeper && b.reviewed===true && Number.isSafeInteger(b.block) && b.block>0 &&
      /^0x[0-9a-f]{64}$/.test(b.hash) && Number.isSafeInteger(b.nextNonce) && b.nextNonce>=0);
    if (reference!==undefined) createInkReferenceClient(reference);
  } else if(reference!==undefined) {
    createInkPrelaunchProbe(reference);
  }
  return {telegram,reference,observer};
}

function atomic(dir,name,value) {
  const tmp=join(dir,"."+randomUUID()+".tmp");
  writeFileSync(tmp,JSON.stringify(value)+"\n",{mode:0o600,flag:"wx"});
  renameSync(tmp,join(dir,name));
}

// Mirror agreement checks transport. Only the mine's verifier can accept an actual proof.
export async function quicknet(round,fetchImpl=globalThis.fetch) {
  need(Number.isSafeInteger(round) && round>0);
  const rows=await Promise.all(["api.drand.sh","api2.drand.sh","api3.drand.sh"].map(async host=>{
    try {
      const res=await fetchImpl(beaconURL(round,host),{signal:AbortSignal.timeout(4000),
        redirect:"error",credentials:"omit",cache:"no-store"});
      if (!res.ok) return null;
      const x=await res.json();
      if (String(x.round)===String(round) && typeof x.signature==="string" && /^[0-9a-f]{96}$/i.test(x.signature) &&
          !/^0+$/.test(x.signature)) return "0x"+x.signature.toLowerCase();
    }catch{}
    return null;
  }));
  const signature=rows.find(r=>r && rows.filter(v=>r===v).length>=2);
  need(signature);
  return signature;
}

async function checkpoint({baseline:b},read) {
  const calls=[["eth_chainId"],["eth_getBlockByNumber",toQuantity(b.block),false],
    ["eth_getTransactionCount",b.keeper,toQuantity(b.block)]];
  const a=await Promise.all(chain.map(url=>read(url,calls)));
  need(a.every(([id,header,nonce])=>Number(id)===57073 && header.hash===b.hash &&
    Number(header.number)===b.block && nonce===toQuantity(b.nextNonce)));
  // This read-only observer cannot advance the baseline or approve a pending receipt.
  return {chainId:57073,keeper:b.keeper,nextNonce:b.nextNonce,receiptPending:false};
}

async function simulateProof(sample,read,fetchImpl) {
  const n=sample.observations[0];
  const [,round,draw,processing]=n.upkeep;
  for(const [id,method] of [[processing?0n:round,"resolve"],[draw,"resolveJackpot"]]){
    if (!id || n.timestamp<beaconTime(id) || n.timestamp>beaconTime(id)+Number(n.revealTimeout)) continue;
    const proof=await quicknet(Number(id),fetchImpl);
    const tag=toQuantity(n.block);
    const tx={from:n.keeper,to:n.mine,data:proofAbi.encodeFunctionData(method,[proof])};
    const results=await Promise.all(chain.map(url=>read(url,[["eth_call",tx,tag],["eth_getBlockByNumber",tag,false]])));
    need(results.every(([result,header])=>result==="0x" && header.hash===n.hash && Number(header.number)===n.block));
    return method;
  }
}

export async function inspect({config,previous=null,read=rpc,fetchImpl=globalThis.fetch,
  now=clock,referenceDue=true,priorReference,priorTelegram,priorRoute,send=sendTelegramAlerts,
  checkRoutes=checkInkReference}) {
  const {observer,reference,telegram}=config;
  const mode=observer?"observer":"prelaunch";
  const latest=Math.floor((now()-beaconTime(1)-9)/3)+1;
  const beacon=quicknet(latest,fetchImpl).then(()=>true,()=>false);
  const telegramProbe=telegram && (referenceDue || !priorTelegram)
    ? verifyTelegramChat({...telegram,fetchImpl}).then(result=>result.status,()=>"failed")
    : Promise.resolve(telegram?priorTelegram:"disabled");
  let block=null, sample, simulatedAction, refOk=priorReference;
  let route=observer?"on-demand":priorRoute;
  if (!observer) {
    try {
      const view=await openInkReadView({read,now});
      block=view.head.block;
    }catch{}
    // Exercise exact-input on-chain paths even without an independent price feed.
    // A direct quote never counts as an approved reference or a trade authorization.
    if (referenceDue || !route) {
      const report=block===null?null:await checkRoutes({
        mode:reference?"prelaunch":"paths",operator:reference,fetchImpl,read,now
      });
      route=report && Array.isArray(report.orders) && report.orders.length===3 &&
        report.orders.every(row=>/^[1-9][0-9]*$/.test(row.localOutRaw))?"ok":"unavailable";
      if (reference) refOk=report?.mode==="prelaunch" && report.status==="matched";
    }
    sample={mode,networkHealthy:block!==null,referenceHealthy:reference?refOk:undefined,
      routeHealthy:route==="ok"};
  } else {
    try {
      const journal=await checkpoint(observer,read);
      const getReferences=reference?createInkReferenceClient(reference,{fetchImpl,now}):undefined;
      sample=await collectInkUpkeep({deployment:observer.deployment,journal,getReferences,now,read});
      need(sample.observations[0].block>observer.baseline.block ||
        (sample.observations[0].block===observer.baseline.block && sample.observations[0].hash===observer.baseline.hash));
      block=sample.observations[0].block;
      if (sample.decision.action!=="hold") {
        try { simulatedAction=await simulateProof(sample,read,fetchImpl); }
        catch { sample.simulated=false; }
        if(simulatedAction) sample.simulated=true;
      }
    }catch{ sample={decision:{action:"hold"}}; }
  }
  sample.quicknetHealthy=await beacon;
  const {active,events,state}=evaluateInkAlerts(sample,previous,{now:now()});
  const telegramCheck=await telegramProbe;
  const delivery=telegramCheck==="failed"?{status:"failed"}:await send(events,telegram);
  const failed=delivery.status==="failed";
  const health={mode,status:!block || active.length || failed?"degraded":"ok",block,
    quicknet:sample.quicknetHealthy?"ok":"unavailable",telegram:Boolean(telegram),reference:Boolean(reference),
    telegramCheck,routeCheck:route,delivery:delivery.status,active,decision:sample.decision?.action??"prelaunch",
    proofSimulation:simulatedAction??(sample.simulated===false?"failed":"none"),checkedAt:now(),
    readOnly:true,executable:false};
  return {health,checkpoint:failed?previous:state,refOk};
}

export async function service({dir="/var/lib/inkmine-keeper",credentials=process.env.CREDENTIALS_DIRECTORY,
  signal,cycle=inspect,now=clock}={}) {
  const config=settings(credentials);
  const mode=config.observer?"observer":"prelaunch";
  const scope=createHash("sha256").update(JSON.stringify([config.observer?.deployment??mode,
    config.telegram?.chatId??null])).digest("hex").slice(0,24);
  const stateFile="alerts-"+scope+".json";
  let previous=readJson(dir,stateFile,65536)??null;
  let last={mode,status:"degraded",block:null,quicknet:"pending",telegram:Boolean(config.telegram),
    telegramCheck:config.telegram?"pending":"disabled",routeCheck:config.observer?"on-demand":"pending",
    reference:Boolean(config.reference),readOnly:true,executable:false};
  const publish=()=>atomic(dir,"health.json",{...last,pid:process.pid,updatedAt:now()});
  publish();
  let nextReference=0,priorReference;
  while(!signal?.aborted) {
    const referenceDue=now()>=nextReference;
    // A stuck dependency must not produce a permanently fresh healthy heartbeat.
    const watchdog=setTimeout(()=>process.exit(70),70000);
    const beat=setInterval(()=>{
      if (!last.checkedAt || now()-last.checkedAt>35) last={...last,status:"degraded"};
      publish();
    },12000);
    try {
      const r=await cycle({config,previous,now,referenceDue,priorReference,
        priorTelegram:last.telegramCheck,priorRoute:last.routeCheck});
      if (referenceDue) nextReference=now()+
        (r.health.routeCheck==="unavailable" || r.health.telegramCheck==="failed" || r.refOk===false?60:300);
      priorReference=r.refOk;
      previous=r.checkpoint;
      atomic(dir,stateFile,previous);
      last=r.health;
      publish();
    } finally { clearTimeout(watchdog); clearInterval(beat); }
    if (signal?.aborted) return;
    await new Promise(resolve=>{
      const done=()=>{clearTimeout(timer);signal?.removeEventListener("abort",done);resolve();};
      const timer=setTimeout(done,config.observer?5000:20000);
      signal?.addEventListener("abort",done,{once:true});
    });
  }
}
