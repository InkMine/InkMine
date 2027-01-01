// No wallet or network endpoint configuration. Called inside a single foreground settlement-service tick.
import {isDeepStrictEqual as same} from "node:util";
import {Interface,Transaction,id,isHexString,keccak256,toQuantity} from "ethers";
import {openInkReadView} from "../../../scripts/ink-quotes.mjs";
import {publicDeployment,readSchedule} from "../../../scripts/ink-upkeep.mjs";
import {reconcileKeeperJournal,reserveKeeperNonce,bindKeeperHash} from "../../../scripts/keeper-journal.mjs";
import {assertKeeperFees,KeeperFeeError} from "../../../scripts/ink-signer.mjs";
import {policyFor} from "../production/engine.mjs";
import {BATCH,eligibleWindow,readQueue,recheckQueue,reviewFactory} from "./queue.mjs";

const abi=new Interface(["function runBatch(uint256 expected,address[] accounts,uint256[] revisions) returns(uint8 successMask)"]);
const urls=["https://rpc-gel.inkonchain.com","https://ink-rpc.publicnode.com"];
const check=ok=>{if(!ok)throw Error("Reload candidate check failed");};
const fingerprint=v=>id(JSON.stringify(v,(_,x)=>typeof x==="bigint"?String(x):x));
const preempt=()=>{throw Error("RELOAD_PREEMPTED");};
const sameWindow=(a,b)=>a.windowId===b.windowId&&a.closesAt===b.closesAt;
const available=(balance,tx,p)=>balance>=tx.gasLimit*tx.maxFeePerGas+2n*p.maxExecutionFeeWei;

export function batchTx(policy,spec,journal,selected){
 check(selected.length>0&&selected.length<=BATCH&&new Set(selected.map(r=>r.address)).size===selected.length);
 const {id,deadline}=selected[0];
 check(selected.every(r=>r.id===id&&r.id>0n&&r.deadline===deadline&&r.revision>0n));
 const {maxFeePerGas,maxPriorityFeePerGas}=policy;
 const gasLimit=400000n+3950000n*BigInt(selected.length);
 check(gasLimit<=policy.maxGasLimit&&gasLimit*maxFeePerGas<=policy.maxExecutionFeeWei);
 const data=abi.encodeFunctionData("runBatch",[id,selected.map(r=>r.address),selected.map(r=>r.revision)]);
 return {chainId:57073,type:2,nonce:journal.nextNonce,to:spec.factory,value:0n,data,gasLimit,maxFeePerGas,
  maxPriorityFeePerGas,accessList:[]};
}
export function passedOrders(selected,mask){
 check(typeof mask==="bigint"&&mask>=0n&&mask<(1n<<BigInt(selected.length)));
 return selected.filter((_,i)=>mask&(1n<<BigInt(i)));
}

async function simulate(ctx,n,tx,anchor){
 await assertKeeperFees(ctx.read,n,tx,ctx.now);
 const tag=toQuantity(n.block);
 const call={from:n.keeper,to:tx.to,data:tx.data,value:"0x0",gas:toQuantity(tx.gasLimit),
   maxFeePerGas:toQuantity(tx.maxFeePerGas),maxPriorityFeePerGas:toQuantity(tx.maxPriorityFeePerGas)};
 const rows=await Promise.all(urls.map(async url=>{
  const [old,code,result,...nonces]=await ctx.read(url,[
   ["eth_getBlockByNumber",toQuantity(anchor.block),false],["eth_getCode",n.keeper,tag],["eth_call",call,tag],
   ...[tag,"latest","pending"].map(t=>["eth_getTransactionCount",n.keeper,t])]);
  check(old.hash===anchor.hash&&Number(old.number)===anchor.block&&Number(old.timestamp)===anchor.timestamp&&code==="0x"&&
   nonces.length===3&&nonces.every(v=>v===toQuantity(tx.nonce))&&isHexString(result,32));
  const [mask]=abi.decodeFunctionResult("runBatch",result);
  check(abi.encodeFunctionResult("runBatch",[mask])===result);
  return mask;
 }));
 check(same(...rows));
 return rows[0];
}

async function inspect(ctx,anchor){
 const {policy,spec,read,now,initial}=ctx;
 const view=await openInkReadView({read,now});
 const d=publicDeployment(policy.deployment);
 const [n,...balances]=await Promise.all([readSchedule(view,d,{includePurchases:false}),
  ...view.nodes.map(node=>node.balance(d.keeper))]);
 check(same(...balances)&&n.owner===policy.owner&&n.fees===policy.feeRecipient&&n.keeper===d.keeper&&
  n.block>=anchor.block&&n.timestamp>=anchor.timestamp&&n.mine===spec.mine);
 if(!eligibleWindow(n,now())||!sameWindow(n,initial))preempt();
 return {n,view,balance:balances[0]};
}

