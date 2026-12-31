// Read-only assessment. No transaction signer, broadcast or arbitrary calldata input.
import {readFileSync} from "node:fs";
import {Interface,Transaction,ZeroAddress,getAddress,id,keccak256,toQuantity} from "ethers";
import {inspectDraft,readWithRetry,rpc} from "./check-ink.mjs";
import {reconcileKeeperJournal} from "./keeper-journal.mjs";
import {collectInkUpkeep,publicDeployment} from "./ink-upkeep.mjs";
import {createInkReferenceClient} from "./ink-reference.mjs";
import {purchaseSchedule} from "./purchase-window.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const draft=JSON.parse(readFileSync(new URL("../config/gem-draft.json",import.meta.url)));
const abi=new Interface(["function setSwapBounds(address,uint256,uint256)","function executeBuys()",
  "function paused() view returns(bool)","function purchasesPaused() view returns(bool)"]);
const ensure=(ok,reason)=>{if (!ok) throw Error(reason);};
const exact=(v,keys)=>v && Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
const uint=(n,bits=256)=>typeof n==="bigint" && n>=0n && n<(1n<<BigInt(bits));
const decimal=(_,v)=>typeof v==="bigint"?String(v):v;
const fingerprint=value=>id(JSON.stringify(value,decimal));
const time=()=>Math.floor(Date.now()/1000);

function policyFor(config) {
  const p=structuredClone(config);
  ensure(exact(p,["deployment","owner","feeRecipient","referencePolicy","maxGasLimit","maxFeePerGas",
    "maxPriorityFeePerGas","maxExecutionFeeWei","maxBatchUsdc"]),"Expected pinned purchase policy");
  const d=publicDeployment(p.deployment);
  ensure(d.market && Object.values(d.hashes).every(h=>BigInt(h)!==0n),"Expected verified market and code");
  p.owner=getAddress(p.owner);
  p.feeRecipient=getAddress(p.feeRecipient);
  inspectDraft({...draft,owner:p.owner,feeRecipient:p.feeRecipient,keeper:d.keeper});
  ensure(new Set([p.owner,p.feeRecipient,d.keeper,d.mine,d.vault,d.adapter,d.autoMiner,d.gem,
    net.usdc,net.hkt,net.quotron,ZeroAddress]).size===12,"Overlapping roles");
  ensure(uint(p.maxGasLimit,64) && p.maxGasLimit>=21000n && uint(p.maxFeePerGas) && p.maxFeePerGas>0n &&
    uint(p.maxPriorityFeePerGas) && p.maxPriorityFeePerGas<=p.maxFeePerGas &&
    uint(p.maxExecutionFeeWei) && p.maxExecutionFeeWei>0n && uint(p.maxBatchUsdc,127) && p.maxBatchUsdc>0n,
    "Invalid purchase caps");
  return {...p,d};
}

function validateRequest(p,r,at) {
  ensure(exact(r,["gasLimit","maxFeePerGas","maxPriorityFeePerGas","validUntil"]),"Only fee limits and expiry accepted");
  ensure(uint(r.gasLimit,64) && r.gasLimit>=21000n && r.gasLimit<=p.maxGasLimit &&
    uint(r.maxFeePerGas) && r.maxFeePerGas>0n && r.maxFeePerGas<=p.maxFeePerGas &&
    uint(r.maxPriorityFeePerGas) && r.maxPriorityFeePerGas<=p.maxPriorityFeePerGas &&
    r.maxPriorityFeePerGas<=r.maxFeePerGas && r.gasLimit*r.maxFeePerGas<=p.maxExecutionFeeWei,
    "Execution fee outside policy");
  ensure(Number.isSafeInteger(at) && Number.isSafeInteger(r.validUntil) && r.validUntil>at+5 &&
    r.validUntil<=at+30,"Review expired or outside approval window");
}

