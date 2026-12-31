import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {AbiCoder,Interface,ZeroAddress,keccak256,toQuantity} from "ethers";
import {checkUniswap} from "../scripts/check-uniswap.mjs";
import {HKT_POOL,STATE_VIEW} from "../frontend/ledger.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const at=1_810_000_000;
const head={number:"0x8100",hash:"0x"+"ab".repeat(32),timestamp:toQuantity(at)};
const addr=n=>"0x"+String(n).repeat(40);
const gemKey=[addr(3),net.hkt,0,60,net.openHook];
const poolId=keccak256(AbiCoder.defaultAbiCoder().encode(["address","address","uint24","int24","address"],gemKey));
const deployment={chainId:57073,mine:addr(1),adapter:addr(2),gem:addr(3),vault:addr(4),autoMiner:addr(5),
  keeper:addr(6),hashes:Object.fromEntries(["mine","adapter","gem","vault","autoMiner"].map(k=>[k,keccak256("0x6001")])),
  market:{launchId:"77",poolId}};
const manager="0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32";
const calManager="0x6E4723A612831AfB9f5B2a5aE22723c37aAB9560";
const cal="0x0739Cbf29d499e8c6C3c0b2e3bC2151E986AAA3c";
const uni="0x8928074CA1b241D8Ec02815881c1Af11E8bC5219";
const getters=(names,type)=>names.split(" ").map(n=>n+"() view returns("+type+")");
const abi=new Interface([
  ...getters("poolManager gameToken swapAdapter prizeVault keeper usdc hkt quotron mine gem quote autoMiner owner protocolFeeRecipient opening proposedAdapter pendingOwner","address"),
  ...getters("pendingHktUsdc pendingMotherlodeHktUsdc pendingQuotronUsdc pendingBuybackUsdc roundBlocks revealTimeout adapterReadyAt roundId endBlock jackpotFillEpoch drawClosesAt ownerDeadline","uint256"),
  ...getters("paused purchasesPaused retired roundOpen jackpotDrawOpen settling refunding hktAllocationPending","bool"),
  ...getters("upkeep","uint256,uint64,uint64,bool,bool,bool"),...getters("decimals","uint8"),
  ...getters("due","uint256,uint256"),...getters("currentWindow","uint256,uint256,uint256"),
  "minOutputPerUsdc(address) view returns(uint256)","quoteValidUntil(address) view returns(uint256)",
  "poolKeyOfMarket(uint256,uint256) view returns(address,address,uint24,int24,address)",
  "getLiquidity(bytes32) view returns(uint128)","getSlot0(bytes32) view returns(uint160,int24,uint24,uint24)",
  "quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) returns(uint256,uint256)"
].map(f=>"function "+f));

function mock(fault) {
  const trace=[],unexpected=[];
  const read=async(url,calls)=>calls.map(([method,p,tag])=>{
    const second=url===net.rpcUrlSecondary;
    if(!second && url!==net.rpcUrl) unexpected.push(url);
    if(method==="eth_chainId") return toQuantity(57073);
    if(method==="eth_getBlockByNumber") return second && fault==="reorg" && trace.length?
      {...head,hash:"0x"+"cd".repeat(32)}:head;
    if(tag!==head.number) unexpected.push(tag);
    if(method==="eth_getCode") return "0x6001";
    if(method!=="eth_call") {unexpected.push(method);throw Error("Not read-only");}
    const {name,args,fragment}=abi.parseTransaction({data:p.data});
    const encode=(...values)=>abi.encodeFunctionResult(fragment,values);
    trace.push({name,args,to:p.to,url});
    if (name==="quoteExactInputSingle") {
      const [[key,,input]]=args;
      const factor=key[1]===net.quotron?4n:key[0]===ZeroAddress?2n:key[0]===net.usdc?100n:3n;
      if (p.to===cal && fault==="empty") return encode(0n,1n);
      return encode(input*factor+(second && fault==="split" && input===240000n?1n:0n),123n);
    }
    if(name==="poolManager") {
      if(fault===p.to) return encode(ZeroAddress);
      return encode(p.to===cal?calManager:manager);
    }
    if(name==="getLiquidity") return encode(fault==="dry" && args[0]===HKT_POOL?0n:888n);
    if(name==="getSlot0") return encode(123n,1,0,args[0]===poolId?0:args[0]===HKT_POOL?21000:fault==="fee"?500:3000);
    const value={
      gameToken:deployment.gem,swapAdapter:deployment.adapter,prizeVault:deployment.vault,keeper:deployment.keeper,
      usdc:net.usdc,hkt:net.hkt,quotron:net.quotron,mine:deployment.mine,gem:deployment.gem,quote:net.hkt,
      autoMiner:deployment.autoMiner,opening:addr(7),owner:addr(8),protocolFeeRecipient:addr(9),parent:deployment.mine,
      proposedAdapter:ZeroAddress,pendingOwner:ZeroAddress,ownerDeadline:0n,adapterReadyAt:0n,
      roundBlocks:60n,revealTimeout:256n,decimals:18n,paused:false,purchasesPaused:false,retired:false,roundOpen:false,
      jackpotDrawOpen:false,settling:false,refunding:false,hktAllocationPending:false,roundId:0n,endBlock:0n,
      jackpotFillEpoch:0n,drawClosesAt:0n,due:[0n,0n],currentWindow:[1n,BigInt(at)+60n,1n],
      upkeep:[BigInt(at),0n,0n,false,true,false],minOutputPerUsdc:0n,quoteValidUntil:0n,
      pendingHktUsdc:900000n,pendingMotherlodeHktUsdc:0n,pendingQuotronUsdc:4000000n,
      pendingBuybackUsdc:50000000n,poolKeyOfMarket:fault==="gem"?[...gemKey.slice(0,4),ZeroAddress]:gemKey
    }[name];
    return Array.isArray(value)?encode(...value):encode(value);
  });
  return {trace,run:async d=>{
    const result=await checkUniswap({read,now:()=>at,deployment:d});
    assert.deepEqual(unexpected,[]);
    return result;
  }};
}

