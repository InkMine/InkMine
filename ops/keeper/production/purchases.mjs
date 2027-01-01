// Dedicated path for a reviewed direct-pool policy. The scheduler always checks settlements first.
import {isDeepStrictEqual as same} from "node:util";
import {Interface,Transaction,id,isHexString,keccak256,toQuantity} from "ethers";
import {openInkReadView} from "../../../scripts/ink-quotes.mjs";
import {readWithRetry,rpc} from "../../../scripts/check-ink.mjs";
import {publicDeployment,readSchedule} from "../../../scripts/ink-upkeep.mjs";
import {purchaseSchedule} from "../../../scripts/purchase-window.mjs";
import {rehearseKeeper} from "../../../scripts/keeper-rehearsal.mjs";
import {reserveKeeperNonce,bindKeeperHash,reconcileKeeperJournal} from "../../../scripts/keeper-journal.mjs";
import {assertKeeperFees,KeeperFeeError} from "../../../scripts/ink-signer.mjs";
import {beaconTime} from "../../../frontend/quicknet.mjs";

const requireCheck=ok=>{if(!ok)throw Error("Purchase review failed");};
const abi=new Interface(["function setSwapBounds(address,uint256,uint256)","function executeBuys()"]);
const digest=data=>id(JSON.stringify(data,(_,v)=>typeof v==="bigint"?String(v):v));
const endpoints=["https://rpc-gel.inkonchain.com","https://ink-rpc.publicnode.com"];
const routes={HKT:["miner","motherlode"],QUOTRON:["prize"],GEM:["buyback"]};
const largeBatchUsdc=250000000n;
const maxGas={setSwapBounds:180000n,executeBuys:12000000n};
const big=n=>typeof n==="bigint"&&n>0n&&n<(1n<<255n);
const hold=reason=>({status:"hold",reason});

export function quietWindow(n,at){
 return !n.paused&&!n.purchasesPaused&&!n.retired&&!n.upkeep[3]&&!n.ownerDeadline&&!n.adapterReadyAt&&
   !n.autoDue[0]&&n.upkeep.slice(1,3).every(b=>!b||beaconTime(b)>at+25);
}

// The contract attempts *all* due legs in one call. One stale but still live unreviewed floor can
// otherwise permit another trade, even if the current intent was only to continue HKT distribution.
export function selectPurchase(n,prices,at,previous){
 requireCheck(quietWindow(n,at)&&n.timestamp<=at&&at-n.timestamp<=12);
 const schedule=purchaseSchedule(n);
 let spend=0n;
 const pricesUsed={},due={};
 const updates=[];
 for(const [symbol,legs] of Object.entries(routes)){
  const amounts=legs.filter(k=>k!=="miner"||!n.allocating).map(k=>n.amounts[k]).filter(Boolean);
  if(!amounts.length||symbol!=="HKT"&&!schedule[symbol].eligible)continue;
  const q=prices[symbol],live=n.live[symbol];
  if(!q){
   // Missing quotations cannot authorize trades. Even a recent prior bound must first expire.
   requireCheck(live.rate===0n||live.until<BigInt(n.timestamp));
   continue;
  }
  const lower=q.minimumPerUsdc,upper=q.maximumPerUsdc??lower*10000n/9900n;
  requireCheck(big(lower)&&big(upper)&&upper>=lower&&upper<=lower*10000n/9900n+2n&&
    Number.isSafeInteger(q.validUntil)&&q.validUntil>=n.timestamp+60&&q.validUntil<=n.timestamp+120);
  for(const amount of amounts){
   requireCheck(big(amount)&&amount<(1n<<127n)&&amount*lower>=1000000n&&amount*upper<(1n<<256n));
   spend+=amount;
  }
  due[symbol]=amounts;
  pricesUsed[symbol]={lower,upper};
  if(live.rate>upper&&live.until>=BigInt(n.timestamp))throw Error("LIVE_FLOOR_WAIT");
  if(live.rate<lower||live.until<BigInt(at+25)||live.until>BigInt(q.validUntil))
   updates.push(symbol);
 }
 if(!spend&&!n.allocating)return;
 const method=updates.length?"setSwapBounds":"executeBuys";
 const args=[];
 if(updates.length){
  const symbol=updates[0],q=prices[symbol],{lower,upper}=pricesUsed[symbol];
  const existing=n.live[symbol];
  const floor=existing.until>=BigInt(n.timestamp)&&existing.rate>lower?existing.rate:lower;
  const rate=previous?.args[1]===undefined?floor:BigInt(previous.args[1]);
  const expiry=previous?.args[2]===undefined?q.validUntil:Number(previous.args[2]);
  requireCheck(rate>=floor&&rate<=upper&&expiry>=at+35&&expiry<=q.validUntil);
  args.push(n.tokens[symbol],String(rate),String(expiry));
 }
 const scope={method,args,spend,due,amounts:n.amounts,live:n.live,purchaseStatus:n.purchaseStatus,
  allocating:n.allocating,opening:n.opening,roundId:n.roundId,epoch:n.epoch,upkeep:n.upkeep.slice(1)};
 if(previous)requireCheck(same(previous,scope));
 return scope;
}

