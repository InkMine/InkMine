// Settlement policy for the fixed InkMine launch. Purchases have a separate policy. No administrative calls.
import {isDeepStrictEqual as same} from "node:util";
import {Interface,Transaction,getAddress,id,isHexString,toQuantity,keccak256} from "ethers";
import {rpc} from "../../../scripts/check-ink.mjs";
import {publicDeployment,readSchedule} from "../../../scripts/ink-upkeep.mjs";
import {openInkReadView,checkGemPool} from "../../../scripts/ink-quotes.mjs";
import {rehearseKeeper} from "../../../scripts/keeper-rehearsal.mjs";
import {createInkExecution} from "../../../scripts/ink-execution.mjs";
import {beaconTime} from "../../../frontend/quicknet.mjs";
import {quicknet} from "../runtime.mjs";
import {quietWindow} from "./purchases.mjs";

const owner=getAddress("0xc91c538cbB71C6E1C63361F816F9Ccdb4fD5dD9c");
const feeRecipient=getAddress("0x4B390e80e8863A14b44EAB4B365588f1e4A1d2D4");
const keeper=getAddress("0xD7F59904C285779A272C10d4557ED3ed74F8599b");
const gem=getAddress("0x950001ef0f9CaCD550BE41016f6cD65b26b7C8C8");
const market="0xd083fabc5374a84d4cbb7f9711c160e4e7f3a6d7e6416111944ef97d8d30bc10";
const factory="0x30889B9CFd9AdCDd1aF95EBA34EFce855ED55A97";
const clock=()=>Math.floor(Date.now()/1000);
const abi=new Interface(["function resolve(bytes)","function resolveJackpot(bytes)","function processSettlement()",
 "function voidRound()","function voidJackpotDraw()","function run(uint256,uint256)"]);
const limits=Object.freeze({resolve:14000000n,resolveJackpot:1800000n,processSettlement:14000000n,
 voidRound:3100000n,voidJackpotDraw:500000n,autoRun:10500000n});
export const caps=Object.freeze({maxGasLimit:14000000n,maxFeePerGas:200000000n,maxPriorityFeePerGas:1000000n,
 maxExecutionFeeWei:2800000000000000n});
const requireCheck=ok=>{if(!ok)throw Error("Keeper policy or chain check failed");};
export function policyFor(manifest){
 const d=publicDeployment(manifest);
 requireCheck(d.keeper===keeper && d.gem===gem && d.market?.launchId===8n && d.market.poolId===market &&
   Object.entries(d).every(([k,v])=>typeof v!=="string"||manifest[k]===v));
 return {deployment:structuredClone(manifest),owner,feeRecipient,...caps};
}

// Separate check before the operator consents to the first checkpoint. This never creates an account.
export async function baselineFor(manifest,{read=rpc,now=clock,proof=quicknet}={}){
 const p=policyFor(manifest),d=publicDeployment(p.deployment);
 const v=await openInkReadView({read,now});
 const [n,[pool,amounts,controller,closed],counts,balances,signature]=await Promise.all([
  readSchedule(v,d),
  v.calls([[factory,"poolKeyOfMarket(uint256,uint256) view returns(address,address,uint24,int24,address)",8n,0n],
   [d.mine,"rewardPool() view returns(uint256)"],[d.mine,"keeper() view returns(address)"],[d.mine,"paused() view returns(bool)"]]),
  Promise.all(v.nodes.map(node=>node.nonces(keeper))),Promise.all(v.nodes.map(node=>node.balance(keeper))),
  proof(Math.floor((now()-beaconTime(1)-12)/3)+1)
 ]);
 checkGemPool(pool,gem,market);
 requireCheck(n.owner===owner&&n.fees===feeRecipient&&controller[0]===keeper&&!n.retired&&closed[0]&&
   n.paused&&!n.settling&&!n.refunding&&!n.ownerDeadline&&!n.adapterReadyAt&&
   !n.upkeep.slice(1).some(Boolean)&&amounts[0]===90000n*10n**18n&&isHexString(signature,48)&&BigInt(signature)>0n);
 requireCheck(same(...counts)&&counts[0].length===3&&counts[0].every(x=>x===counts[0][0])&&
   Number.isSafeInteger(Number(counts[0][0]))&&same(...balances)&&balances[0]>caps.maxExecutionFeeWei);
 const codes=await Promise.all(["https://rpc-gel.inkonchain.com","https://ink-rpc.publicnode.com"].map(
  url=>read(url,[["eth_getCode",keeper,toQuantity(v.head.block)]])));
 requireCheck(codes.every(row=>same(row,["0x"])));
 await v.confirm();
 return {chainId:57073,keeper,block:v.head.block,hash:v.head.hash,nextNonce:Number(counts[0][0])};
}

