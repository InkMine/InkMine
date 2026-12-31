import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync,readFileSync} from "node:fs";
import {AbiCoder,Interface,ZeroAddress,keccak256,toQuantity,parseEther} from "ethers";
import {collectInkUpkeep} from "../scripts/ink-upkeep.mjs";
import {checkOpening} from "../scripts/check-opening.mjs";
import {beaconTime} from "../frontend/quicknet.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const address=n=>"0x"+String(n).repeat(40);
const manifest={chainId:57073,mine:address(1),adapter:address(2),gem:address(3),vault:address(4),
  keeper:address(5),autoMiner:address(6),hashes:Object.fromEntries(["mine","adapter","vault","gem","autoMiner"]
    .map(k=>[k,keccak256("0x6012")]))};
const journal={chainId:57073,keeper:manifest.keeper,nextNonce:7,receiptPending:false};
const round=40000000n, at=beaconTime(round);
const head={number:"0x1234",hash:"0x"+"ab".repeat(32),timestamp:toQuantity(at)};

// Use the compiled ABI when available. A clean JS-only checkout still exercises all selectors.
const getters=(type,names)=>names.split(" ").map(name=>name+"() view returns("+type+")");
function abi(name,functions) {
  const path=new URL("../out/"+name+".sol/"+name+".json",import.meta.url);
  return new Interface(existsSync(path)?JSON.parse(readFileSync(path)).abi:functions.map(f=>"function "+f));
}
const interfaces=new Map([
  [manifest.mine,abi("InkMainnetMine",[
    ...getters("address","gameToken swapAdapter prizeVault keeper usdc hkt quotron autoMiner owner protocolFeeRecipient"),
    ...getters("uint256","pendingHktUsdc pendingMotherlodeHktUsdc pendingQuotronUsdc pendingBuybackUsdc roundBlocks revealTimeout roundId endBlock jackpotFillEpoch drawClosesAt rewardPool gemReleased"),
    ...getters("bool","paused retired roundOpen jackpotDrawOpen settling refunding hktAllocationPending"),
    "currentWindow() view returns(uint256,uint256,uint256)","roundBeacon(uint256) view returns(uint64)",
    "drawBeacon(uint256) view returns(uint64)","upkeep() view returns(uint256,uint64,uint64,bool,bool,bool)",
    "minOutputPerUsdc(address) view returns(uint256)","quoteValidUntil(address) view returns(uint256)"
  ])],
  [manifest.autoMiner,abi("AutoMiner",[...getters("address","mine usdc"),"due() view returns(uint256,uint256)"])],
  [manifest.adapter,abi("InkV4Adapter",getters("address","mine gem quote"))],
  [manifest.vault,abi("PrizeVault",getters("address","mine quotron"))],
  [manifest.gem,new Interface(["function decimals() view returns(uint8)","function creator() view returns(address)","function balanceOf(address) view returns(uint256)"])],
  [net.openFactory,new Interface(["function poolKeyOfMarket(uint256,uint256) view returns((address,address,uint24,int24,address))"])],
  ["0x8928074CA1b241D8Ec02815881c1Af11E8bC5219",new Interface(["function poolManager() returns(address)",
    "function quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) returns(uint256,uint256)"])]
]);

