// Synthetic public state only. No credential, signing callback, transaction submission or nonce reservation.
import test from "node:test";
import assert from "node:assert/strict";
import {AbiCoder,Interface,id,getAddress,keccak256,toQuantity,toBeHex,ZeroAddress} from "ethers";
import {policyFor} from "../production/engine.mjs";
import {beaconTime} from "../../../frontend/quicknet.mjs";
import {createReloadTick} from "./scheduler.mjs";
import {eligibleWindow,page,reviewFactory} from "./queue.mjs";
import {batchTx,passedOrders} from "./candidate.mjs";

const addr=i=>getAddress(toBeHex(i,20));
const [mine,vault,adapter,autoMiner,opening,factory]=[11,12,13,14,15,16].map(addr);
const code="0x6001",factoryCode="0x6002";
const keeper="0xD7F59904C285779A272C10d4557ED3ed74F8599b";
const gem="0x950001ef0f9CaCD550BE41016f6cD65b26b7C8C8";
const hkt="0xcf010BA185Fd6ee6027b141e2C32614D673f8258";
const usdc="0x2D270e6886d130D724215A266106e6832161EAEd";
const quotron="0xfe858a0Dd13DB45Cc11E89902B44e139865e2012";
const hashes=Object.fromEntries(["mine","vault","adapter","gem","autoMiner"].map(k=>[k,keccak256(code)]));
const policy=policyFor({chainId:57073,mine,vault,adapter,autoMiner,gem,keeper,hashes,
 market:{launchId:"8",poolId:"0xd083fabc5374a84d4cbb7f9711c160e4e7f3a6d7e6416111944ef97d8d30bc10"}});
const spec={chainId:57073,mine,factory,factoryHash:keccak256(factoryCode),reviewed:true};
const coder=AbiCoder.defaultAbiCoder();
const batch=new Interface(["function runBatch(uint256,address[],uint256[]) returns(uint8)"]);
const journal={keeper,chainId:57073,nextNonce:7,receiptPending:false,last:null};
const at=beaconTime(34000000),deadline=BigInt(at+55),block=40000000;
const addrOf=i=>addr(1000+i),ownerOf=i=>addr(5000+i);

