import test from "node:test";
import assert from "node:assert/strict";
import {id, toBeHex} from "ethers";
import {collectPurchaseWindow,purchaseSchedule} from "../scripts/purchase-window.mjs";
import {rehearseKeeper} from "../scripts/keeper-rehearsal.mjs";

const addr=n=>toBeHex(n,20);
const now=1780000000;
const paidGem=id("BuybackExecuted(uint256,uint256)");
const paidPrize=id("QuotronBought(uint256,uint256)");
const readSell=id("pendingBuybackUsdc()").slice(0,10);
function state(buyback=960000n,prize=240000n,miner=0n) {
  const live={rate:0n,until:0n};
  return {mode:"observed",chainId:57073,timestamp:now,block:5000,hash:toBeHex(5000,32),mine:addr(1),
    adapter:addr(2),keeper:addr(3),amounts:{buyback,prize,miner,motherlode:0n},
    tokens:{HKT:"0xcf010BA185Fd6ee6027b141e2C32614D673f8258",GEM:addr(4),QUOTRON:"0xfe858a0Dd13DB45Cc11E89902B44e139865e2012"},
    upkeep:[BigInt(now),0n,0n,false,true,false],allocating:false,processing:false,autoDue:[0n,0n],
    live:{HKT:{...live},GEM:{...live},QUOTRON:{...live}},paused:false,retired:false,revealTimeout:60n,
    receiptPending:false,latestNonce:3,pendingNonce:3};
}

function history({age=600,spent,split=false,reorg=false,interval=1}={}) {
  const calls=[];
  const read=async(url,[[method,first,tag]])=>{
    calls.push({url,method,first,tag});
    if (method==="eth_getBlockByNumber") {
      const h=Number(first);
      return [{number:first,timestamp:now-(5000-h)*interval,hash:toBeHex(h===5000 && reorg?h+1:h,32)}];
    }
    if (method==="eth_call") {
      assert.equal(first.to,addr(1));
      assert.ok([readSell,id("pendingQuotronUsdc()").slice(0,10)].includes(first.data));
      return [toBeHex((5000-Number(tag))*interval<=age?(split && url.includes("qnd")?2:1):0,32)];
    }
    assert.equal(method,"eth_getLogs");
    assert.equal(first.address,addr(1));
    assert.ok([paidGem,paidPrize].includes(first.topics[0]));
    assert.ok(Number(first.toBlock)-Number(first.fromBlock)<500);
    const included=spent===first.topics[0] && Number(first.toBlock)===5000;
    return [included?[{}]:[]];
  };
  return {read,calls};
}
function decide(n,purchaseWindow,authenticated=true){
  const legs={},references={};
  for(const [name,token] of [["miner","HKT"],["prize","QUOTRON"],["buyback","GEM"]]){
    const input=n.amounts[name];
    legs[name]={input,out:input*5n};
    references[name]={...legs[name],chainId:57073,token:n.tokens[token],observedAt:now,validUntil:now+30,independent:true,authenticated};
  }
  return rehearseKeeper([n,structuredClone(n)],{now,purchaseWindow,snapshot:{...n,legs},references});
}
test("5 USDC threshold is inclusive for both assets. Empty budgets need no history",async()=>{
  const s=state(5000000n,6000000n);
  const {read,calls}=history();
  const w=await collectPurchaseWindow(s,read);
  assert.equal(calls.length,0);
  assert.equal(purchaseSchedule(s,w).GEM.reason,"amount");
  assert.deepEqual(decide(s,w).symbols.sort(),["GEM","QUOTRON"]);
  const below=state(4999999n,0n);
  assert.equal(purchaseSchedule(below).GEM.eligible,false);
  assert.equal(purchaseSchedule(below).QUOTRON.reason,"idle");
});
test("10/30 minute rules use oldest uninterrupted pending balance, including later top-ups",async()=>{
  for (const [age,symbols] of [[599,[]],[600,["GEM"]],[1799,["GEM"]],[1800,["GEM","QUOTRON"]]]) {
    const n=state(),{read,calls}=history({age});
    const w=await collectPurchaseWindow(n,read);
    const decision=decide(n,w);
    assert.deepEqual((decision.symbols||[]).sort(),symbols);
    assert.equal(decision.action,symbols.length?"reviewBounds":"deferBuys");
    assert.equal(new Set(calls.map(c=>c.url)).size,2);
    assert.equal(decision.executable,false);
  }
});
test("time check finds the cutoff across gaps and a successful buy restarts just that asset",async()=>{
  const n=state();
  for (const [spent,expected] of [[paidGem,"QUOTRON"],[paidPrize,"GEM"]]) {
    const w=await collectPurchaseWindow(n,history({age:1800,interval:2,spent}).read);
    assert.deepEqual(decide(n,w).symbols,[expected]);
  }
});
test("different forks, inconsistent history or an expired observation cannot accelerate purchases",async()=>{
  const n=state();
  for (const read of [history({age:1800,split:true}).read,history({age:1800,reorg:true}).read,async()=>{throw Error()}]){
    const w=await collectPurchaseWindow(n,read);
    assert.equal(decide(n,w).action,"deferBuys");
  }
  const w=await collectPurchaseWindow(n,history({age:1800}).read);
  assert.equal(decide({...n,block:n.block+1},w).action,"deferBuys");
  assert.equal(decide({...n,mine:addr(9)},w).action,"deferBuys");
  assert.equal(decide(n,w,false).action,"deferBuys");
});
test("HKT proceeds independently unless a still-live early GEM bound could also spend",()=>{
  const n=state(960000n,240000n,240000n);
  assert.deepEqual(decide(n).symbols,["HKT"]);
  n.live.GEM={rate:5000000n,until:BigInt(now+5)};
  const wait=decide(n);
  assert.equal(wait.action,"deferBuys");
  assert.deepEqual(wait.review.unreviewedLive,["GEM"]);
  n.live.GEM.until=BigInt(now-1);
  assert.deepEqual(decide(n).symbols,["HKT"]);
});
