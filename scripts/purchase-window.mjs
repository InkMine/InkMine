// Off-chain scheduling proposal. Eligibility never overrides quote protection.
// The clock starts when a budget first remains non-zero, not at the latest top-up.
import {readFileSync} from "node:fs";
import {isDeepStrictEqual as same} from "node:util";
import {id, isAddress, isHexString, toQuantity, ZeroAddress, ZeroHash} from "ethers";
import {readWithRetry, rpc} from "./check-ink.mjs";

const config=name=>JSON.parse(readFileSync(new URL("../config/"+name,import.meta.url)));
const network=config("networks.json").inkMainnet;
const policy=config("buy-policy.json");
const routes={
  GEM:{amount:"buyback",getter:"pendingBuybackUsdc()",spent:"BuybackExecuted(uint256,uint256)"},
  QUOTRON:{amount:"prize",getter:"pendingQuotronUsdc()",spent:"QuotronBought(uint256,uint256)"}
};
const valid=(ok)=>{ if(!ok) throw Error("Invalid purchase history"); };
const positive=n=>Number.isSafeInteger(n) && n>0;
valid(policy.mode==="rehearsal");
for(const key in routes) {
  const {thresholdUsdc,waitSeconds}=policy[key];
  valid(positive(thresholdUsdc) && thresholdUsdc<=10000 && positive(waitSeconds) && waitSeconds<=3600);
  routes[key].threshold=BigInt(thresholdUsdc)*1_000_000n;
  routes[key].wait=waitSeconds;
}

function identity(s) {
  valid(s.chainId===57073 && isAddress(s.mine) && s.mine!==ZeroAddress && positive(s.block) &&
    isHexString(s.hash,32) && s.hash!==ZeroHash && positive(s.timestamp));
  return {chainId:s.chainId,mine:s.mine,block:s.block,hash:s.hash,timestamp:s.timestamp};
}

// Optional time evidence is specific to the mine, budget, block and chain.
// An unavailable history never blocks a budget that already reached the threshold.
export function purchaseSchedule(state,window) {
  const anchor=identity(state);
  const results={};
  for(const [token,{amount,threshold,wait}] of Object.entries(routes)) {
    const pending=state.amounts[amount];
    valid(typeof pending==="bigint" && pending>=0n);
    const e=window?.evidence?.[token];
    const aged=same(anchor,window?.anchor) && e?.pending===String(pending) && e.continuous===true &&
      positive(e.block) && e.block<anchor.block && positive(e.timestamp) && e.timestamp<=anchor.timestamp-wait;
    const reason=!pending?"idle":pending>=threshold?"amount":aged?"time":e?.available && same(anchor,window?.anchor)?"accumulating":"history unavailable";
    results[token]={eligible:reason==="amount" || reason==="time",reason,
      pendingRaw:String(pending),thresholdRaw:String(threshold),waitSeconds:wait};
  }
  return results;
}

// A positive balance at the cutoff and no successful purchase since proves the
// budget has remained outstanding. Both operations consume the entire balance.
// Failed attempts and further contributions do not reset this condition.
export async function collectPurchaseWindow(snapshot, read=rpc) {
  const anchor=identity(snapshot);
  valid(snapshot.mode==="observed" && network.enabled===false && network.chainId===57073);
  const endpoints=[network.rpcUrl,network.rpcUrlSecondary];
  const evidence={};
  const tag=toQuantity(anchor.block);
  async function both(calls) {
    const [a,b]=await Promise.all(endpoints.map(url=>readWithRetry(read,url,calls)));
    valid(a.length===calls.length && b.length===calls.length);
    return [a,b];
  }
  async function header(height) {
    const [[a],[b]]=await both([["eth_getBlockByNumber",toQuantity(height),false]]);
    valid(a.hash===b.hash && isHexString(a.hash,32) && a.hash!==ZeroHash &&
      Number(a.number)===height && Number(b.number)===height &&
      positive(Number(a.timestamp)) && Number(a.timestamp)===Number(b.timestamp));
    return {block:height,hash:a.hash,timestamp:Number(a.timestamp)};
  }
  async function cutoff(wait) {
    // Ink normally advances one block per second. Locate the last block
    // at or before the deadline even when timestamps have gaps.
    const end=anchor.timestamp-wait;
    let lo=await header(Math.max(1,anchor.block-wait));
    valid(lo.timestamp<=end);
    let hi=anchor.block;
    while (lo.timestamp<end && hi-lo.block>1) {
      const mid=await header(Math.floor((lo.block+hi)/2));
      if(mid.timestamp>end) hi=mid.block;
      else lo=mid;
    }
    return lo;
  }
  async function observe(token,{amount,threshold,wait,getter,spent}) {
    const pending=snapshot.amounts[amount];
    if(!pending || pending>=threshold) return;
    const at=await cutoff(wait);
    const [[a],[b]]=await both([["eth_call",{to:anchor.mine,data:id(getter).slice(0,10)},toQuantity(at.block)]]);
    valid(a===b && isHexString(a,32));
    let continuous=BigInt(a)>0n && BigInt(a)<=pending;
    // Ask for only this mine's successful purchases, with bounded log ranges.
    for(let from=at.block+1;continuous && from<=anchor.block;from+=500) {
      const to=Math.min(from+499,anchor.block);
      const [[left],[right]]=await both([["eth_getLogs",{
        address:anchor.mine,fromBlock:toQuantity(from),toBlock:toQuantity(to),topics:[id(spent)]
      }]]);
      valid(Array.isArray(left) && Array.isArray(right) && left.length===right.length);
      continuous=left.length===0;
    }
    evidence[token]={...at,pending:String(pending),continuous,available:true};
  }
  await Promise.all(Object.entries(routes).map(async ([token,route])=>{
    try { await observe(token,route); }
    catch { evidence[token]={available:false}; }
  }));
  if(Object.keys(evidence).length) {
    try {
      const head=await header(Number(tag));
      valid(head.hash===anchor.hash && head.timestamp===anchor.timestamp);
    } catch { return {anchor,evidence:{}}; }
  }
  return {anchor,evidence};
}