function setup(count=4){
 const a={count,stopped:new Set(),broken:new Set(),misbound:new Set(),revise:false,balance:10n**17n,
  simulation:[],mined:[],nonces:[7,7],phase:0,observeCount:0,proof:0n,mask:undefined};
 const settling=()=>a.emergeSettlement&&a.phase>0;
 const roundBeacon=()=>settling()?34000000n:a.open?34000021n:0n;
 const active=()=>a.order??Array.from({length:a.count},(_,i)=>i);
 const observations=()=>{
  const b=a.proof||roundBeacon();
  const row={chainId:57073,block,hash:id("head"),timestamp:at,mine,adapter,autoMiner,owner:policy.owner,fees:policy.feeRecipient,
   keeper,paused:Boolean(a.paused),retired:false,refunding:false,settling:!!a.processing,revealTimeout:256n,
   pinnedNonce:7,pendingNonce:7,latestNonce:7,receiptPending:false,windowId:2n,closesAt:deadline,endBlock:BigInt(block+55),
   roundId:a.open?2n:1n,epoch:1n,autoDue:a.auto?[2n,deadline]:[0n,0n],upkeep:[BigInt(at),b,0n,!!a.processing,!!a.buy,false]};
  return [row,structuredClone(row)];
 };
 const getters={opening,mine,autoMiner,gameToken:gem,gem,swapAdapter:adapter,prizeVault:vault,usdc,hkt,quotron,keeper,
  quote:hkt,owner:policy.owner,protocolFeeRecipient:policy.feeRecipient,pendingOwner:ZeroAddress,proposedAdapter:ZeroAddress};
 const values=new Map();
 const register=(sig,types,apply)=>{
  values.set(id(sig).slice(0,10),(to,data,second)=>{
   const value=apply(to,data,second);
   return coder.encode(types.split(","),Array.isArray(value)?value:[value]);
  });
 };
 const registerMany=(names,type,resolve)=>names.split(" ").forEach(k=>register(k+"()",type,to=>resolve(k,to)));
 registerMany(Object.keys(getters).join(" "),"address",(k,to)=>k==="owner"&&to!==mine?ownerOf(Number(to)-1000):getters[k]);
 registerMany("paused retired purchasesPaused refunding settling roundOpen jackpotDrawOpen hktAllocationPending","bool",
  k=>k==="roundOpen"?Boolean(roundBeacon()):k==="settling"&&!!settling());
 registerMany("roundBlocks revealTimeout adapterReadyAt ownerDeadline roundId endBlock jackpotFillEpoch drawClosesAt pendingHktUsdc pendingMotherlodeHktUsdc pendingQuotronUsdc pendingBuybackUsdc minDeployPerTile VERSION","uint256",
  k=>({roundBlocks:60n,revealTimeout:256n,roundId:roundBeacon()?2n:1n,endBlock:BigInt(block+55),jackpotFillEpoch:1n,
    minDeployPerTile:10000n,VERSION:1n,pendingHktUsdc:a.buy?1000n:0n})[k]??0n);
 register("minOutputPerUsdc(address)","uint256",()=>0n);
 register("quoteValidUntil(address)","uint256",()=>0n);
 register("decimals()","uint8",()=>18);
 register("currentWindow()","uint256,uint256,uint256",()=>[2n,settling()?BigInt(at-9):deadline,1n]);
 register("roundBeacon(uint256)","uint64",roundBeacon);
 register("upkeep()","uint256,uint64,uint64,bool,bool,bool",()=>[BigInt(at),roundBeacon(),0n,!!settling(),!!a.buy,false]);
 register("due()","uint256,uint256,uint256",to=>{
  const i=Number(to)-1000;
  if(a.broken.has(i))throw Error("One bad account");
  return a.stopped.has(i)?[0n,0n,1n]:[2n,deadline,a.revise&&a.phase?3n:2n];
 });
 register("activeCount()","uint256",()=>BigInt(active().length));
 register("activeAt(uint256)","address",(_,data)=>addrOf(active()[Number("0x"+data.slice(10))]));
 register("registered(address)","bool",()=>true);
 register("factory()","address",()=>factory);
 register("accountOf(address)","address",(_,data)=>{
  const i=Number("0x"+data.slice(10))-5000;
  return a.misbound.has(i)?ZeroAddress:addrOf(i);
 });
 register("plan()","uint8[],uint256,uint256,uint256,uint256,bool,uint256",to=>[
  a.invalid===Number(to)-1000?[1,1]:[0,24],20000n,1n,5n,6n,false,a.revise&&a.phase?3n:2n]);
 const read=async(url,calls)=>calls.map(([method,p])=>{
  const second=url.includes("ink-rpc.publicnode.com");
  switch(method){
   case "eth_chainId":return toQuantity(57073);
   case "eth_getBlockByNumber":return {number:toQuantity(block),hash:id("head"),timestamp:toQuantity(at),
    baseFeePerGas:a.fee?a.fee({second,tag:p,phase:a.phase}):toQuantity(16000000)};
   case "eth_getCode":return p===keeper?"0x":p===factory?(a.badFactory?code:factoryCode):code;
   case "eth_getBalance":return toQuantity(a.balance);
   case "eth_getTransactionCount":return toQuantity(a.nonces[Number(second)]);
   case "eth_call":{
    if(p.from){
     assert.equal(p.from,keeper);assert.equal(p.to,factory);assert.equal(p.value,"0x0");
     assert.equal(BigInt(p.maxFeePerGas),200000000n);
     assert.equal(BigInt(p.maxPriorityFeePerGas),1000000n);
     const [expected,accounts,revisions]=batch.decodeFunctionData("runBatch",p.data);
     assert.equal(expected,2n);
     assert.equal(BigInt(p.gas),400000n+3950000n*BigInt(accounts.length));
     a.simulation.push({accounts:[...accounts],revisions:[...revisions],second});
     const mask=a.phase===0&&a.mask!==undefined?a.mask:(1<<accounts.length)-1;
     if(second)a.phase++;
     return coder.encode(["uint8"],[second&&a.disagree?0:mask]);
    }
    if(p.to===autoMiner&&p.data===id("due()").slice(0,10))return coder.encode(["uint256","uint256"],a.emerge&&a.phase>0?[2n,deadline]:[0n,0n]);
    const fn=values.get(p.data.slice(0,10));
    assert(fn,"Unknown selector "+p.data.slice(0,10));
    return fn(p.to,p.data,second);
   }
   default:assert.fail("Unexpected method "+method);
  }
 });
 const options={policy,now:()=>at,read,loadProof:async()=>"0x"+"11".repeat(48),
  create:()=>({reconcile:async()=>a.hold?{receiptPending:true}:journal,execute:async request=>{
   a.mined.push(request);return {status:"simulated"};
  }}),
  observe:async()=>{
   a.observeCount++;
   if(a.emerge&&a.phase)a.auto=true;
   if(settling()){a.processing=true;a.proof=34000000n;}
   return {observations:observations(),balance:a.balance};
  }};
 return Object.assign(a,{options,observations});
}

