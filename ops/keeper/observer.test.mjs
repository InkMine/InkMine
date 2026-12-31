import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Interface,ZeroAddress,keccak256,toQuantity} from "ethers";
import {beaconTime,beaconURL} from "../../frontend/quicknet.mjs";
import {inspect} from "./runtime.mjs";

const net=JSON.parse(readFileSync(new URL("../../config/networks.json",import.meta.url))).inkMainnet;
const nodes=[net.rpcUrl,net.rpcUrlSecondary];
const address=n=>"0x"+String(n).repeat(40);
const hash=n=>"0x"+String(n).repeat(64);
const code="0x6012";
const deployment={chainId:57073,mine:address(1),adapter:address(2),vault:address(3),gem:address(4),
  autoMiner:address(5),keeper:address(6),hashes:Object.fromEntries(
    ["mine","adapter","vault","gem","autoMiner"].map(k=>[k,keccak256(code)]))};
const baseline={keeper:deployment.keeper,chainId:57073,block:4096,hash:hash(1),nextNonce:7,reviewed:true};
const pin=toQuantity(baseline.block);
const beacon=40000000, due=beaconTime(beacon);
const mirrors=["api.drand.sh","api2.drand.sh","api3.drand.sh"];
const getters=(type,names)=>names.split(" ").map(name=>name+"() view returns("+type+")");
const iface=new Interface([
  ...getters("address","opening proposedAdapter pendingOwner gameToken swapAdapter prizeVault keeper usdc hkt quotron autoMiner owner protocolFeeRecipient mine gem quote"),
  ...getters("uint256","ownerDeadline adapterReadyAt pendingHktUsdc pendingMotherlodeHktUsdc pendingQuotronUsdc pendingBuybackUsdc roundBlocks revealTimeout roundId endBlock jackpotFillEpoch drawClosesAt settlementCursor"),
  ...getters("bool","paused purchasesPaused retired roundOpen jackpotDrawOpen settling refunding hktAllocationPending"),
  ...getters("uint8","decimals"),...getters("uint256,uint256","due"),...getters("uint256,uint256,uint256","currentWindow"),
  ...getters("uint256,uint64,uint64,bool,bool,bool","upkeep"),"roundMinerCount(uint256) view returns(uint256)",
  "roundBeacon(uint256) view returns(uint64)","drawBeacon(uint256) view returns(uint64)",
  "minOutputPerUsdc(address) view returns(uint256)","quoteValidUntil(address) view returns(uint256)",
  "resolve(bytes)","resolveJackpot(bytes)"
].map(f=>"function "+f));

