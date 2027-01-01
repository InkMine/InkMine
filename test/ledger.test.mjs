import test from "node:test";
import assert from "node:assert/strict";
import { phase, roundSettlement, quotron, rewardQuote, hktPrice, earnings, enrichRows } from "../frontend/ledger.mjs";

test("deadline holds until the chain advances the window", () => {
  const clock = { end: 60000, active: true };
  assert.equal(phase(clock, 0).seconds, 60);
  assert.equal(phase(clock, 59999).seconds, 1);
  assert.deepEqual(phase(clock, 90000), {left:0, seconds:0, status:"Confirming"});
  assert.equal(phase({...clock, active:false}, 90000).status, "Confirming");
  assert.equal(phase({...clock, processing:true}, 45000).status, "Settling");
  assert.equal(phase({...clock, end:150000}, 90000).seconds, 60);
});

const closed = {active:true, awaiting:true, mineBeacon:77n, now:1000, timeout:256, account:"miner"};
test("idle, open, archived or stale windows offer no settlement actions", () => {
  assert.equal(roundSettlement(null, 1000), null);
  for (const state of [{active:false}, {awaiting:false}, {mineBeacon:0n}, {archive:true}, {stale:true}, {now:NaN}]) {
    assert.equal(roundSettlement({...closed,...state}, 1000), null);
  }
});

test("the proof action starts at the beacon timestamp and includes the deadline", () => {
  const waiting = roundSettlement({...closed,now:999},1000);
  assert.equal(waiting.label, "Quicknet due in 1s");
  assert.equal(waiting.button, undefined);
  for (const now of [1000,1255,1256]) {
    const proof = roundSettlement({...closed,now},1000);
    assert.equal(proof.label, "Awaiting proof submission");
    assert.equal(proof.button, "Submit Quicknet proof #77");
  }
  assert.equal(roundSettlement({...closed,account:null},1000).button, "Connect to settle");
});

test("an expired reveal needs a refund transaction, then a separate claim", () => {
  const expired = {...closed,now:1257,paused:true};
  const stage = roundSettlement(expired,1000);
  assert.match(stage.label,/Refund available/);
  assert.match(stage.guide,/Claim rewards/);
  assert.equal(stage.button,"Void & refund round");
  assert.equal(roundSettlement({...expired,account:null},1000).button, "Connect to settle");
});

test("processing batches take priority over proof expiry, even during maintenance", () => {
  for (const refunding of [true,false]) {
    const processing = {...closed,now:9999,paused:true,processing:true,refunding};
    const stage = roundSettlement(processing,1000);
    assert.equal(stage.status,refunding ? "Refunding" : "Settling");
    assert.equal(stage.button,"Continue settlement");
    assert.equal(roundSettlement({...processing,account:null},1000).button,"Connect to settle");
  }
});

test("six places never round a partial ticket into a full draw", () => {
  const one = 10n**18n;
  assert.equal(quotron(1n), "0.000000");
  assert.equal(quotron(one-1n,true), "0.999999");
  assert.equal(quotron(36n*one,true), "1.000000");
  assert.equal(quotron(36n*one), "36.000000");
});

test("USDC is currency0 and mock Motherlode quotes use only the payable 80%", () => {
  assert.equal(hktPrice(2n**96n * 10000000n).toFixed(6), "0.010000");
  assert.throws(()=>hktPrice(0n));
  assert.equal(rewardQuote(101n, 202n, 10n, 20n), 16.05);
  assert.equal(rewardQuote(101n, 202n, 0n, 20n), null);
});

test("pending swaps stay unknown and batched purchases are prorated", () => {
  const result = {roundReward:100n, motherlodePaid:50n, motherlodeHktPaid:10n};
  const row = {budget:3n, allocated:true};
  assert.deepEqual(earnings(row,result), {gem:150n});
  assert.deepEqual(earnings(row,result,{usdcSpent:10n,hktBought:200n}), {gem:150n,hkt:70n});
  assert.deepEqual(earnings({voided:true}), {gem:0n,hkt:0n});
});

test("history takes timestamp and transaction from the matching settlement only", async () => {
  const rows = [{id:7, beacon:50, budget:0n},{id:8, beacon:51, voided:true}];
  const mine = {target:"mine", interface:{getEvent:topicHash=>({topicHash}),parseLog:log=>log}};
  const rpc = {
    getBlock:async n=>n==="latest"?{number:900,timestamp:1900}:{timestamp:n+1000},
    getLogs:async ()=>[
      {name:"RoundSettled",args:{roundId:7n,roundReward:1n,motherlodePaid:0n,motherlodeHktPaid:0n},blockNumber:857,transactionHash:"seven"},
      {name:"RoundVoided",args:{roundId:8n},blockNumber:890,transactionHash:"eight"}
    ]
  };
  await enrichRows(rpc,mine,rows,b=>1800+b);
  assert.deepEqual(rows.map(r=>[r.tx,r.time,r.gem,r.hkt]),[["seven",1857,1n,0n],["eight",1890,0n,0n]]);
});
