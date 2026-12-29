import test from "node:test";
import assert from "node:assert/strict";
import { phase, quotron, rewardQuote, hktPrice, earnings, enrichRows } from "../frontend/ledger.mjs";

test("deadline holds until the chain advances the window", () => {
  const clock = { end: 60000, active: true };
  assert.equal(phase(clock, 0).seconds, 60);
  assert.equal(phase(clock, 59999).seconds, 1);
  assert.deepEqual(phase(clock, 90000), {left:0, seconds:0, status:"Quicknet"});
  assert.equal(phase({...clock, active:false}, 90000).status, "Confirming");
  assert.equal(phase({...clock, processing:true}, 45000).status, "Settling");
  assert.equal(phase({...clock, end:150000}, 90000).seconds, 60);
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
