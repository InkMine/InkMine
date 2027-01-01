// Isolated host API. No CLI, key access, RPC transport, approval policy or broadcast implementation.
// The host owns one durable journal per Keeper and must supply trusted local adapters.
import {isAbsolute} from "node:path";
import {isDeepStrictEqual} from "node:util";
import {id,isHexString} from "ethers";
import {createInkSigner,KeeperFeeError} from "./ink-signer.mjs";
import {reconcileKeeperJournal} from "./keeper-journal.mjs";
import {openInkReadView} from "./ink-quotes.mjs";

const actions=new Set(["processSettlement","voidRound","voidJackpotDraw","autoRun","resolve","resolveJackpot"]);
const hold=reason=>Object.freeze({status:"hold",reason});
const ensure=ok=>{if (!ok) throw Error("Keeper execution check failed");};

function digest(review) {
  const {approvalDigest,...intent}=review;
  ensure(actions.has(intent.action) && intent.chainId===57073 && intent.valueWei==="0" &&
    isHexString(approvalDigest,32) && approvalDigest===id("InkMine/keeper-approval/v1\n"+JSON.stringify(intent)));
  return approvalDigest;
}

// A timeout never retries, cancels a reservation or assumes a handoff did not reach its recipient.
async function withinDeadline(now,review,invoke) {
  const end=Math.min(review.observedAt+21,review.validUntil-5);
  const seconds=end-now();
  ensure(Number.isSafeInteger(seconds) && seconds>0 && seconds<=21);
  let timer;
  try {
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Expired")),seconds*1000);});
    const result=await Promise.race([invoke(),timeout]);
    ensure(now()<end);
    return result;
  } finally {clearTimeout(timer);}
}

export function createInkExecution(policy,{
  directory,read,now=()=>Math.floor(Date.now()/1000),approve,signTransaction,submit
}={}) {
  ensure(typeof directory==="string" && isAbsolute(directory) && typeof read==="function" && typeof now==="function");
  const callbacks=[approve,signTransaction,submit];
  ensure(callbacks.every(fn=>fn===undefined || typeof fn==="function"));
  const configured=callbacks.every(Boolean);
  ensure(!configured || new Set(callbacks).size===3);
  const local=structuredClone(policy);
  // Validate the policy before touching the journal. No caller-supplied signer instance is accepted.
  const verifier=createInkSigner(local,{read,now});
  const keeper=local.deployment.keeper;
  const checkpoint=()=>reconcileKeeperJournal({directory,keeper,read,now});
  let busy=false;

  async function reconcile() {
    if (busy) return {receiptPending:true,reason:"BUSY"};
    busy=true;
    try {return await checkpoint();}
    finally {busy=false;}
  }

  async function execute(candidate) {
    if (busy) return hold("BUSY");
    busy=true;
    let reason="INVALID_REQUEST";
    try {
      const request=structuredClone(candidate);
      reason="JOURNAL_UNRESOLVED";
      const journal=await checkpoint();
      if (journal.receiptPending!==false) return hold(reason);
      // Never accept a receipt assertion or nonce from the candidate as authority.
      if (Object.hasOwn(request,"journal") && !isDeepStrictEqual(request.journal,journal))
        return hold("JOURNAL_MISMATCH");
      request.journal=journal;
      reason="SIMULATION_REJECTED";
      const signer=createInkSigner(local,{directory,read,now,signTransaction:configured?
        (tx,review)=>withinDeadline(now,review,()=>signTransaction(tx,review)):undefined});
      const review=await signer.simulate(request);
      const expected=digest(review);
      if (!configured) return Object.freeze({status:"simulated",review});

      reason="APPROVAL_UNAVAILABLE";
      const approved=await withinDeadline(now,review,()=>approve(review));
      if (approved!==expected) return Object.freeze({status:"declined"});
      reason="RECHECK_REJECTED";
      // Reconcile and repeat both pinned simulations after the independent approval.
      ensure(digest(await signer.simulate(request))===approved);
      reason="SIGNING_UNCERTAIN";
      const signed=await signer.sign(request,approved);
      ensure(digest(signed.review)===approved);
      reason="HANDOFF_BLOCKED";
      // Signing has already reserved the nonce and bound the public hash. A
      // read-only verifier without reservation authority rechecks the exact
      // approved block, calldata and nonces before releasing any bytes.
      ensure(digest(await verifier.simulate(request))===approved);
      const view=await openInkReadView({read,now});
      const {head}=view;
      ensure(head.block>=review.block && head.timestamp>=review.observedAt);
      if (head.block===review.block) {
        ensure(head.hash===review.blockHash && head.timestamp===review.observedAt);
      } else {
        // A newer head can only veto the already-approved call. Verify the
        // same queues and roles against that head, with the updated clock.
        const current=structuredClone(request);
        for (const row of current.observations) {
          Object.assign(row,head);
          row.upkeep[0]=BigInt(head.timestamp);
        }
        const check=await verifier.simulate(current);
        ensure(check.action===review.action && check.unsignedHash===review.unsignedHash);
      }
      await view.confirm();
      reason="SUBMISSION_UNCERTAIN";
      const {txHash}=signed;
      const metadata=Object.freeze({txHash,review});
      const result=await withinDeadline(now,review,()=>submit(signed.takeSignedTransaction(),metadata));
      ensure(result===txHash);
      // Only subsequent dual-node reconciliation may advance this nonce.
      return Object.freeze({status:"pending",txHash});
    } catch (error) {
      // Only failures before reservation are retryable as fee holds.
      if (error instanceof KeeperFeeError &&
          ["SIMULATION_REJECTED","RECHECK_REJECTED","SIGNING_UNCERTAIN"].includes(reason)) return hold(error.message);
      // Never forward provider errors, adapter returns, signatures or raw bytes.
      return hold(reason);
    } finally {busy=false;}
  }
  return Object.freeze({execute,reconcile});
}
