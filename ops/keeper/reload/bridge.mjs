// Future release only. The existing systemd service owns its lock, signer, transport and journal.
import {lstatSync,readFileSync} from "node:fs";
import {isDeepStrictEqual as same} from "node:util";
import {join} from "node:path";
import {openInkReadView} from "../../../scripts/ink-quotes.mjs";
import {publicDeployment,readSchedule} from "../../../scripts/ink-upkeep.mjs";
import {reconcileKeeperJournal} from "../../../scripts/keeper-journal.mjs";
import {policyFor,tick as baseTick} from "../production/engine.mjs";
import {checkFactory,reviewFactory} from "./queue.mjs";
import {createReloadTick} from "./scheduler.mjs";

// Hash of the reviewed ReloadMinerFactory deployed runtime, with this specific immutable Ink mine.
export const reviewedRuntime="0xd5489d2aa915716b2ba46f690bcf1bced10e0189857452c29740d11a2ff76b38";
export const reviewedMine="0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38";
const check=ok=>{if(!ok)throw Error("Reload upgrade check failed");};
const seconds=()=>Math.floor(Date.now()/1000);

export function pinnedSpec(spec,policy){
 check(same(policy,policyFor(policy.deployment))&&policy.deployment.mine===reviewedMine);
 const verified=reviewFactory(spec,policy);
 check(verified.factoryHash===reviewedRuntime);
 return verified;
}

export async function verifyFactory(policy,spec,{read,now=seconds}){
 const reviewed=pinnedSpec(spec,policy);
 const view=await openInkReadView({read,now});
 const [{count},n]=await Promise.all([
  checkFactory(view,reviewed),readSchedule(view,publicDeployment(policy.deployment),{includePurchases:false})
 ]);
 check(n.keeper===policy.deployment.keeper&&n.owner===policy.owner&&n.fees===policy.feeRecipient&&
  !n.retired&&!n.ownerDeadline&&!n.adapterReadyAt&&n.mine===reviewedMine);
 await view.confirm();
 return {factory:reviewed.factory,factoryHash:reviewedRuntime,mine:n.mine,block:n.block,hash:n.hash,
  timestamp:n.timestamp,paused:n.paused,active:String(count)};
}

// This preflight runs only after the existing service has stopped and its exclusive lock is held.
// Reject pending journals before reconciliation, as normal reconciliation may record a pending receipt.
function settledRecord(directory,keeper){
 const path=join(directory,"keeper-state.json");
 const dir=lstatSync(directory),st=lstatSync(path);
 check(dir.isDirectory()&&st.isFile()&&st.nlink===1&&st.uid===process.getuid()&&dir.uid===st.uid&&
  !(st.mode&0o077)&&!(dir.mode&0o077)&&st.size<=4096&&!lstatSync(join(directory,"keeper-next.json"),{throwIfNoEntry:false}));
 const text=readFileSync(path,"utf8");
 const {state}=JSON.parse(text);
 check(state?.keeper===keeper&&state.chainId===57073&&state.pending===null&&Number.isSafeInteger(state.nextNonce));
 return {text,dev:st.dev,ino:st.ino,nonce:state.nextNonce};
}
export async function verifyCheckpoint(policy,spec,{directory,read,now=seconds,rollback=false}){
 const keeper=policy.deployment.keeper;
 const before=settledRecord(directory,keeper);
 const [journal,report]=await Promise.all([reconcileKeeperJournal({directory,keeper,read,now}),
  rollback?Promise.resolve({rollback:true}):verifyFactory(policy,spec,{read,now})]);
 check(journal.receiptPending===false&&journal.nextNonce===before.nonce&&same(before,settledRecord(directory,keeper)));
 return {...report,keeper,nonce:journal.nextNonce};
}

export function createBridge({policy,spec,authorized,verify=verifyFactory,primary=baseTick,candidate=createReloadTick}){
 const pinned=pinnedSpec(spec,policy);
 const withReload=candidate(pinned);
 let ready=false,busy=false,retryAfter=0;
 return async function foreground(options){
  if(busy)return {status:"hold",reason:"BUSY",reloadEnabled:false};
  busy=true;
  try{
   const {read,now=seconds}=options;
   check(same(options.policy,policy));
   const allowed=()=>{try{return same(authorized(),pinned);}catch{return false;}};
   if(!allowed()){ready=false;retryAfter=0;}
   else if(!ready&&now()>=retryAfter){
    let timer;
    try{
     // Only public reads enter the race. A timeout must not stop baseline settlement.
     await Promise.race([verify(policy,pinned,{read,now}),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error("Verification timeout")),9000);
     })]);
     ready=allowed();
    }catch{ready=false;retryAfter=now()+30;}
    finally{clearTimeout(timer);}
   }
   const enabled=ready&&allowed();
   const result=await (enabled?withReload({...options,reloadAllowed:allowed}):primary(options));
   if(result.reloadWarning==="RELOAD_DISABLED"){ready=false;retryAfter=0;}
   if(result.reloadWarning==="RELOAD_REVIEW"){ready=false;retryAfter=now()+30;}
   return {...result,reloadEnabled:enabled&&ready,reloadFactory:pinned.factory};
  }finally{busy=false;}
 };
}
