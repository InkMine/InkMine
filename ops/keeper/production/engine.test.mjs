// Entirely synthetic public RPC. No account credentials or transactions are created.
import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {initializeKeeperJournal} from "../../../scripts/keeper-journal.mjs";
import {AbiCoder,ZeroAddress,id,keccak256,toQuantity} from "ethers";
import {beaconTime} from "../../../frontend/quicknet.mjs";
import {createInkSigner} from "../../../scripts/ink-signer.mjs";
import {createReadTransport} from "./transport.mjs";
import {poolPrices} from "./pool-prices.mjs";
import {createPurchaseRunner,quietWindow,selectPurchase} from "./purchases.mjs";
import {baselineFor,decisionFor,independentApproval,policyFor,snapshot,tick} from "./engine.mjs";

const keeper="0xD7F59904C285779A272C10d4557ED3ed74F8599b";
const gem="0x950001ef0f9CaCD550BE41016f6cD65b26b7C8C8";
const hkt="0xcf010BA185Fd6ee6027b141e2C32614D673f8258";
const addr=n=>"0x"+String(n).repeat(40);
const code="0x6000";
const block=40000000;
const beacon=34000000n;
const signature="0x"+"11".repeat(48);
const hashes=Object.fromEntries(["mine","vault","adapter","gem","autoMiner"].map(k=>[k,keccak256(code)]));
const manifest={chainId:57073,mine:addr(1),adapter:addr(2),vault:addr(3),autoMiner:addr(4),gem,keeper,hashes,
 market:{launchId:"8",poolId:"0xd083fabc5374a84d4cbb7f9711c160e4e7f3a6d7e6416111944ef97d8d30bc10"}};
const policy=policyFor(manifest);
const journal={chainId:57073,keeper,nextNonce:7,receiptPending:false,last:null};
const coder=AbiCoder.defaultAbiCoder();

function fixture(action="paused",overrides={},{baseFee=199000000n,balance=10n**17n}={}){
 const due=beaconTime(beacon);
 const time=due+(action.startsWith("void")?257:0);
 const now=()=>time;
 const auto=action==="autoRun",processing=action==="processSettlement",buys=action==="buy";
 const round=["resolve","voidRound","processSettlement"].includes(action)?beacon:0n;
 const draw=["resolveJackpot","voidJackpotDraw"].includes(action)?beacon:0n;
 const closesAt=BigInt(due+(auto?22:-9));
 const values=new Map();
 function put(sig,types,result){
  values.set(id(sig).slice(0,10),coder.encode(types.split(","),Array.isArray(result)?result:[result]));
 }
 const numbers={rewardPool:90000n*10n**18n,pendingHktUsdc:buys?1000000n:0n,pendingMotherlodeHktUsdc:0n,
  pendingQuotronUsdc:0n,pendingBuybackUsdc:0n,revealTimeout:256n,roundBlocks:60n,roundId:9n,endBlock:BigInt(block+1),
  jackpotFillEpoch:2n,drawClosesAt:BigInt(due-9),adapterReadyAt:0n,ownerDeadline:0n,...overrides};
 for(const [k,v] of Object.entries(numbers))put(k+"()","uint256",v);
 const flags={roundOpen:!!round,jackpotDrawOpen:!!draw,paused:action==="paused",retired:false,purchasesPaused:false,
  settling:processing,refunding:false,hktAllocationPending:false};
 for(const [k,v] of Object.entries(flags))put(k+"()","bool",v);
 const addresses={owner:policy.owner,keeper,protocolFeeRecipient:policy.feeRecipient,autoMiner:manifest.autoMiner,
  gameToken:gem,gem,swapAdapter:manifest.adapter,prizeVault:manifest.vault,mine:manifest.mine,opening:addr(5),parent:manifest.mine,
  pendingOwner:ZeroAddress,proposedAdapter:ZeroAddress,hkt,quote:hkt,quotron:"0xfe858a0Dd13DB45Cc11E89902B44e139865e2012",
  usdc:"0x2D270e6886d130D724215A266106e6832161EAEd"};
 for(const [k,v] of Object.entries(addresses))put(k+"()","address",v);
 put("poolKeyOfMarket(uint256,uint256)","address,address,uint24,int24,address",
  [gem,hkt,0,60,"0x8C7bcD647CC0A0fC98bee8574D602Be5BC9b7fFf"]);
 put("upkeep()","uint256,uint64,uint64,bool,bool,bool",[BigInt(time),round,draw,processing,buys,false]);
 put("currentWindow()","uint256,uint256,uint256",[9n,closesAt,100n]);
 put("purchaseStatus()","uint256,uint256,uint256,uint256,uint256,uint256",[50000000n,30n,0n,5000000n,10n,0n]);
 put("due()","uint256,uint256",auto?[9n,closesAt]:[0n,0n]);
 put("roundBeacon(uint256)","uint64",beacon);
 put("drawBeacon(uint256)","uint64",beacon);
 put("minOutputPerUsdc(address)","uint256",overrides.rate??0n);
 put("quoteValidUntil(address)","uint256",overrides.until??0n);
 put("decimals()","uint8",18);
 put("poolManager()","address","0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32");
 put("quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes))","uint256,uint256",[10000n,30000n]);
 const calls=[];
 const read=async(url,all)=>all.map(([method,p])=>{
  switch(method){
   case "eth_chainId":return toQuantity(57073);
   case "eth_getBlockByNumber":{
    const height=p==="latest"?block:Number(p);
    return {baseFeePerGas:toQuantity(baseFee),number:toQuantity(height),
      hash:height===block?id("head"):id(String(height)),timestamp:toQuantity(time-block+height)};
   }
   case "eth_getTransactionCount":return "0x7";
   case "eth_getCode":return p===keeper?"0x":code;
   case "eth_getBalance":return toQuantity(balance);
   case "eth_call":{
    if(p.from){calls.push({url,...p});return "0x";}
    const key=p.data.slice(0,10);
    assert(values.has(key),"Unknown ABI selector "+key);
    return values.get(key);
   }
   default:assert.fail("Unexpected method "+method);
  }
 });
 return {read,now,calls,proof:async()=>signature};
}