// The following function independently reconstructs each approved transaction from verified queues.
// No signing target, calldata, fee or approval digest can be supplied by the network.
export function decisionFor(observations,now,proof){
 const d=rehearseKeeper(observations,{now,proofReady:proof?[proof.beacon]:[]});
 const n=observations[0];
 if(!Object.hasOwn(limits,d.action))return {action:d.action};
 const method=d.action==="autoRun"?"run":d.action;
 const args=[];
 if(method==="resolve"||method==="resolveJackpot"){
  requireCheck(d.beacon===proof?.beacon&&isHexString(proof.signature,48)&&BigInt(proof.signature)>0n);
  args.push(proof.signature);
 } else if(method==="run")args.push(d.id.toString(),"3");
 const validUntil=Math.min(n.timestamp+30,proof&&d.action.startsWith("resolve")?d.expiresAt:Infinity,method==="run"?Number(n.closesAt):Infinity);
 if(now<n.timestamp||now+5>=validUntil||now-n.timestamp>20)return {action:"refresh"};
 return {action:d.action,method,args,validUntil,to:method==="run"?n.autoMiner:n.mine};
}
export async function dueProof(observations,now,load=quicknet){
 const [{upkeep:[,round,draw,processing],timestamp}]=observations;
 if(processing)return;
 // An expired beacon must never wait for an unrelated proof.
 if([round,draw].some(b=>b&&timestamp>beaconTime(b)+256))return;
 for(const b of [round,draw]){
   if(b&&timestamp>=beaconTime(b)&&now+8<beaconTime(b)+256){
    try{
     const signature=await load(Number(b));
     if(isHexString(signature,48)&&BigInt(signature)>0n)return {beacon:Number(b),signature};
    }catch{} // A missing proof is retried on the next cycle. Never substitute a different round.
   }
 }
}

export function independentApproval(p,request,review,now){
 const [n]=request.observations;
 const d=decisionFor(request.observations,now,request.proof);
 requireCheck(d.method&&d.action===review.action&&n.keeper===keeper&&n.mine===p.deployment.mine&&
  n.adapter===p.deployment.adapter&&n.autoMiner===p.deployment.autoMiner&&n.owner===owner&&n.fees===feeRecipient&&
  review.keeper===keeper&&review.owner===owner&&review.feeRecipient===feeRecipient&&review.mine===n.mine&&
  review.adapter===n.adapter&&review.autoMiner===n.autoMiner&&review.to===d.to&&review.chainId===57073&&
  review.block===n.block&&review.blockHash===n.hash&&review.observedAt===n.timestamp&&review.nonce===n.pinnedNonce&&
  review.valueWei==="0"&&review.method===d.method&&same(review.args,d.args)&&review.validUntil===d.validUntil&&
  review.roundId===String(n.roundId)&&review.epoch===String(n.epoch)&&
  request.journal?.receiptPending===false&&request.journal.nextNonce===review.nonce);
 const gas=limits[d.action];
 requireCheck(BigInt(review.gasLimit)===gas&&BigInt(review.maxFeePerGas)===caps.maxFeePerGas&&
   BigInt(review.maxPriorityFeePerGas)===caps.maxPriorityFeePerGas&&
   BigInt(review.maxExecutionFeeWei)===gas*caps.maxFeePerGas&&gas*caps.maxFeePerGas<=caps.maxExecutionFeeWei);
 const tx=Transaction.from({chainId:57073,type:2,to:d.to,data:abi.encodeFunctionData(d.method,d.args),value:0n,
   nonce:n.pinnedNonce,gasLimit:gas,maxFeePerGas:caps.maxFeePerGas,maxPriorityFeePerGas:caps.maxPriorityFeePerGas,accessList:[]});
 const {approvalDigest,...intent}=review;
 requireCheck(tx.unsignedHash===review.unsignedHash&&approvalDigest===id("InkMine/keeper-approval/v1\n"+JSON.stringify(intent)));
 return approvalDigest;
}

