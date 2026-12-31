// Offline transition detector for collectInkUpkeep(). No environment, journal or account reads.
import {isDeepStrictEqual as same} from "node:util";
import {pathToFileURL} from "node:url";
import {beaconTime} from "../frontend/quicknet.mjs";

const severity={
  quicknet:"critical",referenceCheck:"warning",
  ownerTransfer:"critical",adapterChange:"warning",purchasesPaused:"warning",entryPaused:"warning",
  policyMismatch:"critical",quoteSource:"warning",purchaseState:"critical",simulationFailed:"critical",
  rpc:"critical",stale:"critical",hold:"critical",balanceUnknown:"warning",balanceLow:"critical",
  receiptFailed:"critical",receiptUnknown:"critical",receiptDelayed:"critical",
  proofExpired:"critical",proofLate:"warning",settlementPending:"warning",settlementStalled:"critical",
  progressUnknown:"warning",quoteDelayed:"warning",workStalled:"critical",
  probeStale:"warning",probeIncomplete:"warning",probeDegraded:"warning",probeOffline:"critical"
};
export const inkAlertLevels=Object.freeze({...severity});
const actions=["idle","hold","processSettlement","resolve","resolveJackpot","voidRound","voidJackpotDraw",
  "autoRun","awaitProof","executeBuys","deferBuys","reviewBounds"];
const codes=Object.keys(severity);
const seconds=()=>Math.floor(Date.now()/1000);
const integer=v=>Number.isSafeInteger(v) && v>=0;
const uint=v=>["bigint","string","number"].includes(typeof v) && (typeof v!=="number" || integer(v)) &&
  /^(0|[1-9][0-9]{0,77})$/.test(String(v)) && BigInt(v)<(1n<<256n);
const count=v=>uint(v) && integer(Number(v)) ? Number(v) : null;
const check=ok=>{if(!ok) throw Error("Invalid alert configuration or checkpoint");};
const makeEvent=(code,kind,at,since)=>({code,kind,level:kind==="recovered"?"info":severity[code],at,since});