test("cold start verifies matching RPCs, launch reserve, role and pool",async()=>{
 assert.equal(policy.maxGasLimit,14000000n);
 assert.equal(policy.maxFeePerGas,200000000n);
 assert.equal(policy.maxPriorityFeePerGas,1000000n);
 assert.equal(policy.maxExecutionFeeWei,2800000000000000n);
 assert.equal(policy.maxGasLimit*policy.maxFeePerGas,policy.maxExecutionFeeWei);
 const env=fixture();
 const checkpoint=await baselineFor(manifest,env);
 assert.deepEqual(checkpoint,{chainId:57073,keeper,block,hash:id("head"),nextNonce:7});
 await assert.rejects(baselineFor(manifest,fixture("paused",{rewardPool:1n})));
 await assert.rejects(baselineFor(manifest,fixture("autoRun")));
 await assert.rejects(baselineFor(manifest,{...env,proof:async()=>"0x"}));
 assert.throws(()=>policyFor({...manifest,keeper:addr(8)}));
 assert.throws(()=>policyFor({...manifest,market:{...manifest.market,launchId:"9"}}));
 assert.throws(()=>policyFor({...manifest,unrecognized:true}));
});

const gasByAction={resolve:14000000n,resolveJackpot:1800000n,processSettlement:14000000n,
 voidRound:3100000n,voidJackpotDraw:500000n,autoRun:10500000n};
for(const [action,gas] of Object.entries(gasByAction)){
 test(action+" is bound to both public simulations and the exact independent approval",async()=>{
  const env=fixture(action);
  let review;
  const create=()=>({reconcile:async()=>journal,execute:async data=>{
   const signer=createInkSigner(policy,env);
   review=await signer.simulate(data);
   assert.equal(independentApproval(policy,data,review,env.now()),review.approvalDigest);
   assert.throws(()=>independentApproval(policy,data,{...review,to:manifest.adapter},env.now()));
   assert.throws(()=>independentApproval(policy,data,{...review,gasLimit:"21000"},env.now()));
   assert.throws(()=>independentApproval(policy,data,{...review,valueWei:"1"},env.now()));
   assert.throws(()=>independentApproval(policy,data,review,env.now()+21));
   return {status:"simulated"};
  }});
  const result=await tick({...env,create,policy,loadProof:env.proof});
  assert.equal(result.status,"simulated");
  assert.equal(review.action,action);
  assert.equal(review.gasLimit,String(gas));
  assert.equal(review.maxFeePerGas,"200000000");
  assert.equal(review.maxPriorityFeePerGas,"1000000");
  assert.equal(review.maxExecutionFeeWei,String(gas*200000000n));
  assert(BigInt(review.maxExecutionFeeWei)<=policy.maxExecutionFeeWei);
  assert.equal(env.calls.length,2);
  assert.notEqual(env.calls[0].url,env.calls[1].url);
  assert.equal(env.calls[0].data,env.calls[1].data);
  assert.equal(env.calls[0].to,action==="autoRun"?manifest.autoMiner:manifest.mine);
  if(action==="autoRun")assert.deepEqual(review.args,["9","3"]);
 });
}

