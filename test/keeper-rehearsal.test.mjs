import test from "node:test";
import assert from "node:assert/strict";
import {beaconTime} from "../frontend/quicknet.mjs";
import {rehearseKeeper} from "../scripts/keeper-rehearsal.mjs";

const round = 40000000n;
const due = beaconTime(round);
const address = byte => "0x"+byte.repeat(20);
function state({at=due,mineBeacon=0n,draw=0n,processing=false,allocating=false,miner=0n,prize=0n,...rest}={}) {
  return {chainId:57073,block:10,timestamp:at,hash:"0x"+"ab".repeat(32),
    mine:address("11"),keeper:address("22"),adapter:address("33"),
    opening:address("55"),purchaseStatus:[50000000n,30n,0n,5000000n,10n,prize?1n:0n],
    tokens:{GEM:address("44"),HKT:"0xcf010BA185Fd6ee6027b141e2C32614D673f8258",
      QUOTRON:"0xfe858a0Dd13DB45Cc11E89902B44e139865e2012"},
    live:{HKT:{rate:0n,until:0n},QUOTRON:{rate:0n,until:0n},GEM:{rate:0n,until:0n}},
    amounts:{miner,motherlode:0n,prize,buyback:0n},
    upkeep:[BigInt(at),mineBeacon,draw,processing,Boolean(miner || prize),allocating],
    autoDue:[0n,0n],paused:false,retired:false,revealTimeout:60n,
    latestNonce:7,pendingNonce:7,receiptPending:false,...rest};
}
function run(node,options={},peer=structuredClone(node)) {
  const result = rehearseKeeper([node,peer],{now:node.timestamp,...options});
  assert.equal(result.readOnly,true);
  assert.equal(result.executable,false);
  return result;
}

test("agreement, chain, freshness and known receipt are mandatory even for settlement",()=>{
  const n = state({processing:true,mineBeacon:round});
  for (const change of [{chainId:763373},{pendingNonce:8},{pendingNonce:6},{latestNonce:undefined},
    {receiptPending:true},{receiptPending:undefined},{hash:"0x"},{revealTimeout:0n},{upkeep:[]}]) {
    assert.equal(run({...n,...change}).action,"hold");
  }
  assert.equal(run(n,{now:due+21}).action,"hold");
  assert.equal(run(n,{now:due-4}).action,"hold");
  assert.equal(run(n,{},state({mineBeacon:round})).action,"hold");
  assert.equal(run(n,{},n).action,"hold");
  assert.equal(rehearseKeeper([n],{now:due}).action,"hold");
});

test("processing takes priority over expiration, draws, buys and pause",()=>{
  for (const paused of [true,false]) {
    const n = state({at:due+61,mineBeacon:round,processing:true,draw:round,miner:1n,paused});
    assert.equal(run(n).action,"processSettlement");
  }
});

test("no empty rounds, no new work in maintenance, bounded AutoMiner batch only before deadline",()=>{
  assert.equal(run(state()).action,"idle");
  const autoDue = [823n,BigInt(due+1)];
  assert.equal(run(state({autoDue,paused:true})).action,"idle");
  assert.equal(run(state({autoDue,at:due+1})).action,"idle");
  assert.equal(run(state({autoDue,retired:true})).action,"hold");
  const r = run(state({autoDue}));
  assert.deepEqual([r.action,r.id,r.limit],["autoRun",823,3]);
});

test("exact Quicknet number and strict expiry boundary apply to both queues during maintenance",()=>{
  for (const [key,resolve,expire] of [["mineBeacon","resolve","voidRound"],["draw","resolveJackpot","voidJackpotDraw"]]) {
    const choose = (at,proof=Number(round))=>run(state({[key]:round,at,paused:true}),{proofReady:[proof]}).action;
    assert.equal(choose(due-1),"idle");
    assert.equal(choose(due),resolve);
    assert.equal(choose(due,Number(round)+1),"awaitProof");
    assert.equal(choose(due+60),resolve);
    assert.equal(choose(due+61),expire);
  }
});

test("a missing mining proof does not block a draw, allocation or independent buy review",()=>{
  const n = state({mineBeacon:round,draw:round-1n});
  assert.equal(run(n,{proofReady:[Number(round)-1]}).action,"resolveJackpot");
  assert.equal(run(state({mineBeacon:round,allocating:true,paused:true})).action,"executeBuys");
  const skipped = run(state({mineBeacon:round,miner:2n}));
  assert.equal(skipped.action,"deferBuys");
  assert.equal(skipped.waiting[0].beacon,Number(round));
  assert.equal(run(state({mineBeacon:round,miner:2n}),{proofReady:[Number(round)]}).action,"resolve");
});

function prices(n) {
  const {chainId,timestamp,hash,block,keeper,mine,adapter,tokens,amounts,live} = structuredClone(n);
  const snapshot = {chainId,timestamp,hash,block,keeper,mine,adapter,tokens,amounts,live,
    opening:n.opening,purchaseStatus:[...n.purchaseStatus],
    mode:"observed",processing:false,allocating:n.upkeep[5],legs:{miner:{input:amounts.miner,out:1000000n}}};
  const references = {miner:{chainId,token:tokens.HKT,input:amounts.miner,out:1000000n,
    observedAt:due,validUntil:due+30,authenticated:true,independent:true}};
  return {snapshot,references};
}

test("budgets, addresses, block and live bounds must match the observed price snapshot",()=>{
  const n = state({miner:1000000n});
  const {snapshot,references} = prices(n);
  for (const change of [{mode:"example"},{mine:n.keeper},{hash:"0x"+"cb".repeat(32)},
    {block:11},{amounts:{...n.amounts,miner:1n}},{live:{}},{allocating:true}]) {
    assert.equal(run(n,{snapshot:{...snapshot,...change},references}).action,"deferBuys");
  }
  assert.equal(run(n,{snapshot}).action,"deferBuys");
  const r = run(n,prices(n));
  assert.equal(r.action,"reviewBounds");
  assert.deepEqual(r.symbols,["HKT"]);
  n.live.HKT = {rate:r.review.decisions.HKT.minimumPerUsdc,until:BigInt(due+25)};
  assert.equal(run(n,prices(n)).action,"executeBuys");
  n.live.HKT.until = BigInt(due+5);
  assert.equal(run(n,prices(n)).action,"reviewBounds");
});

test("hard gates isolate a waiting route, but unreviewed live bounds on eligible routes still block",()=>{
  for (const allocating of [true,false]) {
    const n = state({allocating,miner:1000000n,prize:100n});
    n.live.QUOTRON = {rate:42n,until:BigInt(due)};
    assert.equal(run(n,prices(n)).action,allocating?"executeBuys":"reviewBounds");
    n.purchaseStatus[5]=10n;
    const blocked = run(n,prices(n));
    assert.equal(blocked.action,"deferBuys");
    assert.deepEqual(blocked.review.unreviewedLive,["QUOTRON"]);
    n.live.QUOTRON.until--;
    assert.equal(run(n,prices(n)).action,allocating?"executeBuys":"reviewBounds");
  }
});