// Addresses, bytecode, mirrors and beacon bytes are fixtures. Both RPCs and
// alert delivery are injected. No wallet, signature generation or real I/O.
async function observe({queue="idle",fault,offset=0,previous=null}={}) {
  const now=due+offset;
  const atBaseline=["sameHeight","sameHeightReorg"].includes(fault);
  const height=baseline.block+(atBaseline?0:fault==="rollback"?-1:8);
  const head={number:toQuantity(height),timestamp:toQuantity(now),hash:fault==="sameHeight"?baseline.hash:hash(2)};
  const round=queue==="round" || queue==="processing",draw=queue==="draw";
  const values={
    gameToken:deployment.gem,swapAdapter:deployment.adapter,prizeVault:deployment.vault,keeper:deployment.keeper,
    usdc:net.usdc,hkt:net.hkt,quotron:net.quotron,mine:deployment.mine,autoMiner:deployment.autoMiner,
    gem:deployment.gem,quote:net.hkt,decimals:18n,minOutputPerUsdc:0n,quoteValidUntil:0n,
    pendingHktUsdc:0n,pendingMotherlodeHktUsdc:0n,pendingQuotronUsdc:0n,pendingBuybackUsdc:0n,
    opening:address(7),owner:address(8),protocolFeeRecipient:address(9),proposedAdapter:ZeroAddress,
    pendingOwner:ZeroAddress,ownerDeadline:0n,adapterReadyAt:0n,roundBlocks:60n,revealTimeout:256n,
    paused:false,purchasesPaused:false,retired:false,roundOpen:round,jackpotDrawOpen:draw,
    settling:queue==="processing",refunding:false,hktAllocationPending:false,
    currentWindow:[51n,BigInt(due-8),1n],roundId:51n,endBlock:4000n,jackpotFillEpoch:2n,
    drawClosesAt:BigInt(due-8),due:[0n,0n],roundBeacon:beacon,drawBeacon:beacon,
    upkeep:[now,round?beacon:0,draw?beacon:0,queue==="processing",false,false],
    settlementCursor:4n,roundMinerCount:30n
  };
  const calls=[],proofs=[],urls=[],events=[],unexpected=[];
  const read=async(url,items)=>{
    const other=url===nodes[1];
    const historical=items.some(([method,p])=>method==="eth_getBlockByNumber" && p===pin) &&
      items.some(([method])=>method==="eth_getTransactionCount");
    const simulation=items.some(([method,p])=>method==="eth_call" && p.from!==undefined);
    if (!nodes.includes(url)) unexpected.push("node");
    return items.map(([method,p,tag])=>{
      const entry={url,method,p,tag,historical,simulation};
      calls.push(entry);
      if (historical && other && fault==="offline") throw Error("private diagnostic");
      if (method==="eth_chainId") return toQuantity(other && historical && fault==="chain"?1:57073);
      if (method==="eth_getBlockByNumber") {
        if (historical) return {number:other && fault==="number"?"0x12":pin,
          hash:other && fault==="hash"?hash(3):baseline.hash};
        if (other && fault==="reorg" && simulation) return {...head,hash:hash(3)};
        return other && p==="latest"?{...head,number:toQuantity(height+1)}:head;
      }
      if (method==="eth_getTransactionCount") {
        if (p!==deployment.keeper || (historical && tag!==pin)) unexpected.push("nonce target");
        if (historical) return other && fault==="nonce"?"0x8":"0x7";
        return fault==="advanced" || (fault==="pending" && tag==="pending")?"0x8":"0x7";
      }
      if (tag!==head.number) unexpected.push("unfixed block");
      if (method==="eth_getCode") return other && fault==="code"?"0x6013":code;
      if (method==="eth_getBalance") return "0x100000000000000";
      if (method!=="eth_call") {unexpected.push(method);throw Error("Non-read operation");}
      const {fragment,name,args}=iface.parseTransaction({data:p.data});
      entry.name=name;
      if (name==="resolve" || name==="resolveJackpot") {
        proofs.push({url,name,arg:args[0],tx:p,tag});
        if (other && fault==="revert") throw Error("private diagnostic");
        return other && fault==="response"?"0x00":"0x";
      }
      const value=other && fault==="state" && name==="paused"?true:values[name];
      return iface.encodeFunctionResult(fragment,Array.isArray(value)?value:[value]);
    });
  };
  const fetchImpl=async(url,opts)=>{
    urls.push(url);
    const id=Number(url.split("/").at(-1));
    const mirror=mirrors.findIndex(host=>url===beaconURL(id,host));
    if (mirror<0 || opts.redirect!=="error" || opts.credentials!=="omit") unexpected.push("mirror");
    // One dissenting mirror is allowed. Reject three different proof payloads.
    const byte=fault==="noQuorum" && id===beacon?["ab","cd","ef"][mirror]:mirror===0?"cd":"ab";
    return {ok:true,json:async()=>({round:id,signature:byte.repeat(48)})};
  };
  const send=async(rows,telegram)=>{
    assert.equal(telegram,undefined);
    events.push(...rows);
    return {status:"disabled",sent:0};
  };
  const saved=globalThis.fetch;
  let result;
  try {
    globalThis.fetch=async()=>{unexpected.push("unmocked fetch");throw Error("Offline test");};
    result=await inspect({config:{observer:{deployment,baseline}},previous,read,fetchImpl,send,now:()=>now});
  } finally {globalThis.fetch=saved;}
  assert.deepEqual(unexpected,[]);
  const {health}=result;
  assert.equal(health.mode,"observer");
  assert.equal(health.checkedAt,now);
  assert.equal(health.readOnly,true);
  assert.equal(health.executable,false);
  assert.equal(health.telegram,false);
  assert.equal(health.delivery,"disabled");
  assert.doesNotMatch(JSON.stringify([result,events]),/private diagnostic|(?:ab){48}|https:\/\//);
  return {...result,events,calls,proofs,urls,head};
}

test("observer validates the reviewed baseline and pinned deployment on each RPC without changing the nonce",async()=>{
  const {health,calls,proofs,urls,head}=await observe();
  assert.equal(health.status,"ok");
  assert.equal(health.block,Number(head.number));
  assert.equal(health.decision,"idle");
  assert.equal(health.proofSimulation,"none");
  assert.equal(health.quicknet,"ok");
  assert.deepEqual(proofs,[]);
  assert.deepEqual(urls,mirrors.map(host=>beaconURL(beacon-3,host)));
  for (const url of nodes) {
    const logs=calls.filter(x=>x.url===url);
    assert.deepEqual(logs.filter(x=>x.historical).map(x=>x.method),
      ["eth_chainId","eth_getBlockByNumber","eth_getTransactionCount"]);
    assert.deepEqual(logs.filter(x=>x.method==="eth_getTransactionCount").map(x=>x.tag),
      [pin,head.number,"latest","pending"]);
    assert.equal(logs.filter(x=>x.method==="eth_getCode").length,5);
    for (const name of ["upkeep","due","paused","purchasesPaused"]) assert.ok(logs.some(x=>x.name===name));
  }
});

test("one bad historical read stops before live reads and cannot fall back to prelaunch",async()=>{
  for (const fault of ["chain","number","hash","nonce","offline"]) {
    const {health,calls,proofs}=await observe({queue:"round",fault});
    assert.equal(health.status,"degraded",fault);
    assert.equal(health.decision,"hold");
    assert.equal(health.block,null);
    assert.ok(health.active.includes("rpc"));
    assert.ok(calls.every(c=>c.historical));
    assert.deepEqual(proofs,[]);
  }
});

test("divergent RPCs or a head before the checkpoint prevent proof simulation",async()=>{
  for (const fault of ["code","state","rollback"]) {
    const {health,proofs}=await observe({queue:"round",fault});
    assert.equal(health.status,"degraded",fault);
    assert.equal(health.decision,"hold",fault);
    assert.ok(health.active.includes("rpc"));
    assert.equal(health.proofSimulation,"none");
    assert.deepEqual(proofs,[]);
  }
});

test("the same height is usable only when the live hash still matches the reviewed checkpoint",async()=>{
  const {health}=await observe({queue:"round",fault:"sameHeight"});
  assert.equal(health.block,baseline.block);
  assert.equal(health.status,"ok");
  assert.equal(health.proofSimulation,"resolve");
  const changed=await observe({queue:"round",fault:"sameHeightReorg"});
  assert.equal(changed.health.status,"degraded");
  assert.equal(changed.health.decision,"hold");
  assert.ok(changed.health.active.includes("rpc"));
  assert.equal(changed.health.proofSimulation,"none");
  assert.deepEqual(changed.proofs,[]);
});

test("live pending and advanced nonces keep the observer on hold even with a due beacon",async()=>{
  for (const fault of ["advanced","pending"]) {
    const {health,proofs}=await observe({queue:"round",fault});
    assert.equal(health.decision,"hold");
    assert.equal(health.status,"degraded");
    assert.ok(health.active.includes("receiptUnknown"));
    assert.equal(health.proofSimulation,"none");
    assert.deepEqual(proofs,[]);
  }
});

test("both pinned calls simulate the correct mine or jackpot selector with the same majority proof",async()=>{
  for (const [queue,method] of [["round","resolve"],["draw","resolveJackpot"]]) {
    const {health,calls,proofs,head,urls}=await observe({queue});
    assert.equal(health.status,"ok");
    assert.equal(health.proofSimulation,method);
    assert.equal(health.decision,"awaitProof");
    assert.equal(proofs.length,2);
    assert.deepEqual(urls.slice(3),mirrors.map(host=>beaconURL(beacon,host)));
    for (const url of nodes) {
      const p=proofs.find(v=>v.url===url);
      assert.equal(p.name,method);
      assert.equal(p.arg,"0x"+"ab".repeat(48));
      assert.equal(p.tag,head.number);
      assert.deepEqual(p.tx,{to:deployment.mine,from:deployment.keeper,data:iface.encodeFunctionData(method,[p.arg])});
      assert.ok(calls.some(c=>c.url===url && c.simulation && c.method==="eth_getBlockByNumber" && c.p===head.number));
    }
  }
});

test("proof failures open a critical alert until another successful simulation confirms recovery",async()=>{
  let previous;
  for (const fault of ["noQuorum","response","revert","reorg"]) {
    const {health,events,proofs,checkpoint}=await observe({queue:"round",fault});
    assert.equal(health.status,"degraded",fault);
    assert.equal(health.quicknet,"ok");
    assert.equal(health.proofSimulation,"failed");
    assert.equal(proofs.length,fault==="noQuorum"?0:2);
    assert.ok(events.some(e=>e.code==="simulationFailed" && e.kind==="opened" && e.level==="critical"));
    previous=checkpoint;
  }
  const recovery=await observe({queue:"round",previous});
  assert.equal(recovery.health.status,"ok");
  assert.ok(recovery.events.some(e=>e.code==="simulationFailed" && e.kind==="recovered"));
});

test("early, processing and expired rounds never run a resolution call",async()=>{
  for (const [queue,offset,action] of [["round",-1,"idle"],["processing",0,"processSettlement"],
    ["round",257,"voidRound"],["draw",257,"voidJackpotDraw"]]) {
    const {health,proofs}=await observe({queue,offset});
    assert.equal(health.decision,action);
    assert.equal(health.proofSimulation,"none");
    assert.deepEqual(proofs,[]);
    if (offset>256) assert.ok(health.active.includes("proofExpired"));
  }
});
