import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {AbiCoder, Interface, ZeroAddress, keccak256, toQuantity} from "ethers";
import {collectInkQuotes,reviewInkQuotes,checkGemPool} from "../scripts/ink-quotes.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const abi=AbiCoder.defaultAbiCoder();
const now=1_800_000_000;
const head={number:"0x123",hash:"0x"+"12".repeat(32),timestamp:toQuantity(now)};
const manager="0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32";
const cal="0x6E4723A612831AfB9f5B2a5aE22723c37aAB9560";
const addr=n=>"0x"+String(n).repeat(40);
const gemKey=[addr(3),net.hkt,8388608,60,net.openHook];
const pool=k=>keccak256(abi.encode(["address","address","uint24","int24","address"],k));
const deployment={mine:addr(1),adapter:addr(2),gem:addr(3),vault:addr(4),keeper:addr(5),
  hashes:Object.fromEntries(["mine","adapter","vault","gem"].map(n=>[n,keccak256("0x6000")])),
  market:{launchId:42n,poolId:pool(gemKey)}};

const a=new Interface([
  ...["gameToken","swapAdapter","prizeVault","keeper","usdc","hkt","quotron","mine","gem","quote","poolManager"]
    .map(n=>"function "+n+"() view returns(address)"),
  ...["pendingHktUsdc","pendingMotherlodeHktUsdc","pendingQuotronUsdc","pendingBuybackUsdc"]
    .map(n=>"function "+n+"() view returns(uint256)"),
  "function upkeep() view returns(uint256,uint64,uint64,bool,bool,bool)",
  "function decimals() view returns(uint8)",
  "function minOutputPerUsdc(address) view returns(uint256)",
  "function quoteValidUntil(address) view returns(uint256)",
  "function poolKeyOfMarket(uint256,uint256) view returns(address,address,uint24,int24,address)",
  "function quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) returns(uint256,uint256)"
]);

function mock({failPrize=false,wrongManager=false,wrongPool=false,reorg=false,badRoute=false}={}) {
  const events=[],reads=[];
  const read=async (url,calls)=>calls.map(([method,p,tag])=>{
    const secondary=url===net.rpcUrlSecondary;
    if (method==="eth_chainId") return toQuantity(57073);
    if (method==="eth_getBlockByNumber") {
      if (p==="latest" && secondary) return {...head,number:"0x124"};
      if (reorg && p===head.number && secondary && events.length) return {...head,hash:"0x"+"34".repeat(32)};
      return head;
    }
    if (method==="eth_getCode" && tag===head.number) return "0x6000";
    reads.push({method,tag});
    const {name,args,fragment}=a.parseTransaction({data:p.data});
    let result;
    if (name==="quoteExactInputSingle") {
      const [[key,dir,input]]=args;
      events.push({key:[...key],dir,input});
      if (key[1]===net.quotron && failPrize) throw Error("Failed QUOTRON");
      const factor=key[1]===net.quotron?3n:key[0]===ZeroAddress?4n:key[0]===net.usdc?100n:2n;
      result=[input*factor,123n];
    } else if (name==="upkeep") result=[BigInt(now),0n,0n,false,true,false];
    else if (name==="poolKeyOfMarket") result=wrongPool ? [...gemKey.slice(0,4),ZeroAddress] : gemKey;
    else if (name==="poolManager") result=[wrongManager ? ZeroAddress :
      p.to.startsWith("0x0739") ? cal : manager];
    else result=[{
      gameToken:deployment.gem, swapAdapter:deployment.adapter, prizeVault:deployment.vault,
      keeper:deployment.keeper, usdc:net.usdc, hkt:net.hkt, quotron:net.quotron, mine:deployment.mine,
      gem:deployment.gem, quote:badRoute ? ZeroAddress : net.hkt, decimals:18n,
      minOutputPerUsdc:0n, quoteValidUntil:0n,
      pendingHktUsdc:320000n, pendingMotherlodeHktUsdc:330000n, pendingQuotronUsdc:450000n, pendingBuybackUsdc:750000n
    }[name]];
    return a.encodeFunctionResult(fragment,result);
  });
  return {read,events,reads,now:()=>now};
}