test("each maintenance path rejects a base fee one wei above 0.199 gwei without signing",async t=>{
 const root=mkdtempSync(join(tmpdir(),"ink-maintenance-fees-"));
 t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}));
 for(const action of Object.keys(gasByAction)){
  const env=fixture(action,{},{baseFee:199000001n});
  const directory=join(root,action);
  await initializeKeeperJournal({directory,keeper,read:env.read,now:env.now,
    baseline:{chainId:57073,keeper,nextNonce:7,reviewed:true,block,hash:id("head")}});
  const file=join(directory,"keeper-state.json");
  const before=readFileSync(file,"utf8");
  let invoked=0;
  const result=await tick({...env,directory,policy,loadProof:env.proof,
    signTransaction:()=>{invoked++;},submit:()=>{invoked++;}});
  assert.equal(result.action,action);
  assert.equal(result.reason,"FEE_CAP");
  assert.equal(invoked+env.calls.length,0);
  assert.equal(readFileSync(file,"utf8"),before);
 }
});

test("the balance warning starts below 0.0084 ETH while settlement uses its own fee ceiling",async()=>{
 const create=()=>({reconcile:async()=>journal,execute:async()=>({status:"simulated"})});
 const check=balance=>tick({...fixture("processSettlement",{},{balance}),policy,create});
 assert.equal((await check(8400000000000000n)).lowBalance,false);
 const low=await check(8399999999999999n);
 assert.equal(low.lowBalance,true);
 assert.equal(low.status,"simulated");
 assert.equal((await check(2800000000000000n)).reason,"GAS");
 assert.equal((await check(2800000000000001n)).status,"simulated");
});

test("missing proof, empty queue, low gas, nonce ambiguity and purchases never submit",async()=>{
 const create=()=>({reconcile:async()=>journal,execute:()=>assert.fail("No execution allowed")});
 const run=async(action,extra={})=>tick({...fixture(action),create,policy,loadProof:async()=>{throw Error();},...extra});
 assert.equal((await run("resolve")).action,"awaitProof");
 assert.equal((await run("paused")).status,"idle");
 const waiting=await run("buy");
 assert.equal(waiting.action,"deferBuys");
 assert.equal(waiting.purchasesWaiting,true);
 assert.equal((await run("autoRun",{create:()=>({reconcile:async()=>({receiptPending:true})})})).reason,"CHECKPOINT");
 assert.equal((await run("autoRun",{observe:async(...args)=>({...await snapshot(...args),balance:0n})})).reason,"GAS");
 const env=fixture("resolve");
 const {observations}=await snapshot(policy,journal,env);
 observations[1].hash=id("other");
 assert.equal(decisionFor(observations,env.now(),{beacon:Number(beacon),signature}).action,"hold");
});

const directPrice=n=>({minimumPerUsdc:9900n,maximumPerUsdc:10000n,validUntil:n+120});
const directQuote=async({now})=>({HKT:directPrice(now)});
test("purchase fee holds precede nonce reservation and immediately retry once both nodes allow the full tip",async t=>{
 for(const method of ["setSwapBounds","executeBuys"]){
  const env=fixture("buy",method==="executeBuys"?{rate:9950n,until:BigInt(beaconTime(beacon)+60)}:{});
  const root=mkdtempSync(join(tmpdir(),"ink-purchase-fees-"));
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}));
  const directory=join(root,"journal");
  await initializeKeeperJournal({directory,keeper,read:env.read,now:env.now,
    baseline:{chainId:57073,keeper,nextNonce:7,reviewed:true,block,hash:id("head")}});
  const file=join(directory,"keeper-state.json");
  const before=readFileSync(file,"utf8");
  let signed=0,posted=0;
  const purchases=createPurchaseRunner({quote:directQuote});
  for(const [tag,start] of [[toQuantity(block),0],["latest",0],["latest",4]]){
   env.calls.length=0;
   const read=async(url,calls)=>{
    const rows=await env.read(url,calls);
    calls.forEach(([name,p],i)=>{
     if(name==="eth_getBlockByNumber"&&url.includes("publicnode")&&p===tag&&env.calls.length>=start)
      rows[i].baseFeePerGas=toQuantity(199000001n);
    });
    return rows;
   };
   const report=await purchases({policy,journal,directory,read,now:env.now,
    signTransaction:()=>{signed++;},submit:()=>{posted++;}});
   assert.equal(report.reason,"FEE_CAP");
   assert.equal(env.calls.length,start);
   assert.equal(signed+posted,0);
   assert.equal(readFileSync(file,"utf8"),before);
  }
  const retry=await purchases({...env,policy,journal});
  assert.equal(retry.status,"simulated");
  assert.equal(retry.action,method);
 }
});