function fixture({override={},secondary={},reorg=false,nonces=[7,7,7],nonceChange=false}={}) {
  const log=[];
  const read=async(url,calls)=>calls.map(([method,p,tag])=>{
    const other=url===net.rpcUrlSecondary;
    log.push({url,method,p,tag});
    if (method==="eth_chainId") return toQuantity(57073);
    if (method==="eth_getBlockByNumber") {
      if (other && p==="latest") return {...head,number:"0x1235"};
      if (p!=="latest" && Number(p)<Number(head.number)) return {
        number:p,timestamp:toQuantity(at-Number(head.number)+Number(p)),hash:"0x"+"bc".repeat(32)};
      if (reorg && other && log.some(c=>c.method==="eth_getTransactionCount")) return {...head,hash:"0x"+"cd".repeat(32)};
      return head;
    }
    if (method==="eth_getTransactionCount") {
      assert.equal(p,manifest.keeper);
      if (nonceChange && log.some(c=>c.name==="quoteExactInputSingle")) return "0x8";
      return toQuantity(nonces[[head.number,"latest","pending"].indexOf(tag)]);
    }
    if (method==="eth_getLogs") return [];
    if (method==="eth_call" && tag!==head.number) {
      assert.equal(p.to,manifest.mine);
      const iface=interfaces.get(p.to);
      assert.equal(iface.parseTransaction({data:p.data}).name,"pendingBuybackUsdc");
      return iface.encodeFunctionResult("pendingBuybackUsdc",[100n]);
    }
    assert.equal(tag,head.number);
    if (method==="eth_getCode") return "0x6012";
    assert.equal(method,"eth_call");
    const iface=interfaces.get(p.to);
    const {name,args,fragment}=iface.parseTransaction({data:p.data});
    log.at(-1).name=name;
    if(name==="quoteExactInputSingle") log.at(-1).input=args[0];
    const values={gameToken:manifest.gem,swapAdapter:manifest.adapter,prizeVault:manifest.vault,
      keeper:manifest.keeper,usdc:net.usdc,hkt:net.hkt,quotron:net.quotron,mine:manifest.mine,autoMiner:manifest.autoMiner,
      gem:manifest.gem,quote:net.hkt,decimals:18n,minOutputPerUsdc:0n,quoteValidUntil:0n,
      pendingHktUsdc:0n,pendingMotherlodeHktUsdc:0n,pendingQuotronUsdc:0n,pendingBuybackUsdc:0n,
      upkeep:[BigInt(at),0n,0n,false,false,false],roundBeacon:round,drawBeacon:round,owner:address(7),
      protocolFeeRecipient:address(8),roundBlocks:60n,revealTimeout:256n,paused:false,retired:false,
      roundOpen:false,jackpotDrawOpen:false,settling:false,refunding:false,hktAllocationPending:false,
      currentWindow:[51n,BigInt(at+30),1n],roundId:51n,endBlock:4700n,jackpotFillEpoch:2n,
      drawClosesAt:BigInt(at-8),due:[0n,0n],poolManager:"0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
      gemReleased:0n,rewardPool:parseEther("90000"),balanceOf:parseEther("90000"),creator:address(8),
      quoteExactInputSingle:[1000000n,123n],...override,...(other?secondary:{})};
    if (name==="roundBeacon") assert.equal(args[0],values.roundId);
    if (name==="drawBeacon") assert.equal(args[0],values.jackpotFillEpoch);
    const value=values[name];
    return iface.encodeFunctionResult(fragment,Array.isArray(value)?value:[value]);
  });
  return {log,read,run:opts=>collectInkUpkeep({deployment:manifest,journal,read,now:()=>at,...opts})};
}

const buys={upkeep:[BigInt(at),0n,0n,false,true,false],pendingHktUsdc:1000000n};
const references={miner:{chainId:57073,token:net.hkt,input:1000000n,out:1000000n,
  observedAt:at,validUntil:at+30,authenticated:true,independent:true}};
const active={roundOpen:true,currentWindow:[51n,BigInt(at-8),1n],upkeep:[BigInt(at),round,0n,false,false,false]};

test("independent pinned reads from both endpoints feed the bounded AutoMiner queue",async()=>{
  const f=fixture({override:{due:[51n,BigInt(at+30)]}});
  const {observations:[a,b],decision}=await f.run();
  assert.equal(decision.action,"autoRun");
  assert.equal(decision.executable,false);
  assert.notEqual(a,b);
  assert.deepEqual(a,b);
  assert.equal(a.block,Number(head.number));
  for (const url of [net.rpcUrl,net.rpcUrlSecondary]) {
    const reads=f.log.filter(entry=>entry.url===url);
    assert.deepEqual(reads.filter(e=>e.method==="eth_getTransactionCount").map(e=>e.tag),[head.number,"latest","pending"]);
    for (const key of ["upkeep","due","paused","revealTimeout","pendingBuybackUsdc","pendingQuotronUsdc"])
      assert.ok(reads.some(e=>e.name===key && e.tag===head.number));
  }
});

test("missing, uncertain or mismatched receipt journal and nonce gaps stop scheduling",async()=>{
  for (const j of [undefined,{...journal,receiptPending:true},{...journal,keeper:address(9)},{...journal,nextNonce:8}]) {
    const f=fixture({override:buys});
    assert.equal((await f.run({journal:j})).decision.action,"hold");
    assert.ok(!f.log.some(e=>e.name==="quoteExactInputSingle"));
  }
  for (const nonces of [[7,8,8],[7,7,8],[7,7,6]]) assert.equal((await fixture({nonces}).run()).decision.action,"hold");
});