function refs(s) {
  return Object.fromEntries(Object.entries(s.legs).map(([name,row])=>[name,{
    token:name==="prize"?net.quotron:name==="buyback"?s.tokens.GEM:net.hkt,
    input:row.input,out:row.out,chainId:57073,observedAt:now-1,validUntil:now+45,
    independent:true,authenticated:true
  }]));
}
const review=(s,r=refs(s))=>reviewInkQuotes(s,r,now);

test("example sticks to the common block, prices both HKT budgets and uses native ETH for prize",async()=>{
  const opts=mock(),s=await collectInkQuotes(opts);
  assert.equal(s.mode,"example");
  assert.ok(opts.reads.every(r=>r.method==="eth_call" && r.tag===head.number));
  assert.deepEqual(s.legs.prize,{input:240000n,eth:960000n,out:2880000n});
  assert.deepEqual(s.legs.miner,{input:240000n,out:24000000n});
  assert.deepEqual(s.legs.motherlode,{input:120000n,out:12000000n});
  assert.equal(s.legs.buyback.out,undefined);
  assert.equal(review(s).decisions.GEM.status,"defer");
  assert.equal(review(s).executable,false);
  assert.ok(opts.events.some(e=>!e.dir && e.key[0]===ZeroAddress && e.key[1]===net.usdc && e.key[2]===3000n));
  assert.ok(opts.events.some(e=>e.dir && e.key[0]===ZeroAddress && e.key[1]===net.quotron && e.input===960000n));
  assert.ok(!opts.events.some(e=>e.key[0]===ZeroAddress && e.key[1]===net.hkt));
});

test("observed mine takes current pending budgets and a verified GEM/HKT market",async()=>{
  const opts=mock(),s=await collectInkQuotes({...opts,deployment});
  assert.equal(s.mode,"observed");
  assert.deepEqual(s.amounts,{miner:320000n,motherlode:330000n,prize:450000n,buyback:750000n});
  assert.deepEqual(s.legs.buyback,{input:750000n,hkt:75000000n,out:150000000n});
  assert.ok(opts.events.some(e=>!e.dir && e.key[0]===deployment.gem && e.input===75000000n));
  assert.equal(review(s).decisions.GEM.minimumPerUsdc,199000000n);
  assert.equal(review(s).decisions.QUOTRON.status,"review");
  assert.equal(review(s).decisions.HKT.status,"review");
});

test("HKT protects both legs with the strictest jointly fillable floor",async()=>{
  const s=await collectInkQuotes({...mock(),deployment});
  s.legs.miner.out+=11n;
  const {decisions:{HKT}}=review(s);
  assert.equal(HKT.status,"review");
  assert.equal(HKT.validUntil,now+30);
  for(const k of ["miner","motherlode"]) {
    const leg=s.legs[k], lower=HKT.minimumReceipts[k];
    assert.equal(lower,leg.input*HKT.minimumPerUsdc/1_000_000n);
    assert.ok(lower*10_000n>=leg.out*9950n && lower<=leg.out);
  }
  s.legs.motherlode.out/=2n;
  assert.equal(review(s).decisions.HKT.status,"defer");
  assert.equal(review(s).decisions.QUOTRON.status,"review");
});

test("no rate for missing, unauthenticated, stale, wrong-size or divergent reference",async()=>{
  const s=await collectInkQuotes({...mock(),deployment});
  assert.equal(review(s,{}).decisions.HKT.status,"defer");
  for(const change of [{authenticated:false},{independent:false},{observedAt:now+1},{observedAt:now-31},
    {validUntil:now+5},{validUntil:now+61},{input:320001n},{out:31000000n},{out:34000000n},
    {token:net.quotron},{chainId:1},{out:0n}]) {
    const r=refs(s);
    Object.assign(r.miner,change);
    const result=review(s,r);
    assert.equal(result.decisions.HKT.status,"defer");
    assert.equal(result.decisions.GEM.status,"review");
  }
  const r=refs(s);
  r.miner.validUntil=now+12;
  assert.equal(review(s,r).decisions.HKT.validUntil,now+12);
  assert.throws(()=>reviewInkQuotes(s,r,now+21),/stale/);
});