test("direct bounds and combined buys require fresh simulations and never take precedence over settlements",async()=>{
 for(const method of ["setSwapBounds","executeBuys"]){
  const env=fixture("buy",method==="executeBuys"?{rate:9950n,until:BigInt(beaconTime(beacon)+60)}:{});
  const create=()=>({reconcile:async()=>journal,execute:()=>assert.fail("No settlement scheduled")});
  const purchases=createPurchaseRunner({quote:directQuote});
  const result=await tick({...env,policy,create,purchases});
  assert.equal(result.status,"simulated");
  assert.equal(result.action,method);
  assert.equal(env.calls.length,4);
  const sig=method==="setSwapBounds"?"setSwapBounds(address,uint256,uint256)":"executeBuys()";
  for(const c of env.calls){
   assert.equal(c.maxFeePerGas,toQuantity(200000000n));
   assert.equal(c.maxPriorityFeePerGas,toQuantity(1000000n));
   assert.equal(c.gas,toQuantity(method==="setSwapBounds"?180000n:12000000n));
   assert(BigInt(c.maxFeePerGas)*BigInt(c.gas)<=policy.maxExecutionFeeWei);
   assert.equal(c.data.slice(0,10),id(sig).slice(0,10));
   assert.equal(c.value,"0x0");
   assert.equal(c.to,manifest.mine);
   assert.equal(c.from,keeper);
  }
 }
 const env=fixture("processSettlement");
 const result=await tick({...env,policy,create:()=>({reconcile:async()=>journal,execute:async()=>({status:"simulated"})}),
   purchases:()=>assert.fail("Must settle first")});
 assert.equal(result.action,"processSettlement");
});

test("bound updates and buys retain two maximum settlement fees in reserve",async()=>{
 for(const [options,threshold] of [[{},5636000000000000n],
   [{rate:9950n,until:BigInt(beaconTime(beacon)+60)},8000000000000000n]]){
  const run=balance=>createPurchaseRunner({quote:directQuote})({...fixture("buy",options,{balance}),policy,journal});
  assert.equal((await run(threshold-1n)).reason,"PURCHASE_REVIEW");
  assert.equal((await run(threshold)).status,"simulated");
 }
});

test("direct trade rejects a changed approval, stale floor, out-of-range amounts and missing active quotes",async()=>{
 let count=0;
 const env=fixture("buy");
 const quote=async({now})=>({HKT:{...directPrice(now),minimumPerUsdc:9900n+BigInt(count++)}});
 const changed=await createPurchaseRunner({quote})({...env,policy,journal});
 assert.equal(changed.reason,"PURCHASE_REVIEW");
 const [n]=(await snapshot(policy,journal,env)).observations;
 const at=env.now(),p=directPrice(at);
 n.purchaseStatus=[50000000n,30n,0n,5000000n,10n,0n];
 assert.equal(selectPurchase(n,{},at),undefined);
 n.live.HKT={rate:9950n,until:BigInt(at+40)};
 assert.throws(()=>selectPurchase(n,{},at));
 n.amounts.motherlode=1500000n;
 assert.deepEqual(selectPurchase(n,{HKT:p},at).due.HKT,[1000000n,1500000n]);
 n.allocating=true;
 assert.deepEqual(selectPurchase(n,{HKT:p},at).due.HKT,[1500000n]);
 n.allocating=false;
 n.amounts.buyback=49999999n;
 n.amounts.prize=4999999n;
 assert.equal(selectPurchase(n,{HKT:p},at).spend,2500000n);
 n.purchaseStatus=[50000000n,30n,30n,5000000n,10n,10n];
 const prices={HKT:p,GEM:p,QUOTRON:p};
 assert.equal(selectPurchase(n,prices,at).args[0],n.tokens.QUOTRON);
 n.live.QUOTRON=n.live.GEM=n.live.HKT;
 assert.equal(selectPurchase(n,prices,at).method,"executeBuys");
 assert.equal(selectPurchase(n,prices,at).spend,57499998n);
 n.live.HKT={rate:10001n,until:BigInt(at+40)};
 assert.throws(()=>selectPurchase(n,prices,at),/LIVE_FLOOR_WAIT/);
 n.live.HKT.until=BigInt(at-1);
 assert.equal(selectPurchase(n,prices,at).method,"setSwapBounds");
 n.live.HKT={rate:9950n,until:BigInt(at+8)};
 assert.equal(selectPurchase(n,prices,at).method,"setSwapBounds");
 n.amounts.miner=250000000n;
 assert.equal(selectPurchase(n,prices,at).spend,306499998n);
 n.amounts.miner=1n<<127n;
 assert.throws(()=>selectPurchase(n,prices,at));
 n.amounts.miner=1n;
 assert.throws(()=>selectPurchase(n,prices,at));
 n.upkeep[1]=beacon+6n;
 assert.equal(quietWindow(n,at),false);
 n.upkeep[1]=0n;
 n.purchasesPaused=true;
 assert.equal(quietWindow(n,at),false);
});

