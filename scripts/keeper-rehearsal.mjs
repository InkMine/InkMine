// Pure, offline schedule review. No signer, provider, transaction construction or submission.
import {isDeepStrictEqual as same} from "node:util";
import {pathToFileURL} from "node:url";
import {isAddress, isHexString, ZeroAddress, ZeroHash} from "ethers";
import {beaconTime} from "../frontend/quicknet.mjs";
import {purchaseSchedule} from "./purchase-window.mjs";
import {reviewInkQuotes} from "./ink-quotes.mjs";

const integer = n => Number.isSafeInteger(n) && n >= 0;
const uint = n => typeof n === "bigint" && n >= 0n && n < (1n << 256n);
const small = n => uint(n) && integer(Number(n));
const bool = b => typeof b === "boolean";
const report = (action, reason, detail={}) => ({readOnly:true, executable:false, action, reason, ...detail});
const halt = reason => report("hold", reason);
const defer = (reason, detail) => report("deferBuys", reason, detail);

function reviewBuys(node, snapshot, references, now) {
  const {timestamp, amounts, live, upkeep:[,,,processing,buys,allocating]} = node;
  if (!buys) return report("executeBuys", "Continue existing HKT allocation only");
  // executeBuys can touch other routes even during an existing HKT allocation.
  if (snapshot?.mode !== "observed" || snapshot.processing !== processing || snapshot.allocating !== allocating ||
      ["chainId","block","hash","timestamp","mine","keeper","adapter","amounts","live","tokens","opening","purchaseStatus"].some(
        key => !same(node[key],snapshot[key]))) return defer("Missing or mismatched observed quote");
  if (["HKT","QUOTRON","GEM"].some(k => !uint(live?.[k]?.rate) || !uint(live[k].until)) ||
      !Object.values(amounts).some(n => n > 0n)) return defer("Unknown swap bounds or budgets");
  const schedule = purchaseSchedule(node);
  const review = reviewInkQuotes(snapshot,references,now);
  review.schedule = schedule;
  for (const [symbol,rule] of Object.entries(review.schedule)) {
    if (rule.eligible || rule.reason==="idle") continue;
    // Verified hard gates prevent an under-threshold route from spending.
    // A route that has become eligible still needs its current bound reviewed.
    review.decisions[symbol] = {status:"defer",reason:rule.reason};
    review.unreviewedLive=review.unreviewedLive.filter(k=>k!==symbol);
  }
  if (review.unreviewedLive.length) return defer("Unreviewed active bounds", {review});
  const reviewed = Object.entries(review.decisions).filter(([,d])=>d.status === "review");
  const refresh = reviewed.filter(([symbol,d])=>{
    const bound = live[symbol];
    return bound.rate < d.minimumPerUsdc || bound.until <= BigInt(Math.max(now,timestamp)+5) ||
      bound.until > BigInt(d.validUntil);
  });
  if (refresh.length) return report("reviewBounds","Recheck limits before any combined purchase",
    {symbols:refresh.map(([s])=>s),review});
  if (!reviewed.length && !allocating) return defer("No protected route", {review});
  return report("executeBuys", "Review current protected routes and pending allocation", {review});
}