test("factory pin and pagination are bounded and wrap",()=>{
 assert.deepEqual(reviewFactory(spec,policy),spec);
 for(const patch of [{reviewed:false},{mine:addr(20)},{factory:keeper},{factoryHash:"0x"},{extra:true}]){
  assert.throws(()=>reviewFactory({...spec,...patch},policy));
 }
 assert.deepEqual(page(0n,5),[]);
 assert.deepEqual(page(3n,2),[2,0,1]);
 assert.equal(page(30n,5).length,12);
 assert.throws(()=>page(2n**60n,0));
 const row=setup().observations()[0];
 assert(eligibleWindow(row,at));
 assert(!eligibleWindow({...row,closesAt:BigInt(at+12)},at));
 assert(!eligibleWindow({...row,upkeep:[BigInt(at),0n,34000002n,false,false,false]},at));
 assert(!eligibleWindow({...row,adapterReadyAt:10n},at));
 assert.throws(()=>passedOrders([{}],2n));
 assert.throws(()=>batchTx(policy,spec,journal,[]));
});

test("same journal nonce, three at a time, skip paused, invalid and reverting accounts",async()=>{
 const a=setup(8);
 a.broken.add(0);a.misbound.add(1);a.stopped.add(2);a.invalid=3;
 const tick=createReloadTick(spec);
 const result=await tick(a.options);
 assert.equal(result.status,"simulated");
 assert.equal(result.action,"reloadBatch");
 assert.equal(result.attempts,3);
 assert.equal(result.nonce,journal.nextNonce);
 assert.equal(result.skippedAccounts,3);
 assert.equal(a.simulation.length,4);
 assert.deepEqual(a.simulation[0].accounts,[addrOf(4),addrOf(5),addrOf(6)]);
 assert.deepEqual(a.simulation[0].revisions,[2n,2n,2n]);
 assert.deepEqual(a.simulation[2],a.simulation[0]);
 a.order=[7,1,2,3,4,5,6];
 await tick(a.options);
 assert.equal(a.simulation[4].accounts[0],addrOf(7));
});

test("partial success masks are pruned before the second simulation, zero masks never submit",async()=>{
 const a=setup(3);a.mask=5;
 const result=await createReloadTick(spec)(a.options);
 assert.equal(result.attempts,2);
 assert.equal(result.skippedAccounts,1);
 assert.deepEqual(a.simulation[2].accounts,[addrOf(0),addrOf(2)]);
 const empty=setup();empty.mask=0;
 const held=await createReloadTick(spec)(empty.options);
 assert.equal(held.status,"idle");
 assert.equal(held.skippedAccounts,3);
 assert.equal(empty.simulation.length,2);
});

test("batch envelope stays within the approved settlement budget and reserves two settlement fees",async()=>{
 const orders=Array.from({length:3},(_,i)=>({address:addrOf(i),revision:2n,id:2n,deadline}));
 const tx=batchTx(policy,spec,journal,orders);
 assert.equal(tx.gasLimit,12250000n);
 assert.equal(tx.gasLimit*tx.maxFeePerGas,2450000000000000n);
 assert.equal(policy.maxExecutionFeeWei,2800000000000000n);
 assert.equal(policy.maxGasLimit,14000000n);
 const funded=setup(),short=setup();
 funded.balance=tx.gasLimit*tx.maxFeePerGas+2n*policy.maxExecutionFeeWei;
 short.balance=funded.balance-1n;
 assert.equal((await createReloadTick(spec)(funded.options)).status,"simulated");
 assert.equal((await createReloadTick(spec)(short.options)).reloadWarning,"RELOAD_REVIEW");
 assert.equal(short.simulation.length,0);
});

test("a spike before either simulation or nonce reservation defers reload and permits a fresh retry",async()=>{
 for(const phase of [0,1,2]){
  const a=setup();
  const tick=createReloadTick(spec);
  a.fee=header=>toQuantity(header.second&&header.tag==="latest"&&header.phase===phase?199000001:199000000);
  const held=await tick(a.options);
  assert.equal(held.status,"hold");assert.equal(held.reason,"FEE_CAP");
  assert.equal(held.action,"reloadBatch");
  assert.equal(a.simulation.length,2*phase);
  a.fee=()=>toQuantity(199000000);
  assert.equal((await tick(a.options)).status,"simulated");
 }
});