test("maintenance permits processing and proof-dependent queues without market dependencies",async()=>{
  for (const processing of ["settling","refunding"]) {
    const f=fixture({override:{...active,...buys,paused:true,[processing]:true,upkeep:[BigInt(at),round,0n,true,true,false]}});
    assert.equal((await f.run()).decision.action,"processSettlement");
    assert.ok(!f.log.some(e=>e.name==="quoteExactInputSingle"));
  }
  const f=fixture({override:{...active,paused:true}});
  assert.equal((await f.run()).decision.action,"awaitProof");
  assert.equal((await f.run({proofReady:[Number(round)]})).decision.action,"resolve");
  const draw=fixture({override:{jackpotDrawOpen:true,upkeep:[BigInt(at),0n,round, false,false,false]}});
  assert.equal((await draw.run({proofReady:[Number(round)]})).decision.action,"resolveJackpot");
});

test("only the observed budget uses both quote readers at the same block and rechecks nonce",async()=>{
  const f=fixture({override:buys});
  const r=await f.run({references});
  assert.equal(r.decision.action,"reviewBounds");
  assert.equal(r.snapshot.mode,"observed");
  assert.equal(r.snapshot.hash,head.hash);
  assert.deepEqual(r.snapshot.legs.miner,{input:1000000n,out:1000000n});
  assert.equal(f.log.filter(e=>e.name==="quoteExactInputSingle").length,2);
  assert.equal((await fixture({override:buys}).run()).decision.action,"deferBuys");
  await assert.rejects(fixture({override:buys,nonceChange:true}).run({references}),/nonce or receipt/);
});

test("aged small budgets use historical observations without bypassing missing GEM market protection",async()=>{
  const f=fixture({override:{...buys,pendingHktUsdc:0n,pendingBuybackUsdc:123n}});
  const r=await f.run();
  assert.equal(r.decision.action,"deferBuys");
  assert.equal(r.decision.review.schedule.GEM.reason,"time");
  assert.equal(r.decision.review.decisions.GEM.status,"defer");
  assert.ok(r.purchaseWindow.evidence.GEM.continuous);
  for (const url of [net.rpcUrl,net.rpcUrlSecondary]) assert.ok(f.log.some(e=>e.url===url && e.method==="eth_getLogs"));
  const missing=await f.run({purchaseWindow:null});
  assert.equal(missing.decision.review.schedule.GEM.reason,"history unavailable");
});

test("fail closed on stale state, conflicting RPCs, bad binding, active flags or wrong manifest",async()=>{
  await assert.rejects(fixture({secondary:{paused:true}}).run(),/disagreement/);
  await assert.rejects(fixture({reorg:true}).run(),/block changed/);
  await assert.rejects(fixture().run({now:()=>at+21}),/Stale/);
  for (const override of [{mine:ZeroAddress},{autoMiner:address(8)},{pendingQuotronUsdc:1n},
    {paused:true,due:[51n,BigInt(at+30)]},{...active,roundBeacon:round+1n},{...active,roundId:40n},
    {revealTimeout:1n},{owner:manifest.keeper}]) await assert.rejects(fixture({override}).run());
  for (const patch of [{chainId:763373},{hashes:{...manifest.hashes,autoMiner:head.hash}},{receiptPending:false}])
    await assert.rejects(fixture().run({deployment:{...manifest,...patch}}));
});

test("pre-opening checks use the funded paused mine and quote the GEM sell direction",async()=>{
  const key=[manifest.gem,net.hkt,8388608,60,net.openHook];
  const poolId=keccak256(AbiCoder.defaultAbiCoder().encode(["address","address","uint24","int24","address"],key));
  const deployment={...manifest,market:{poolId,launchId:"7"}};
  const run=async(change={},secondary={})=>{
    const f=fixture({override:{poolKeyOfMarket:[key],paused:true,roundId:0n,...change},secondary});
    const report=await checkOpening({deployment,read:f.read,owner:address(7),dev:address(8),now:()=>at});
    return {report,orders:f.log.filter(x=>x.name==="quoteExactInputSingle")};
  };
  const {report,orders}=await run();
  assert.equal(report.status,"BLOCKED");
  assert.equal(report.executable,false);
  assert.deepEqual(report.unavailable,[]);
  assert.equal(orders.length,6);
  assert.ok(orders.every(x=>x.input[1]===true));
  assert.deepEqual(orders.filter(x=>x.url===net.rpcUrl).map(x=>x.input[2]),["0.9","4.5","9"].map(parseEther));
  for(const change of [{creator:address(9)},{rewardPool:parseEther("89999")},{balanceOf:0n},{gemReleased:1n},{roundId:2n},{paused:false}]){
    await assert.rejects(run(change));
  }
  assert.equal((await run({},{quoteExactInputSingle:[800000n,123n]})).report.unavailable.length,3);
});