export async function snapshot(policy,journal,{read=rpc,now=clock}={}){
 const d=publicDeployment(policy.deployment);
 const v=await openInkReadView({read,now});
 const results=await Promise.all(v.nodes.map(async node=>{
  const [state,balance,counts]=await Promise.all([readSchedule(node,d,{includePurchases:false}),node.balance(d.keeper),node.nonces(d.keeper)]);
  requireCheck(counts.length===3&&counts.every(k=>k===toQuantity(journal.nextNonce))&&
    state.keeper===d.keeper&&state.owner===policy.owner&&state.fees===policy.feeRecipient&&!state.retired);
  return {balance,observation:{...state,pinnedNonce:journal.nextNonce,latestNonce:journal.nextNonce,pendingNonce:journal.nextNonce,receiptPending:false}};
 }));
 requireCheck(same(...results));
 await v.confirm();
 return {observations:results.map(r=>r.observation),balance:results[0].balance};
}

export async function tick({policy,directory,read=rpc,now=clock,signTransaction,submit,
 observe=snapshot,create=createInkExecution,loadProof=quicknet,purchases}){
 let request;
 const approval=review=>independentApproval(policy,request,review,now());
 const live=Boolean(signTransaction||submit);
 requireCheck(!live||typeof signTransaction==="function"&&typeof submit==="function");
 const host=create(policy,{directory,read,now,...(live?{
   approve:approval,signTransaction:(tx,r)=>{
     requireCheck(approval(r)===r.approvalDigest&&Transaction.from(tx).unsignedHash===r.unsignedHash);
     return signTransaction(tx);
   },submit:(raw,{txHash,review})=>{
     requireCheck(approval(review)===review.approvalDigest&&keccak256(raw)===txHash);
     return submit(raw,txHash);
   }
 }: {})});
 const journal=await host.reconcile();
 if(journal.receiptPending!==false)return {status:"hold",reason:journal.blockHash?"REVERT":"CHECKPOINT",txHash:journal.txHash,blockHash:journal.blockHash};
 const {observations,balance}=await observe(policy,journal,{read,now});
 const proof=await dueProof(observations,now(),loadProof);
 const d=decisionFor(observations,now(),proof);
 const [row]=observations;
 const status={block:row.block,action:d.action,paused:row.paused,round:String(row.roundId),
   purchasesWaiting:Boolean(row.upkeep[4]||row.upkeep[5]),nonce:journal.nextNonce,lowBalance:balance<3n*caps.maxExecutionFeeWei};
 if(purchases&&["deferBuys","executeBuys"].includes(d.action)&&quietWindow(row,now())){
  const response=await purchases({policy,journal,directory,read,now,signTransaction,submit});
  return {...status,...response};
 }
 if(!d.method)return {...status,status:d.action==="hold"?"hold":"idle"};
 if(now()+10>=d.validUntil||now()-row.timestamp>10)return {...status,status:"hold",reason:"REFRESH"};
 if(balance<=limits[d.action]*caps.maxFeePerGas)return {...status,status:"hold",reason:"GAS"};
 request={observations,journal,gasLimit:limits[d.action],maxFeePerGas:caps.maxFeePerGas,
  maxPriorityFeePerGas:caps.maxPriorityFeePerGas,validUntil:d.validUntil,...(d.action.startsWith("resolve")?{proof}:{})};
 const result=await host.execute(request);
 return {...status,status:result.status,reason:result.reason,txHash:result.txHash};
}
