import test from "node:test";
import assert from "node:assert/strict";
import {purchasePolicy,purchaseSchedule} from "../scripts/purchase-window.mjs";

const state=(buyback=960000n,prize=240000n,gem=1n,quotron=1n)=>({
  opening:"0x"+"11".repeat(20),mine:"0x"+"22".repeat(20),
  amounts:{buyback,prize},purchaseStatus:[50000000n,30n,gem,5000000n,10n,quotron]
});
test("GEM 50 and QUOTRON 5 USDC are inclusive, independent and can trigger before the round limit",()=>{
  const exact=purchaseSchedule(state(50000000n,5000000n));
  assert.equal(exact.GEM.reason,"amount");
  assert.equal(exact.QUOTRON.reason,"amount");
  const below=purchaseSchedule(state(49999999n,4999999n));
  assert.equal(below.GEM.eligible,false);
  assert.equal(below.QUOTRON.eligible,false);
  const mixed=purchaseSchedule(state(50000000n,123n,1n,9n));
  assert.ok(mixed.GEM.eligible && !mixed.QUOTRON.eligible);
});
test("rounds come from chain after restarts, never elapsed time, IDs, or empty balances",()=>{
  for(const [gem,q,eligible] of [[29n,9n,[]],[30n,9n,["GEM"]],[29n,10n,["QUOTRON"]],[31n,11n,["GEM","QUOTRON"]]]) {
    const s={...state(99n,20n,gem,q),roundId:123456789n,timestamp:1900000000};
    const schedule=purchaseSchedule(s);
    assert.deepEqual(Object.keys(schedule).filter(k=>schedule[k].eligible),eligible);
    assert.deepEqual(purchaseSchedule(structuredClone(s)),schedule);
    assert.equal(schedule.GEM.settledRounds,Number(gem));
    assert.equal(schedule.QUOTRON.settledRounds,Number(q));
  }
  const reset=purchaseSchedule(state(0n,23n,0n,11n));
  assert.equal(reset.GEM.reason,"idle");
  assert.equal(reset.QUOTRON.reason,"rounds");
});
test("decimal USDC strings use exact six-decimal units and round limits are integers",()=>{
  const rule={thresholdUsdc:1,settledRounds:1};
  const policy=GEM=>purchasePolicy({mode:"rehearsal",GEM,QUOTRON:rule});
  assert.equal(policy({thresholdUsdc:10000,settledRounds:1440}).GEM.required,1440);
  assert.equal(policy({...rule,thresholdUsdc:"0.01"}).GEM.threshold,10000n);
  assert.equal(policy({...rule,thresholdUsdc:"1.000001"}).GEM.threshold,1000001n);
  for(const invalid of [null,{}, {...rule,waitSeconds:1},{...rule,settledRounds:1441}])
    assert.throws(()=>policy(invalid));
  for(const n of [0,-1,1.5,null,Infinity,NaN]) for (const key of Object.keys(rule))
    assert.throws(()=>policy({...rule,[key]:n}));
  for(const n of ["0.009999","1.2345678","10000.000001",10001,"0x10","1e3"," 1"])
    assert.throws(()=>policy({...rule,thresholdUsdc:n}));
  assert.throws(()=>policy({...rule,settledRounds:"1"}));
});
test("mismatched, absent or invalid on-chain state never authorizes any purchase",()=>{
  const s=state(100000000n,100000000n);
  for (const change of [{opening:null},{opening:s.mine},{purchaseStatus:null},{purchaseStatus:[]}])
    assert.throws(()=>purchaseSchedule({...s,...change}));
  for (const [i,n] of [[0,1n],[1,31n],[2,-1n],[3,6n],[4,12n],[5,10]]) {
    const purchaseStatus=[...s.purchaseStatus];
    purchaseStatus[i]=n;
    assert.throws(()=>purchaseSchedule({...s,purchaseStatus}));
  }
});