test("two HKT sizes use the same verified Uniswap v4 pool while only the first prize hop is Uniswap",async()=>{
  const f=mock();
  const report=await f.run();
  assert.equal(report.status,"quoted");
  assert.equal(report.mode,"sample");
  assert.equal(report.independentReference,false);
  assert.equal(report.executable,false);
  assert.equal(report.readOnly,true);
  const {miner,motherlode,prize,buyback}=report.routes;
  assert.equal(miner.outputRaw,"24000000");
  assert.equal(motherlode.outputRaw,"12000000");
  for(const v of [miner,motherlode]) {
    assert.equal(v.uniswapOnly,true);
    const [hop]=v.hops;
    assert.equal(hop.poolId,HKT_POOL);
    assert.equal(hop.poolManager,manager);
    assert.equal(hop.stateView,STATE_VIEW);
    assert.equal(hop.activeLiquidity,"888");
    assert.equal(hop.lpFee,21000);
  }
  assert.equal(prize.uniswapOnly,false);
  const [a,b]=prize.hops;
  assert.deepEqual([a.venue,a.quoter,a.tokenIn,a.tokenOut,a.to,a.fee],["Uniswap v4",uni,"USDC","ETH",ZeroAddress,3000]);
  assert.deepEqual([b.venue,b.quoter,b.tokenIn,b.tokenOut,b.from,b.feeMode],["Calamari",cal,"ETH","QUOTRON",ZeroAddress,"dynamic"]);
  assert.equal(b.poolManager,calManager);
  assert.equal(b.inRaw,a.outRaw);
  assert.equal(b.stateView,undefined);
  assert.equal(b.outRaw,"40000000");
  assert.equal(buyback.status,"skipped");
  assert.match(buyback.reason,/GEM\/HKT/);
  assert.equal(buyback.output,undefined);
  for(const url of [net.rpcUrl,net.rpcUrlSecondary]) {
    const logs=f.trace.filter(c=>c.url===url);
    assert.equal(logs.filter(c=>c.name==="quoteExactInputSingle").length,4);
    assert.equal(logs.filter(c=>c.name==="getLiquidity").length,2);
    assert.ok(!logs.some(c=>c.name==="poolKeyOfMarket"));
  }
});

test("binding, fee and active liquidity are checked independently and a reorg rejects the full report",async()=>{
  for(const fault of [cal,"empty","fee"]) {
    const row=await mock(fault).run();
    assert.equal(row.status,"partial");
    assert.equal(row.routes.prize.status,"failed");
    assert.equal(row.routes.miner.status,"quoted");
  }
  for(const fault of [uni,STATE_VIEW]) assert.equal((await mock(fault).run()).status,"failed");
  const dry=await mock("dry").run();
  assert.equal(dry.routes.miner.status,"failed");
  assert.equal(dry.routes.motherlode.status,"failed");
  assert.equal(dry.routes.prize.status,"quoted");
  const split=await mock("split").run();
  assert.equal(split.routes.miner.status,"failed");
  assert.equal(split.routes.motherlode.status,"quoted");
  await assert.rejects(mock("reorg").run(),/block changed/);
});

test("public deployment uses pending sizes and verifies the Hookit GEM market before quoting both Uniswap legs",async()=>{
  const f=mock();
  const r=await f.run(deployment);
  assert.equal(r.status,"quoted");
  assert.equal(r.mode,"pending-budgets");
  assert.equal(r.routes.miner.inputUsdcRaw,"900000");
  assert.equal(r.routes.motherlode.status,"idle");
  const b=r.routes.buyback;
  assert.equal(b.inputUsdcRaw,"50000000");
  assert.equal(b.uniswapOnly,true);
  assert.deepEqual(b.hops.map(h=>[h.tokenIn,h.tokenOut,h.quoter]),[["USDC","HKT",uni],["HKT","GEM",uni]]);
  assert.equal(b.hops[1].poolId,poolId);
  assert.equal(b.hops[1].hooks,net.openHook);
  assert.equal(b.hops[1].inRaw,b.hops[0].outRaw);
  assert.equal(b.outputRaw,"15000000000");
  assert.ok(f.trace.filter(c=>c.name==="poolKeyOfMarket").every(c=>c.to===net.openFactory && c.args[0]===77n));
  const mismatch=await mock("gem").run(deployment);
  assert.equal(mismatch.routes.buyback.status,"failed");
  assert.equal(mismatch.routes.buyback.outputRaw,undefined);
  const missing=await mock().run({...deployment,market:undefined});
  assert.equal(missing.routes.buyback.status,"skipped");
  await assert.rejects(mock().run({...deployment,chainId:1}));
});