// Use a separate checkpoint per deployment. All timestamps are Unix seconds.
export function evaluateInkAlerts(sample={},previousState=null,{
  now=seconds(),staleSeconds=20,probeSeconds=900,stallSeconds=90,quoteSeconds=120,receiptSeconds=60,
  reminderSeconds=900,minBalanceWei=1000000000000000n
}={}) {
  check([now,staleSeconds,probeSeconds,stallSeconds,quoteSeconds,receiptSeconds,reminderSeconds]
    .every(n=>integer(n)&&n>0) && uint(minBalanceWei) && BigInt(minBalanceWei)>0n);
  const old=previousState??{version:1,checkedAt:0,active:{},watch:{}};
  check(old.version===1 && integer(old.checkedAt) && old.checkedAt<=now && old.active && old.watch);
  const active={},events=[],watch={};
  for(const code of codes) {
    const prior=old.active[code];
    if(!prior)continue;
    check(integer(prior.since)&&integer(prior.last)&&prior.since<=prior.last&&prior.last<=old.checkedAt);
    active[code]={since:prior.since,last:prior.last};
  }
  for(const key of ["quote","receipt","work","settlement","pending"]){
    const prev=old.watch[key];
    if(!prev)continue;
    check(integer(prev.since) && prev.since<=old.checkedAt && integer(prev.group) && integer(prev.cursor));
    watch[key]={since:prev.since,group:prev.group,cursor:prev.cursor};
  }
  function delayed(key,pending,limit,group=0,cursor=0) {
    if(!pending){delete watch[key];return false;}
    const prev=watch[key];
    if(!prev || prev.group!==group || cursor>prev.cursor) watch[key]={group,cursor,since:now};
    return now-watch[key].since>=limit;
  }
  // A skipped check preserves its last alert. Missing data cannot prove recovery.
  function flag(code,problem) {
    const prior=active[code];
    if(!problem) {
      if(prior)events.push(makeEvent(code,"recovered",now,prior.since));
      delete active[code];
    }else if(!prior || now-prior.last>=reminderSeconds){
      active[code]={since:prior?.since??now,last:now};
      events.push(makeEvent(code,prior?"reminder":"opened",now,active[code].since));
    }
  }
  if (typeof sample?.quicknetHealthy==="boolean") flag("quicknet",!sample.quicknetHealthy);
  if (typeof sample?.referenceHealthy==="boolean") flag("referenceCheck",!sample.referenceHealthy);
  const probe=sample?.probe;
  if(probe!==undefined || old.probeExpected===true) {
    const age=now-Date.parse(probe?.last?.startedAt)/1000;
    const fresh=age>=-5 && age<=probeSeconds;
    flag("probeStale",!fresh);
    if(fresh) {
      const last=probe.last;
      flag("probeOffline",last.ok!==true || last.commonBlock?.ok!==true ||
        !Array.isArray(last.heads) || last.heads.length!==2 || !last.heads.every(h=>h?.ok===true && h.fresh===true));
      flag("probeDegraded",!["ok","partial"].includes(probe.status));
      flag("probeIncomplete",probe.status==="partial" || probe.missingSlots>0);
    }
  }
  // Network readiness before the mine exists has no account nonce, queues or prices.
  if (sample?.mode==="prelaunch" && sample?.observations===undefined) {
    flag("rpc",sample.networkHealthy!==true);
    if (typeof sample.routeHealthy==="boolean") flag("quoteSource",!sample.routeHealthy);
    return finish();
  }
  const nodes=sample?.observations;
  const n=nodes?.[0];
  const valid=Array.isArray(nodes) && nodes.length===2 && nodes[0]!==nodes[1] && same(...nodes) &&
    n?.chainId===57073 && integer(n.block) && n.block>0 && /^0x[0-9a-f]{64}$/i.test(n.hash) &&
    BigInt(n.hash)>0n && integer(n.timestamp) && n.timestamp>0 && Array.isArray(n.upkeep) &&
    n.upkeep.length===6 && count(n.upkeep[0])===n.timestamp && n.upkeep.slice(1,3).every(x=>count(x)!==null) &&
    n.upkeep.slice(3).every(x=>typeof x==="boolean");
  flag("rpc",!valid);
  const fresh=valid && now-n.timestamp<=staleSeconds && n.timestamp-now<=3;
  if(valid)flag("stale",!fresh);
  if(fresh) {
    const {decision,progress}=sample;
    if (uint(n.ownerDeadline)) flag("ownerTransfer",BigInt(n.ownerDeadline)>0n);
    if (uint(n.adapterReadyAt)) flag("adapterChange",BigInt(n.adapterReadyAt)>0n);
    if (typeof n.purchasesPaused==="boolean") flag("purchasesPaused",n.purchasesPaused);
    if (typeof n.paused==="boolean") flag("entryPaused",n.paused);
    if (sample.simulated!==undefined) flag("simulationFailed",sample.simulated===false);
    if (Array.isArray(sample.alerts) && sample.purchaseChecked===true) {
      const has=prefix=>sample.alerts.some(code=>typeof code==="string" && code.startsWith(prefix));
      flag("purchaseState",has("PURCHASE_STATUS_"));
      if (!has("PURCHASE_STATUS_")) flag("policyMismatch",has("PURCHASE_POLICY_"));
      if (has("REFERENCE_") || has("LOCAL_QUOTE_")) flag("quoteSource",true);
      else if (sample.snapshot && Object.values(sample.snapshot.legs??{}).some(leg=>leg?.out)) flag("quoteSource",false);
    }
    const action=decision?.action;
    flag("hold",!actions.includes(action)||action==="hold");
    const balance=sample.balanceWei??n.balanceWei;
    flag("balanceUnknown",!uint(balance));
    if(uint(balance))flag("balanceLow",BigInt(balance)<BigInt(minBalanceWei));
    const status=sample.receipt;
    const unknown=n.receiptPending!==false || !integer(n.latestNonce) || n.latestNonce!==n.pendingNonce ||
      (n.pinnedNonce!=null && n.pinnedNonce!==n.latestNonce);
    if(status==="failed")flag("receiptFailed",true);
    else if(!unknown && ["confirmed","none"].includes(status))flag("receiptFailed",false);
    flag("receiptUnknown",(![undefined,"pending","none","confirmed","failed"].includes(status)) ||
      (unknown && status!=="pending" && status!=="failed"));
    flag("receiptDelayed",delayed("receipt",status==="pending" || unknown,receiptSeconds));
    const [,round,draw,processing,buys,allocating]=n.upkeep;
    const timeout=count(n.revealTimeout);
    const dues=[...(processing?[]:[round]),draw].map(Number).filter(Boolean).map(beaconTime);
    if(timeout) {
      flag("proofExpired",dues.some(t=>now>t+timeout));
      flag("proofLate",dues.some(t=>now>=t+Math.min(30,Math.floor(timeout/2)) && now<=t+timeout));
    }
    const cursor=count(progress?.cursor),total=count(progress?.total);
    const known=cursor!==null && total!==null && total>0 && cursor<=total;
    const overdue=delayed("pending",processing,Math.min(20,stallSeconds),Number(round));
    flag("progressUnknown",overdue && !known);
    flag("settlementPending",overdue);
    flag("settlementStalled",delayed("settlement",processing,stallSeconds,Number(round),known?cursor:0));
    const schedule=decision?.review?.schedule;
    const accumulating=schedule && ["GEM","QUOTRON"].every(k=>["idle","accumulating"].includes(schedule[k]?.reason)) &&
      count(n.amounts?.miner)===0 && count(n.amounts?.motherlode)===0;
    const deferred=!n.purchasesPaused && buys && !accumulating && (action==="deferBuys" || action==="reviewBounds" ||
      Object.values(decision?.review?.decisions??{}).some(d=>d?.status==="defer"));
    flag("quoteDelayed",delayed("quote",deferred,quoteSeconds));
    const busy=["autoRun","executeBuys","resolve","resolveJackpot","voidRound","voidJackpotDraw"].includes(action);
    const group=action==="autoRun"?count(n.autoDue?.[0]):action==="executeBuys"?Number(allocating):Number(
      ["resolveJackpot","voidJackpotDraw"].includes(action)?draw:round);
    const progressId=cursor??(integer(n.latestNonce)?n.latestNonce:0);
    flag("workStalled",delayed("work",busy,stallSeconds,group??0,progressId));
  }
  return finish();
  function finish() {
    const open=Object.keys(active);
    const status=open.some(k=>severity[k]==="critical")?"critical":open.length?"warning":"ok";
    return {status,active:open,events,state:{version:1,checkedAt:now,active,watch,
      probeExpected:probe!==undefined || old.probeExpected===true}};
  }
}