function derive(p,r,sample,refs,at,anchor) {
  const {d}=p;
  const {observations:[n],decision,snapshot,alerts}=sample;
  ensure(n.paused===false && n.purchasesPaused===false && n.retired===false && !n.upkeep[3],
    "Mine, purchase or settlement hold");
  ensure(n.owner===p.owner && n.fees===p.feeRecipient && n.keeper===d.keeper && n.mine===d.mine &&
    n.pinnedNonce===n.latestNonce && n.latestNonce===n.pendingNonce && n.receiptPending===false,
    "Wrong deployment, role or nonce");
  ensure(n.timestamp<=at && at-n.timestamp<=20 && r.validUntil<=n.timestamp+30 &&
    n.block>=anchor.block && n.timestamp>=anchor.timestamp,"Stale observation");
  ensure(sample.balanceWei>=r.gasLimit*r.maxFeePerGas,"Insufficient execution gas balance");
  ensure(sample.purchaseChecked && snapshot?.mode==="observed" && !alerts.length &&
    ["reviewBounds","executeBuys"].includes(decision.action) && !decision.waiting?.length &&
    decision.review && !decision.review.unreviewedLive.length,"Purchase lacks a verified review");
  const schedule=purchaseSchedule(n);
  const priced={};
  let spend=0n;
  for (const [symbol,names] of Object.entries({HKT:["miner","motherlode"],QUOTRON:["prize"],GEM:["buyback"]})) {
    const funded=names.filter(name=>n.amounts[name]>0n);
    if (!funded.length || (symbol!=="HKT" && !schedule[symbol].eligible)) continue;
    const quote=decision.review.decisions[symbol];
    const live=n.live[symbol];
    ensure(quote.status==="review" && quote.validUntil>=r.validUntil && quote.token===n.tokens[symbol],
      "Missing or short-lived price protection");
    if (decision.action==="executeBuys") ensure(live.rate===quote.minimumPerUsdc &&
      live.until>=BigInt(r.validUntil) && live.until<=BigInt(quote.validUntil),"Invalid live floor");
    for (const name of funded) {
      const ref=refs?.[name],local=snapshot.legs[name];
      ensure(ref?.authenticated && ref.independent && ref.validUntil>=r.validUntil &&
        ref.input===n.amounts[name] && ref.token===quote.token && local.input===ref.input &&
        local.out>=quote.minimumReceipts[name] && quote.minimumReceipts[name]>0n,"Unverified order");
      priced[name]={token:ref.token,local,referenceOut:ref.out,minimumOut:quote.minimumReceipts[name]};
      spend+=local.input;
    }
  }
  ensure(spend>0n && spend<=p.maxBatchUsdc,"No eligible spend or batch cap exceeded");
  const method=decision.action==="reviewBounds"?"setSwapBounds":"executeBuys";
  const args=[];
  if (method==="setSwapBounds") {
    const symbol=decision.symbols[0];
    const q=decision.review.decisions[symbol];
    ensure(q?.status==="review" && (symbol==="HKT" || schedule[symbol]?.eligible),"Not an eligible bound");
    args.push(q.token,String(q.minimumPerUsdc),String(r.validUntil));
  }
  const data=abi.encodeFunctionData(method,args);
  const tx={type:2,chainId:57073,to:d.mine,nonce:n.pinnedNonce,value:0n,data,gasLimit:r.gasLimit,
    maxFeePerGas:r.maxFeePerGas,maxPriorityFeePerGas:r.maxPriorityFeePerGas,accessList:[]};
  const intent={domain:"InkMine/purchase-review/v1",policyHash:fingerprint(p),anchor,
    chainId:57073,keeper:d.keeper,to:d.mine,owner:p.owner,feeRecipient:p.feeRecipient,
    opening:n.opening,nonce:n.pinnedNonce,method,args,gasLimit:r.gasLimit,maxFeePerGas:r.maxFeePerGas,
    maxPriorityFeePerGas:r.maxPriorityFeePerGas,maxExecutionFeeWei:r.gasLimit*r.maxFeePerGas,
    valueWei:"0",validUntil:r.validUntil,source:p.referencePolicy.sourceId,eligibleUsdcRaw:spend,
    priced,budgets:n.amounts,purchaseStatus:n.purchaseStatus,allocating:n.allocating,
    bounds:n.live,calldataHash:keccak256(data),unsignedHash:Transaction.from(tx).unsignedHash};
  return {tx,intent,digest:fingerprint(intent)};
}