test("direct pool prices agree on three pinned heights, large budgets warn and price movement fails closed",async()=>{
 const env=fixture("buy",{pendingHktUsdc:250000000n});
 const result=await createPurchaseRunner({quote:poolPrices})({...env,policy,journal});
 assert.equal(result.status,"simulated");
 assert.equal(result.action,"setSwapBounds");
 assert.equal(result.plannedUsdcRaw,"250000000");
 assert.equal(result.largePurchase,true);
 const initial=fixture("buy");
 const read=async(url,calls)=>{
  const response=await initial.read(url,calls);
  return calls.map(([method,p,tag],i)=>{
   if(method==="eth_call"&&p.to.toLowerCase()==="0x8928074ca1b241d8ec02815881c1af11e8bc5219"&&
     tag===toQuantity(block-60)&&p.data.length>10)return coder.encode(["uint256","uint256"],[12000n,30000n]);
   return response[i];
  });
 };
 const moved=await createPurchaseRunner({quote:poolPrices})({...initial,policy,journal,read});
 assert.equal(moved.status,"hold");
 assert.equal(moved.skipped.HKT,"POOL_MOVED");
 assert.equal(initial.calls.length,0);
});

test("production transport limits subrequests per endpoint and rejects caller-bound methods outside reads",async()=>{
 const url="https://rpc-gel.inkonchain.com";
 let time=0,tries=0;
 const schedule=[];
 const read=createReadTransport({clock:()=>time,wait:async delay=>{time+=delay;},
  read:async(_,items)=>{
   schedule.push({time,size:items.length});
   if(++tries===1)throw Error("20/second request limit reached");
   return items.map(([,tag])=>tag);
  }});
 const requests=Array.from({length:31},(_,i)=>["eth_getBlockByNumber",toQuantity(i),false]);
 assert.deepEqual(await read(url,requests),requests.map(r=>r[1]));
 assert.deepEqual(schedule.map(x=>x.size),[14,14,14,3]);
 assert(schedule.every((x,i)=>!i||x.time-schedule[i-1].time>=1120));
 await assert.rejects(read(url,[["eth_sendTransaction"]]));
 await assert.rejects(read("http://example.com",[["eth_getBalance",keeper,"latest"]]));
});

test("caller-bound simulations stay unwrapped and unrecognized multicall runtimes fail closed",async()=>{
 const url="https://ink-rpc.publicnode.com",batches=[];
 const read=createReadTransport({read:async(_,items)=>{batches.push(items);return items.map(()=>"0x");}});
 const sim=["eth_call",{to:manifest.mine,data:"0x12345678",from:keeper},"0x123"];
 assert.deepEqual(await read(url,[sim]),["0x"]);
 assert.deepEqual(batches[0],[sim]);
 const views=["0x12345678","0x12345679"].map(data=>["eth_call",{to:manifest.mine,data},"0x123"]);
 await assert.rejects(read(url,views));
 assert.equal(batches[1][0][0],"eth_getCode");
 assert.equal(batches[1][1][1].data.slice(0,10),id("aggregate3((address,bool,bytes)[])").slice(0,10));
});