// Both observations must contain the same normalized public data pinned to one block.
// proofReady only models the caller's independent proof check. No proof is fetched here.
export function rehearseKeeper(observations, {
  now=Math.floor(Date.now()/1000), proofReady=[], snapshot, references
}={}) {
  if (!Array.isArray(observations) || observations.length !== 2 || !observations[0] ||
      observations[0] === observations[1] || !same(...observations)) return halt("Two agreeing RPC observations required");
  const [n] = observations;
  if (n.chainId !== 57073 || !integer(n.block) || !n.block || !isHexString(n.hash,32) || n.hash === ZeroHash ||
      !integer(now) || !integer(n.timestamp) || !n.timestamp || now-n.timestamp > 20 || n.timestamp-now > 3 ||
      [n.mine,n.adapter,n.keeper].some(v=>!isAddress(v) || v === ZeroAddress) ||
      new Set([n.mine,n.adapter,n.keeper].map(a=>a.toLowerCase())).size !== 3) return halt("Invalid deployment or stale head");
  if (n.receiptPending !== false || !integer(n.latestNonce) || n.pendingNonce !== n.latestNonce)
    return halt("Unresolved receipt or nonce");
  if (!Array.isArray(n.upkeep) || n.upkeep.length !== 6 || !small(n.revealTimeout) || !n.revealTimeout ||
      !bool(n.paused) || !bool(n.retired)) return halt("Invalid public state");
  const [at,round,draw,processing,buys,allocating] = n.upkeep;
  const timeout = Number(n.revealTimeout);
  if (at !== BigInt(n.timestamp) || ![processing,buys,allocating].every(bool) ||
      ![round,draw].every(b=>small(b) && (!b || integer(beaconTime(b)+timeout))) ||
      (processing && !round)) return halt("Invalid upkeep");
  // One action per observation. Settlement can change every other queue.
  if (processing) return report("processSettlement","Continue settlement or refund before new work");
  if (n.retired) return halt("Retired deployment");
  const waiting = [];
  for (const [beacon,resolve,expire] of [[round,"resolve","voidRound"],[draw,"resolveJackpot","voidJackpotDraw"]]) {
    if (!beacon) continue;
    const due = beaconTime(beacon);
    const timing = {beacon:Number(beacon),due,expiresAt:due+timeout};
    if (n.timestamp > timing.expiresAt) return report(expire,"Reveal period elapsed",timing);
    if (n.timestamp < due) continue;
    if (Array.isArray(proofReady) && proofReady.includes(timing.beacon)) return report(resolve,"Proof marked ready",timing);
    waiting.push(timing);
  }
  if (!n.paused) {
    if (!Array.isArray(n.autoDue) || n.autoDue.length !== 2 || !n.autoDue.every(small) ||
        Boolean(n.autoDue[0]) !== Boolean(n.autoDue[1])) return halt("Unknown AutoMiner queue");
    const [id,deadline] = n.autoDue;
    if (id && deadline > at && (!round || n.timestamp < beaconTime(round)))
      return report("autoRun","AutoMiner batch due",{id:Number(id),limit:3,waiting});
  }
  if (n.purchasesPaused && (buys || allocating)) {
    return allocating ? report("executeBuys","Distribute purchased HKT only while swaps are paused",{waiting}) :
      defer("Purchases paused by Owner",{waiting});
  }
  if (buys || allocating) {
    if (!same(Object.keys(n.amounts ?? {}).sort(),["buyback","miner","motherlode","prize"]) ||
        !Object.values(n.amounts).every(uint) || buys !== Object.values(n.amounts).some(Boolean))
      return defer("Inconsistent pending budgets",{waiting});
    try { return {...reviewBuys(n,snapshot,references,now),waiting}; }
    catch { return defer("Invalid quote input",{waiting}); }
  }
  if (waiting.length) return report("awaitProof","Waiting for exact Quicknet beacon",{waiting});
  return report("idle",round || draw ? "Beacon not due" : n.paused ? "Maintenance" : "No work in upkeep");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Synthetic values entirely local to this example. No production configuration.
  const beacon = 40000000n;
  const due = beaconTime(beacon);
  const cases = [
    ["empty",due,0n,false,false], ["settlement",due,beacon,true,true],
    ["missing proof",due,beacon,false,false], ["timeout",due+61,beacon,false,true]
  ];
  console.log(JSON.stringify({fixture:true,results:cases.map(([name,now,round,processing,paused])=>{
    const state = {chainId:57073,block:1,hash:"0x"+"12".repeat(32),timestamp:now,
      mine:"0x"+"11".repeat(20),adapter:"0x"+"22".repeat(20),keeper:"0x"+"33".repeat(20),
      paused,retired:false,revealTimeout:60n,upkeep:[BigInt(now),round,0n,processing,false,false],
      autoDue:[0n,0n],receiptPending:false,latestNonce:0,pendingNonce:0};
    return {name,...rehearseKeeper([state,structuredClone(state)],{now})};
  })},null,2));
}