async function simulateOnBoth(read,n,tx,anchor) {
  const tag=toQuantity(n.block);
  const header=["eth_getBlockByNumber",tag,false];
  const call={from:n.keeper,to:tx.to,data:tx.data,value:"0x0",gas:toQuantity(tx.gasLimit),
    maxFeePerGas:toQuantity(tx.maxFeePerGas),maxPriorityFeePerGas:toQuantity(tx.maxPriorityFeePerGas)};
  const endpoints=[net.rpcUrl,net.rpcUrlSecondary];
  ensure(new Set(endpoints.map(url=>new URL(url).hostname)).size===2,"Expected separate RPC hosts");
  await Promise.all(endpoints.map(async url=>{
    const query=calls=>readWithRetry(read,url,calls);
    const [chain,b,prior,...flags]=await query([["eth_chainId"],header,
      ["eth_getBlockByNumber",toQuantity(anchor.block),false],
      ...["paused","purchasesPaused"].map(name=>["eth_call",{to:tx.to,data:abi.encodeFunctionData(name)},tag])]);
    const matches=(block,expected)=>block?.hash===expected.hash && Number(block.number)===expected.block &&
      Number(block.timestamp)===expected.timestamp;
    ensure(BigInt(chain)===57073n && matches(b,n) && matches(prior,anchor) && flags.length===2 &&
      flags.every(v=>v===abi.encodeFunctionResult("paused",[false])),"Simulation chain, pause or block changed");
    const [result]=await query([["eth_call",call,tag]]);
    ensure(result==="0x","Purchase simulation failed");
    const [again,...nonces]=await query([header,...[tag,"latest","pending"].map(t=>["eth_getTransactionCount",n.keeper,t])]);
    ensure(matches(again,n) && nonces.length===3 && nonces.every(k=>k===toQuantity(tx.nonce)),
      "Simulation block or nonce changed");
  }));
}

// Scoped to one trusted local operator. Rechecks consume the single pending digest,
// including on error. The same economics must survive a fresh signed price request.
export function createInkPurchaseReview(config,{directory,now=time,read=rpc,fetchImpl=globalThis.fetch}={}) {
  ensure(typeof directory==="string" && directory.length>0,"Expected reviewed local journal");
  const p=policyFor(config);
  const client=createInkReferenceClient(p.referencePolicy,{fetchImpl,now});
  let pending,busy=false;
  async function run(request,previous) {
    validateRequest(p,request,now());
    const reconcile=()=>reconcileKeeperJournal({directory,keeper:p.d.keeper,read,now});
    const journal=await reconcile();
    ensure(journal.receiptPending===false,"Unreconciled keeper journal");
    let refs;
    const sample=await collectInkUpkeep({deployment:p.deployment,journal,read,now,
      getReferences:async context=>(refs=await client(context))});
    const n=sample.observations[0];
    const anchor=previous?.anchor??{block:n.block,hash:n.hash,timestamp:n.timestamp};
    const {tx,intent,digest}=derive(p,request,sample,refs,now(),anchor);
    if (previous) ensure(previous.digest===digest,"Prices, limits, budget or transaction changed");
    await simulateOnBoth(read,n,tx,anchor);
    const final=await reconcile();
    ensure(final.receiptPending===false && final.nextNonce===tx.nonce,"Keeper journal changed");
    validateRequest(p,request,now());
    ensure(now()-n.timestamp<=20 && now()-anchor.timestamp<=20,"Stale simulation");
    if (!previous) pending={request,digest,anchor};
    return JSON.parse(JSON.stringify({...intent,approvalDigest:digest,simulationBlock:n.block,simulationHash:n.hash,
      readOnly:true,executable:false,rechecked:Boolean(previous),fillsVerified:false},decimal));
  }
  return Object.freeze({
    async simulate(input) {
      ensure(!busy,"Review in progress");
      busy=true;
      pending=undefined;
      try {return await run(structuredClone(input));} finally {busy=false;}
    },
    async recheck(digest) {
      ensure(!busy,"Review in progress");
      const previous=pending;
      pending=undefined;
      ensure(previous && previous.digest===digest,"No matching purchase review");
      busy=true;
      try {return await run(previous.request,previous);} finally {busy=false;}
    }
  });
}
