// One local operator cycle. No transaction submission, secret lookup or implicit notification.
import {collectInkUpkeep} from "./ink-upkeep.mjs";
import {createInkReferenceClient} from "./ink-reference.mjs";
import {evaluateInkAlerts,sendInkAlerts} from "./ink-alerts.mjs";

const methods=new Set(["processSettlement","voidRound","voidJackpotDraw","autoRun","resolve","resolveJackpot"]);

// journal must be the trusted output of reconcileKeeperJournal. Do not read it from the public manifest.
// signer is a local createInkSigner instance. Only its simulate method is ever used here.
export async function observeKeeperCycle({
  deployment,journal,referencePolicy,probe,previousState=null,alertOptions,notification,proof,
  signer,fees,now=()=>Math.floor(Date.now()/1000),read,fetchReference
}={}) {
  let sample,review,request;
  const receipt=journal?.receiptPending===false ? (journal.last?"confirmed":"none") :
    journal?.reason==="Failed receipt requires operator review"?"failed":"unknown";
  // Construct only if a quote is needed. A bad provider configuration must not prevent refunds.
  const getReferences=ctx=>createInkReferenceClient(referencePolicy,{now,fetchImpl:fetchReference})(ctx);
  try {
    sample=await collectInkUpkeep({deployment,journal,getReferences,proofReady:proof?[proof.beacon]:[],read,now});
  } catch {
    // Untrusted RPC diagnostics, URLs and webhook bodies must never enter alerts.
    sample={readOnly:true,executable:false,decision:{action:"hold",reason:"No verified observation"}};
  }
  const action=sample.decision.action;
  if (methods.has(action) && signer && fees) {
    const {gasLimit,maxFeePerGas,maxPriorityFeePerGas,validUntil}=fees;
    const candidate={observations:sample.observations,journal,gasLimit,maxFeePerGas,maxPriorityFeePerGas,validUntil};
    if (action==="resolve" || action==="resolveJackpot") candidate.proof=proof;
    try {
      if (sample.balanceWei<gasLimit*maxFeePerGas) throw Error("Insufficient execution gas");
      review=await signer.simulate(candidate);
      request=candidate;
      sample.simulated=true;
    } catch { sample.simulated=false; }
  }
  const alerts=evaluateInkAlerts({...sample,probe,receipt},previousState,{...alertOptions,now:now()});
  const delivery=await sendInkAlerts(alerts.events,notification);
  // On delivery failure retain the previous checkpoint, so a continuing incident is retried.
  const checkpoint=delivery.status==="failed"?previousState:alerts.state;
  return {readOnly:true,executable:false,sample,review,request,alerts,delivery,checkpoint};
}