test("live, too-strong floors are never weakened and combined buy risks are signaled",async()=>{
  const s=await collectInkQuotes({...mock(),deployment});
  s.live.HKT={rate:101000000n,until:BigInt(now+30)};
  assert.deepEqual(review(s).unreviewedLive,["HKT"]);
  assert.equal(review(s).decisions.HKT.status,"defer");
  s.live.HKT.rate=100000000n;
  assert.equal(review(s).decisions.HKT.minimumPerUsdc,100000000n);
  s.allocating=true;
  assert.equal(review(s).decisions.HKT.status,"defer");
  s.processing=true;
  assert.ok(Object.values(review(s).decisions).every(d=>d.status==="defer"));
});

test("per-token failure, wrong pool, empty budgets, RPC reorg and deployment mismatch",async()=>{
  const s=await collectInkQuotes({...mock({failPrize:true}),deployment});
  assert.equal(review(s).decisions.QUOTRON.status,"defer");
  assert.equal(review(s).decisions.GEM.status,"review");
  assert.equal(review(s).decisions.HKT.status,"review");
  const t=await collectInkQuotes({...mock({wrongPool:true}),deployment});
  assert.equal(t.legs.buyback.out,undefined);
  assert.equal(review(t).decisions.QUOTRON.status,"review");
  const u=await collectInkQuotes({...mock({wrongManager:true}),deployment});
  assert.ok(Object.values(review(u).decisions).every(d=>d.status==="defer"));
  const v=await collectInkQuotes({...mock(),sample:{miner:0n,motherlode:0n,buyback:0n,prize:0n}});
  assert.ok(Object.values(review(v).decisions).every(d=>d.status==="idle"));
  await assert.rejects(collectInkQuotes(mock({reorg:true})),/changed/);
  await assert.rejects(collectInkQuotes({...mock({badRoute:true}),deployment}),/bindings/);
  await assert.rejects(collectInkQuotes({...mock(),deployment:{...deployment,hashes:{}}}),/hash/);
  await assert.rejects(collectInkQuotes({...mock(),sample:{miner:1}}),/budgets/);
});

test("ordered GEM/HKT pool must match both expected tokens, hook, spacing and pool id",()=>{
  const key=[net.hkt,addr(9),8388608,60,net.openHook];
  // 0x99... is lower than 0xcf..., so this ordering must be refused.
  assert.throws(()=>checkGemPool(key,addr(9),pool(key)),/pool/);
  assert.throws(()=>checkGemPool(gemKey,addr(8),pool(gemKey)),/pool/);
  assert.throws(()=>checkGemPool(gemKey,addr(3),pool(key)),/pool/);
  assert.equal(checkGemPool(gemKey,addr(3),pool(gemKey)),false);
});

test("a reset on a pinned read retries once on that endpoint, with the same request",async()=>{
  const {read,now}=mock();
  let failed, recovered=0;
  const s=await collectInkQuotes({now,read:async(url,batch)=>{
    if(!failed && batch[0][0]==="eth_call") {
      failed={url,batch};
      throw new TypeError("fetch failed");
    }
    if (failed?.batch===batch && failed.url===url) recovered++;
    return read(url,batch);
  }});
  assert.equal(recovered,1);
  assert.ok(s.legs.prize.out>0n);
  let calls=0;
  await assert.rejects(collectInkQuotes({now,read:async()=>{ calls++;throw Error("RPC HTTP 429"); }}),/429/);
  assert.equal(calls,2);
});
