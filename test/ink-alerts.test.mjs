import {test} from "node:test";
import assert from "node:assert/strict";
import {evaluateInkAlerts,sendInkAlerts} from "../scripts/ink-alerts.mjs";
import {beaconTime} from "../frontend/quicknet.mjs";
const due=beaconTime(30000000);
function observe(dt=0,change={},extra={},previous=null,options={}) {
  const now=due+dt;
  const node={chainId:57073,timestamp:now,block:100+dt,hash:"0x"+"ab".repeat(32),
    upkeep:[BigInt(now),0n,0n,false,false,false],revealTimeout:256n,receiptPending:false,
    latestNonce:1,pendingNonce:1,...change};
  const sample={observations:[node,structuredClone(node)],decision:{action:"idle"},
    balanceWei:"1000000000000000",...extra};
  return evaluateInkAlerts(sample,previous?.state,{now,...options});
}
const emitted=(result,kind)=>result.events.filter(e=>e.kind===kind).map(e=>e.code);
test("freshness, independent nodes, missing samples and monotonic time",()=>{
  assert.equal(observe().status,"ok");
  for (const change of [{chainId:763373},{block:0},{upkeep:null}])assert.deepEqual(observe(0,change).active,["rpc"]);
  const stale=observe(25,{timestamp:due,upkeep:[due,0,0,false,false,false]});
  assert.deepEqual(stale.active,["stale"]);
  const outage=observe(26,{},{observations:null},stale);
  assert.deepEqual(outage.active,["stale","rpc"]);
  const good=observe(27,{},{},outage);
  assert.deepEqual(emitted(good,"recovered").sort(),["rpc","stale"]);
  assert.throws(()=>observe(26,{},{},good));
  const a={chainId:57073};
  for(const nodes of [[a,a],[a,{chainId:1}]])assert.deepEqual(observe(0,{},{observations:nodes}).active,["rpc"]);
});
test("balance threshold, no duplicate events, periodic reminder and no recovery on unknown balance",()=>{
  const low=observe(0,{},{balanceWei:1n});
  assert.deepEqual(emitted(low,"opened"),["balanceLow"]);
  const repeat=observe(15,{},{balanceWei:"2"},low);
  assert.deepEqual(repeat.events,[]);
  const remind=observe(900,{},{balanceWei:0},repeat);
  assert.deepEqual(emitted(remind,"reminder"),["balanceLow"]);
  const missing=observe(901,{},{balanceWei:null},remind);
  assert.ok(missing.active.includes("balanceLow"));
  assert.deepEqual(emitted(missing,"opened"),["balanceUnknown"]);
  assert.equal(observe(902,{},{},missing).status,"ok");
});
test("settlement timer ignores new blocks, follows cursor advances, and resets after completion",()=>{
  const tick=(dt,cursor,prev)=>observe(dt,{upkeep:[due+dt,30000000,0,true,false,false]},
    {progress:{cursor,total:6},decision:{action:"processSettlement"}},prev);
  const initial=tick(0,1);
  assert.equal(initial.status,"ok");
  const pending=tick(21,1,initial);
  assert.deepEqual(pending.active,["settlementPending"]);
  const stuck=tick(90,1,pending);
  assert.ok(stuck.active.includes("settlementStalled"));
  const resumed=tick(91,2,stuck);
  assert.deepEqual(emitted(resumed,"recovered"),["settlementStalled"]);
  const unknown=tick(92,null,resumed);
  assert.ok(unknown.active.includes("progressUnknown"));
  assert.equal(observe(99,{},{},unknown).status,"ok");
});
test("unavailable proofs, unresolved and failed receipts never imply success",()=>{
  const round=t=>({upkeep:[due+t,30000000,0,false,false,false]});
  assert.deepEqual(observe(40,round(40)).active,["proofLate"]);
  assert.deepEqual(observe(257,round(257)).active,["proofExpired"]);
  const hold=observe(0,{pendingNonce:2},{decision:{action:"hold"}});
  assert.ok(hold.active.includes("receiptUnknown"));
  const pending=observe(65,{receiptPending:true},{receipt:"pending"},hold);
  assert.ok(pending.active.includes("receiptDelayed"));
  const failed=observe(66,{},{receipt:"failed"},pending);
  assert.ok(observe(67,{},{},failed).active.includes("receiptFailed"));
  assert.equal(observe(68,{},{receipt:"confirmed"},failed).status,"ok");
});
test("prolonged quote deferral and stalled work differ from routine accumulation",()=>{
  const q=(dt,prev,reason)=>observe(dt,{upkeep:[due+dt,0,0,false,true,false],amounts:{miner:0n,motherlode:0n}},
    {decision:{action:"deferBuys",review:{schedule:{GEM:{reason},QUOTRON:{reason:"idle"}}}}},prev);
  assert.deepEqual(q(120,q(0,null,"amount"),"amount").active,["quoteDelayed"]);
  assert.equal(q(300,q(0,null,"accumulating"),"accumulating").status,"ok");
  const action={decision:{action:"executeBuys"}};
  const stuck=observe(91,{},action,observe(0,{},action));
  assert.ok(stuck.active.includes("workStalled"));
  assert.equal(observe(92,{latestNonce:2,pendingNonce:2},action,stuck).status,"ok");
});
test("VPS summary checks latest sample even when the report was just regenerated",()=>{
  const head={ok:true,fresh:true};
  const probe={status:"partial",missingSlots:1,last:{ok:true,startedAt:new Date(due*1000).toISOString(),
    heads:[head,head],commonBlock:{ok:true}}};
  const partial=observe(0,{},{probe});
  assert.deepEqual(partial.active,["probeIncomplete"]);
  probe.last.ok=false;probe.status="degraded";
  const bad=observe(1,{},{probe},partial);
  assert.ok(bad.active.includes("probeOffline"));
  assert.ok(bad.active.includes("probeDegraded"));
  probe.checkedAt=new Date((due+901)*1000).toISOString();
  const stale=observe(901,{},{probe},bad);
  assert.ok(stale.active.includes("probeStale"));
  assert.ok(observe(902,{},{},stale).active.includes("probeStale"));
});
test("webhook is opt-in, allowlisted, redirect-free and emits no private fields on failure",async()=>{
  const events=observe(0,{},{balanceWei:1}).events;
  events[0].note="not-for-export";
  const url="https://alerts.example.invalid/private";
  const calls=[];
  const fetchImpl=async(to,opts)=>{calls.push({to,opts});return {ok:true};};
  assert.equal((await sendInkAlerts(events,{url,fetchImpl})).status,"disabled");
  for(const bad of ["http://example.invalid","https://user@a.invalid","file:///unknown"])
    assert.equal((await sendInkAlerts(events,{enabled:true,url:bad,fetchImpl})).status,"failed");
  assert.equal((await sendInkAlerts([{...events[0],code:"extra"}],{url,enabled:true,fetchImpl})).status,"failed");
  assert.equal(calls.length,0);
  assert.equal((await sendInkAlerts(events,{enabled:true,url,fetchImpl})).sent,1);
  assert.equal(calls[0].opts.redirect,"error");
  assert.doesNotMatch(calls[0].opts.body,/not-for-export|private|0x/);
  const error=await sendInkAlerts(events,{enabled:true,url,fetchImpl:async()=>{throw Error(url);}});
  assert.deepEqual(error,{sent:0,status:"failed"});
});