async function readAndSimulate({policy,journal,read,now,quote,onSkip},anchor){
 const d=publicDeployment(policy.deployment);
 const view=await openInkReadView({read,now});
 const rows=await Promise.all(view.nodes.map(async node=>{
  const [state,counts,balance]=await Promise.all([readSchedule(node,d),node.nonces(d.keeper),node.balance(d.keeper)]);
  requireCheck(counts.length===3&&counts.every(k=>k===toQuantity(journal.nextNonce)));
  return {state:{...state,pinnedNonce:journal.nextNonce,latestNonce:journal.nextNonce,
    pendingNonce:journal.nextNonce,receiptPending:false},balance};
 }));
 requireCheck(same(...rows));
 const [{state:n,balance}]=rows;
 const dec=rehearseKeeper(rows.map(r=>r.state),{now:now()});
 requireCheck(["deferBuys","executeBuys"].includes(dec.action)&&quietWindow(n,now())&&
   n.owner===policy.owner&&n.fees===policy.feeRecipient&&n.keeper===d.keeper&&n.mine===d.mine&&
   journal.keeper===n.keeper&&journal.chainId===57073&&journal.receiptPending===false);
 const prices=await quote({view,state:structuredClone(n),deployment:structuredClone(d),now:now(),read,onSkip});
 const scope=selectPurchase(n,prices,now(),anchor?.scope);
 if(!scope)return;
 const {method,args}=scope,gasLimit=maxGas[method];
 const {maxFeePerGas,maxPriorityFeePerGas,maxExecutionFeeWei}=policy;
 requireCheck(gasLimit<=policy.maxGasLimit&&gasLimit*maxFeePerGas<=maxExecutionFeeWei&&
  balance>=2n*maxExecutionFeeWei+gasLimit*maxFeePerGas);
 const validUntil=anchor?.validUntil??n.timestamp+20;
 const original=anchor?.original??view.head;
 requireCheck(n.block>=original.block&&n.timestamp>=original.timestamp&&validUntil>now()+6);
 const tx={type:2,chainId:57073,to:d.mine,data:abi.encodeFunctionData(method,args),value:0n,
  gasLimit,maxFeePerGas,maxPriorityFeePerGas,nonce:n.pinnedNonce,accessList:[]};
 const {unsignedHash}=Transaction.from(tx);
 const approval=digest({domain:"InkMine/pool-purchases/v1",policy,original,scope,validUntil,unsignedHash});
 if(anchor)requireCheck(approval===anchor.approval);
 const tag=toQuantity(n.block),atTag=toQuantity(original.block);
 const call={from:n.keeper,to:tx.to,data:tx.data,value:"0x0",gas:toQuantity(tx.gasLimit),
   maxFeePerGas:toQuantity(maxFeePerGas),maxPriorityFeePerGas:toQuantity(maxPriorityFeePerGas)};
 await assertKeeperFees(read,view.head,tx,now);
 await Promise.all(endpoints.map(async url=>{
  const [old,code,result,...counts]=await readWithRetry(read,url,[
   ["eth_getBlockByNumber",atTag,false],["eth_getCode",n.keeper,tag],["eth_call",call,tag],
   ...[tag,"latest","pending"].map(t=>["eth_getTransactionCount",n.keeper,t])]);
  requireCheck(code==="0x"&&result==="0x"&&old.hash===original.hash&&Number(old.number)===original.block&&
   Number(old.timestamp)===original.timestamp&&counts.length===3&&counts.every(c=>c===toQuantity(n.pinnedNonce)));
 }));
 await view.confirm();
 requireCheck(now()>=n.timestamp&&now()+6<validUntil&&quietWindow(n,now()));
 return {approval,original,simulatedAt:view.head,scope,validUntil,tx,unsignedHash};
}