test("missing or inconsistent fees fail closed without a batch or a purchase",async()=>{
 for(const value of [undefined,"0x01",toQuantity(14000001)]){
  const a=setup();
  a.buy=true;
  a.options.purchases=async()=>assert.fail("Unexpected purchase");
  a.fee=({second})=>second?value:toQuantity(14000000);
  const held=await createReloadTick(spec)(a.options);
  assert.equal(held.reason,"FEE_DATA");assert.equal(held.status,"hold");
  assert.equal(a.simulation.length,0);
 }
});

test("operator disablement during review prevents handoff after successful simulations",async()=>{
 const a=setup();
 a.options.reloadAllowed=()=>a.phase<2;
 const result=await createReloadTick(spec)(a.options);
 assert.equal(a.simulation.length,4);
 assert.equal(result.status,"idle");
 assert.equal(result.reloadWarning,"RELOAD_DISABLED");
});

test("stale revisions, RPC disagreement, wrong runtime, low balance and nonce drift block a candidate",async()=>{
 for(const patch of [{revise:true},{disagree:true},{badFactory:true},{balance:1n},{nonces:[7,8]}]){
  const a=Object.assign(setup(),patch);
  const result=await createReloadTick(spec)(a.options);
  assert.equal(result.status,"idle");
  assert.equal(result.reloadWarning,"RELOAD_REVIEW");
 }
});

test("priority work, maintenance, unresolved receipts and an absent opt-in leave the queue alone",async()=>{
 for(const [patch,action] of [[{proof:34000000n},"resolve"],[{processing:true,proof:34000000n},"processSettlement"],
   [{auto:true},"autoRun"],[{hold:true},undefined],[{paused:true},"idle"]]){
  const a=Object.assign(setup(),patch);
  const result=await createReloadTick(spec)(a.options);
  assert.equal(result.action,action);
  assert.equal(a.simulation.length,0);
 }
 const a=setup();
 assert.equal((await createReloadTick()(a.options)).status,"idle");
 assert.equal(a.simulation.length,0);
});

test("a newly due legacy plan interrupts a reload review and immediately reruns the primary tick",async()=>{
 const a=setup();a.emerge=true;
 const result=await createReloadTick(spec)(a.options);
 assert.equal(result.action,"autoRun");
 assert.equal(a.observeCount,2);
 assert.equal(a.simulation.length,2);
 assert.equal(a.mined.length,1);
});

test("bounded foreground execution and alternating purchase opportunities",async()=>{
 const a=setup();a.buy=true;
 let bought=0;
 a.options.purchases=async()=>{bought++;return {status:"simulated",action:"executeBuys"};};
 const tick=createReloadTick(spec);
 const [first,overlap]=await Promise.all([tick(a.options),tick(a.options)]);
 assert.equal(overlap.reason,"BUSY");assert.equal(first.action,"reloadBatch");
 assert.equal((await tick(a.options)).action,"executeBuys");
 assert.equal(bought,1);
 const empty=setup(0);empty.buy=true;empty.options.purchases=a.options.purchases;
 assert.equal((await createReloadTick(spec)(empty.options)).action,"executeBuys");
 assert.equal(bought,2);
});

test("a settlement that starts during the first simulation preempts the unsent batch",async()=>{
 const a=setup();a.emergeSettlement=true;
 const result=await createReloadTick(spec)(a.options);
 assert.equal(result.action,"processSettlement");
 assert.equal(a.observeCount,2);
 assert.equal(a.simulation.length,2);
 assert.equal(a.mined.length,1);
 assert.equal(a.mined[0].journal,journal);
});

test("only due miners are batched when the current round already has entries",async()=>{
 const a=setup(2);a.open=true;
 // The account's due() includes both credited USDC and any settled refund.
 a.stopped.add(0);
 const tick=createReloadTick(spec);
 assert.equal((await tick(a.options)).attempts,1);
 assert.deepEqual(a.simulation[0].accounts,[addrOf(1)]);
 a.stopped.add(1);a.stopped.delete(0);
 assert.equal((await tick(a.options)).attempts,1);
 assert.deepEqual(a.simulation[4].accounts,[addrOf(0)]);
});

test("a reload fee hold never delays pending settlement work on the next tick",async()=>{
 const a=setup();
 a.fee=()=>toQuantity(210000000);
 const tick=createReloadTick(spec);
 assert.equal((await tick(a.options)).reason,"FEE_CAP");
 a.processing=true;a.proof=34000000n;
 assert.equal((await tick(a.options)).action,"processSettlement");
 assert.equal(a.simulation.length,0);
 assert.equal(a.mined.length,1);
});
