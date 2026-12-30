import assert from "node:assert/strict";
import test from "node:test";
import {reserve, snapshot} from "../frontend/diagnostics.mjs";

test("surplus, exact backing and shortfall are different, including sub-display units", () => {
  assert.deepEqual(reserve(5n, 5n), {balance:5n, accounted:5n, surplus:0n, shortfall:0n});
  assert.equal(reserve(11n, 10n).surplus, 1n);
  assert.equal(reserve(0n, 3n).shortfall, 3n);
});

function fixture(overrides={}) {
  const reads = [];
  const d = {mine:"mine", gameToken:"gem", usdc:"usd", autoMiner:"auto", chainId:31337,
    rpcUrl:"private-provider", account:"private-wallet"};
  const values = {
    upkeep:[4000n, 0n, 0n, false, true, false], currentWindow:[4n,4050n],
    settlementCursor:7n, endBlock:100n, revealTimeout:256n, refunding:false,
    totalUsdcLiabilities:6n, rewardPool:60n, motherlodePot:10n, totalUnrefined:15n,
    totalStaked:10n, pendingSettlementGem:5n, reserved:2n, ...overrides
  };
  class Contract {
    constructor(address) {
      for (const [name,value] of Object.entries(values)) this[name] = async at=>{
        reads.push([address,name,at.blockTag]);return value;
      };
      this.balanceOf = async (who,at)=>{
        reads.push([address,"balanceOf",at.blockTag]);
        return address==="gem" ? 100n : who==="auto" ? 1n : 6n;
      };
    }
  }
  const rpc = {
    send:async name=>{assert.equal(name,"eth_chainId");return "0x7a69";},
    getBlock:async tag=>{assert.equal(tag,"latest");return {number:92,timestamp:4000};}
  };
  return {reads,d,run:()=>snapshot({Contract},rpc,d,[],()=>3999)};
}

test("report pins all reads to one block and excludes wallet, endpoint and stale cursor", async()=>{
  const {reads,run}=fixture();
  const report=await run();
  assert.equal(report.phase,"Idle");
  assert.equal(report.cursor,null);
  assert.equal(report.reserves.GEM.accounted,100n);
  assert.equal(report.reserves.USDC.shortfall,0n);
  assert.equal(report.reserves.autoUSDC.shortfall,1n);
  assert(reads.length>=15 && reads.every(([, ,block])=>block===92));
  assert.doesNotMatch(JSON.stringify(report,(_,v)=>typeof v==="bigint"?String(v):v),/private-|rpcUrl|account"/);
});

test("Burn reserve only covers funded USDC less paid rewards and is separate from mine USDC", async()=>{
  const {d,reads,run}=fixture({totalFundedUsdc:11n,totalClaimedUsdc:4n});
  d.burnPool="burn";
  const report=await run();
  assert.deepEqual(report.reserves.burnUSDC,reserve(6n,7n));
  assert.deepEqual(report.reserves.USDC,reserve(6n,6n));
  assert(reads.filter(([address])=>address==="burn").length===2);
  assert(reads.every(([, ,block])=>block===92));
  assert.equal((await fixture().run()).reserves.burnUSDC,undefined);
});

test("reports the proof window at an early block cutoff, and keeps pending settlement distinct",async()=>{
  const due=fixture({endBlock:92n,upkeep:[4000n,10n,0n,false,false,false]});
  assert.equal((await due.run()).phase,"Proof ready");
  const live=fixture({upkeep:[4000n,10n,0n,true,false,false],refunding:true});
  const r=await live.run();
  assert.equal(r.phase,"Refunding");
  assert.equal(r.cursor,7n);
  const mismatch=fixture();
  mismatch.d.chainId=1;
  await assert.rejects(mismatch.run(),/Network unavailable/);
  assert.equal(mismatch.reads.length,0);
});