// Explicit opt-in only. Rebuild payloads from known codes, never serialize the caller's objects.
export async function sendInkAlerts(events,{enabled=false,url,fetchImpl=globalThis.fetch}={}) {
  if(enabled!==true)return {sent:0,status:"disabled"};
  try {
    check(Array.isArray(events) && events.length<=codes.length);
    if(!events.length)return {sent:0,status:"empty"};
    const dest=new URL(url);
    check(dest.protocol==="https:" && !dest.username && !dest.password && !dest.hash);
    const clean=events.map(({code,kind,at,since})=>{
      check(codes.includes(code) && ["opened","reminder","recovered"].includes(kind) &&
        integer(at) && integer(since) && since<=at);
      return makeEvent(code,kind,at,since);
    });
    const reply=await fetchImpl(dest.href,{method:"POST",redirect:"error",credentials:"omit",
      headers:{"content-type":"application/json"},body:JSON.stringify({service:"InkMine",chainId:57073,events:clean}),
      signal:AbortSignal.timeout(5000)});
    await reply.body?.cancel();
    if(reply.ok===true)return {sent:clean.length,status:"delivered"};
  }catch{/* Never print the destination, payload, network diagnostics or response. */}
  return {sent:0,status:"failed"};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try {
    const [mode,...extra]=process.argv.slice(2);
    check(!extra.length);
    if(mode==="--demo"){
      const start=1800000000;
      let state=null;
      for(const elapsed of [0,30,90,100]){
        const now=start+elapsed,processing=elapsed<100;
        const n={chainId:57073,block:1000+elapsed,hash:"0x"+"ab".repeat(32),timestamp:now,
          latestNonce:1,pendingNonce:1,receiptPending:false,revealTimeout:256,
          upkeep:[now,processing?1:0,0,processing,false,false]};
        const result=evaluateInkAlerts({observations:[n,structuredClone(n)],balanceWei:"2000000000000000",
          progress:{cursor:2,total:4},decision:{action:processing?"processSettlement":"idle"}},state,{now});
        state=result.state;
        console.log(JSON.stringify({demo:true,status:result.status,events:result.events}));
      }
    }else if(mode==="--stdin"){
      let data="";
      for await(const chunk of process.stdin){data+=chunk;check(data.length<=262144);}
      const {sample,state}=JSON.parse(data);
      const result=evaluateInkAlerts(sample,state);
      console.log(JSON.stringify(result));
      if(result.status!=="ok")process.exitCode=2;
    }else throw Error();
  }catch{console.error("Invalid alert input. Use --demo or --stdin.");process.exitCode=1;}
}