async function prepare(ctx,cursor){
 const {policy,spec,initial,journal,now}=ctx;
 const first=await inspect(ctx,initial);
 const queue=await readQueue(first.view,spec,first.n,cursor);
 const result={next:queue.next,active:queue.active,failed:queue.failed};
 if(!queue.selected.length){
  await first.view.confirm();
  return result;
 }
 const tx=batchTx(policy,spec,journal,queue.selected);
 check(available(first.balance,tx,policy));
 const mask=await simulate(ctx,first.n,tx,initial);
 await first.view.confirm();
 const selected=passedOrders(queue.selected,mask);
 result.failed+=queue.selected.length-selected.length;
 if(!selected.length)return result;
 const proposed=batchTx(policy,spec,journal,selected);
 const hash=Transaction.from(proposed).unsignedHash;
 const until=Math.min(first.n.timestamp+20,Number(first.n.closesAt)-5);
 const approval=fingerprint({policy,spec,anchor:first.view.head,selected,hash,until});
 const second=await inspect(ctx,first.n);
 const current=await recheckQueue(second.view,spec,second.n,selected);
 check(same(selected,current));
 const verified=batchTx(policy,spec,journal,current);
 const unsignedHash=Transaction.from(verified).unsignedHash;
 check(available(second.balance,verified,policy)&&fingerprint({policy,spec,anchor:first.view.head,selected:current,
  hash:unsignedHash,until})===approval);
 const finalMask=await simulate(ctx,second.n,verified,first.n);
 check(passedOrders(current,finalMask).length===current.length);
 await second.view.confirm();
 if(!eligibleWindow(second.n,now())||now()+6>=until)preempt();
 return {...result,tx:verified,unsignedHash,until,selected:current,anchor:first.view.head,simulatedAt:second.view.head};
}

// The timeout covers network reads and simulations only. Late responses cannot reserve or sign.
async function readBefore(end,fn){
 const budget=Math.ceil(end-performance.now());
 if(budget<=0)throw Error("RELOAD_TIMEOUT");
 let timer;
 const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("RELOAD_TIMEOUT")),budget);});
 try{return await Promise.race([Promise.resolve().then(fn),timeout]);}finally{clearTimeout(timer);}
}

export function createCandidate(reviewedFactory){
 const configured=structuredClone(reviewedFactory);
 let cursor=0,busy=false,blockedUntil=0;
 return async function candidate(options){
  const {initial,policy,journal,directory,read,now,signTransaction,submit,reloadAllowed}=options;
  if(busy||!configured||now()<blockedUntil||!eligibleWindow(initial,now()))return {kind:"skip"};
  busy=true;
  let locked=false,reason="RELOAD_REVIEW";
  try{
   const spec=reviewFactory(configured,policy);
   check(same(policy,policyFor(policy.deployment))&&initial.keeper===policy.deployment.keeper&&
     initial.owner===policy.owner&&initial.fees===policy.feeRecipient&&initial.mine===policy.deployment.mine);
   check(journal.chainId===57073&&journal.keeper===initial.keeper&&journal.receiptPending===false&&
     initial.receiptPending===false&&initial.pinnedNonce===journal.nextNonce&&initial.pendingNonce===journal.nextNonce&&
     initial.latestNonce===journal.nextNonce);
   const live=Boolean(signTransaction||submit);
   check(!live||typeof signTransaction==="function"&&typeof submit==="function"&&typeof reloadAllowed==="function");
   const end=performance.now()+11000;
   const boundedRead=(url,calls)=>readBefore(end,()=>read(url,calls));
   // Only read-only inputs enter the cancellable stage.
   const stage={policy,spec,initial,journal,now,read:boundedRead};
   const [result,current]=await readBefore(end,()=>Promise.all([prepare(stage,cursor),
    live?reconcileKeeperJournal({directory,keeper:journal.keeper,read:boundedRead,now}):journal]));
   if(!same(current,journal))return {kind:"handled",status:"hold",reason:"CHECKPOINT"};
   cursor=result.next;
   const report={activeAccounts:result.active,skippedAccounts:result.failed};
   if(!result.tx){
    if(!result.active)blockedUntil=now()+10;
    return {kind:"skip",...report};
   }
   const {tx,unsignedHash,until,selected}=result;
   const status={...report,action:"reloadBatch",window:String(initial.windowId),attempts:selected.length};
   // A fee spike or operator revocation during review must not consume a nonce.
   await readBefore(end,()=>assertKeeperFees(boundedRead,result.simulatedAt,tx,now));
   if(performance.now()>=end||now()<result.anchor.timestamp||now()+6>=until||!eligibleWindow(initial,now()))preempt();
   check(same(tx,batchTx(policy,spec,journal,selected))&&Transaction.from(tx).unsignedHash===unsignedHash);
   if(reloadAllowed&&reloadAllowed()!==true)return {kind:"skip",warning:"RELOAD_DISABLED"};
   if(!live)return {kind:"handled",...status,status:"simulated"};
   // This is the same journal as the settlement signer, under the same process-wide service lock.
   const reservation={directory,keeper:journal.keeper,nonce:journal.nextNonce,to:spec.factory};
   reason="RELOAD_SIGNING_UNCERTAIN";
   locked=true;
   reserveKeeperNonce(reservation);
   const raw=await signTransaction(tx);
   check(isHexString(raw,true)&&raw.length<=2048);
   const signed=Transaction.from(raw);
   check(signed.isSigned()&&signed.from===journal.keeper&&signed.unsignedHash===unsignedHash&&
    signed.serialized===raw.toLowerCase()&&signed.hash===keccak256(raw));
   const txHash=signed.hash;
   bindKeeperHash({...reservation,txHash});
   check(now()>=result.anchor.timestamp&&now()+5<until);
   reason="RELOAD_SUBMISSION_UNCERTAIN";
   check(await submit(raw,txHash)===txHash);
   return {kind:"handled",...status,status:"pending",txHash};
  }catch(error){
   if(locked)return {kind:"handled",status:"hold",reason};
   if(error instanceof KeeperFeeError)return {kind:"handled",action:"reloadBatch",status:"hold",reason:error.message};
   if(error?.message==="RELOAD_PREEMPTED")return {kind:"preempt"};
   cursor=(cursor+BATCH)%Number.MAX_SAFE_INTEGER;
   blockedUntil=now()+10;
   return {kind:"skip",warning:error?.message==="RELOAD_TIMEOUT"?"RELOAD_TIMEOUT":"RELOAD_REVIEW"};
  }finally{busy=false;}
 };
}