// Only read-only promises enter this race. A late result has no path to nonce reservation or signing.
function readBefore(deadline,get){
 const remain=Math.ceil(deadline-performance.now());
 if(remain<=0)throw Error("PURCHASE_TIMEOUT");
 let timer;
 const expiry=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("PURCHASE_TIMEOUT")),remain);});
 return Promise.race([Promise.resolve().then(get),expiry]).finally(()=>clearTimeout(timer));
}

export function createPurchaseRunner({quote}){
 requireCheck(typeof quote==="function");
 let busy=false,last,delayedUntil=0;
 return async function purchases({policy,journal,directory,read=rpc,now,signTransaction,submit}){
  if(busy)return hold("BUSY");
  if(now()<delayedUntil)return hold("PURCHASE_BACKOFF");
  busy=true;
  let reason="PURCHASE_REVIEW";
  const skipped={};
  const onSkip=(symbol,value)=>{
   if(Object.hasOwn(routes,symbol))skipped[symbol]=typeof value==="string"&&/^[A-Z0-9_]{1,48}$/.test(value)?value:"QUOTE_UNAVAILABLE";
  };
  try{
   const deadline=performance.now()+14000;
   const timedRead=(url,calls)=>readBefore(deadline,()=>read(url,calls));
   const context={policy,journal,read:timedRead,now,quote,onSkip};
   const first=await readBefore(deadline,()=>readAndSimulate(context));
   if(!first){
    if(Object.keys(skipped).length){delayedUntil=now()+15;return {...hold("QUOTE_UNAVAILABLE"),skipped};}
    return {status:"idle",action:"deferBuys"};
   }
   const {tx,scope,validUntil,unsignedHash}=first;
   const fingerprint=digest({method:scope.method,token:scope.args[0],amounts:scope.amounts,allocating:scope.allocating});
   if(last?.key===fingerprint&&now()<last.until&&!scope.allocating)return hold("PURCHASE_RETRY_WAIT");
   const {keeper}=journal;
   const [next,latest]=await readBefore(deadline,()=>Promise.all([
     readAndSimulate(context,first),
     signTransaction?reconcileKeeperJournal({directory,keeper,read:timedRead,now}):null
   ]));
   requireCheck(next?.approval===first.approval&&next.unsignedHash===unsignedHash);
   const action=scope.method;
   const budget={plannedUsdcRaw:String(scope.spend),largePurchase:scope.spend>=largeBatchUsdc};
   if(!signTransaction&&!submit)return {status:"simulated",action,skipped,...budget};
   requireCheck(typeof signTransaction==="function"&&typeof submit==="function");
   await assertKeeperFees(timedRead,next.simulatedAt,tx,now);
   requireCheck(performance.now()<deadline&&same(latest,journal)&&now()>=first.original.timestamp&&now()+6<validUntil);
   const reservation={directory,keeper,nonce:tx.nonce,to:tx.to};
   reason="PURCHASE_SIGNING_UNCERTAIN";
   reserveKeeperNonce(reservation);
   const raw=await signTransaction(tx);
   requireCheck(isHexString(raw,true)&&raw.length<=2048);
   const signed=Transaction.from(raw);
   requireCheck(signed.isSigned()&&signed.from===keeper&&signed.unsignedHash===unsignedHash&&
    signed.serialized===raw.toLowerCase()&&signed.hash===keccak256(raw));
   const txHash=signed.hash;
   bindKeeperHash({...reservation,txHash});
   requireCheck(now()>=first.original.timestamp&&now()+5<validUntil);
   reason="PURCHASE_SUBMISSION_UNCERTAIN";
   requireCheck(await submit(raw,txHash)===txHash);
   // A successful executeBuys receipt can still leave a failed leg pending. Avoid a hot retry loop.
   last={key:fingerprint,until:now()+(scope.method==="executeBuys"?90:20)};
   return {status:"pending",action,txHash,skipped,...budget};
  }catch(error){
   if(reason==="PURCHASE_REVIEW"&&error instanceof KeeperFeeError)return {...hold(error.message),skipped};
   if(reason==="PURCHASE_REVIEW"&&["LIVE_FLOOR_WAIT","PURCHASE_TIMEOUT"].includes(error.message))reason=error.message;
   delayedUntil=now()+15;
   return {...hold(reason),skipped};
  }finally{busy=false;}
 };
}
