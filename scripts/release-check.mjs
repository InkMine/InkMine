// One local decision report. No signing, no submission and no implicit access to local roles.
import {setDefaultResultOrder} from "node:dns";
import {pathToFileURL} from "node:url";
import {formatEther} from "ethers";
import {inspect} from "./check-ink.mjs";
import {gemScenario} from "./gem-review.mjs";
import {demoInput, deploymentPlan, loadArtifacts} from "./plan-ink.mjs";
import {previewSnapshot} from "./preview-ink.mjs";
import {funding} from "./ink-funding.mjs";
import {collectInkQuotes,reviewInkQuotes} from "./ink-quotes.mjs";

const checks={
  build(){
    const builds=loadArtifacts();
    const plan=deploymentPlan(demoInput(builds),builds);
    if(plan.status!=="BLOCKED" || plan.steps.length!==7) throw Error();
    return {synthetic:true,steps:plan.steps.length,planHash:plan.planHash,opensMine:false};
  },
  async market(){
    const report=await inspect();
    const preview=await previewSnapshot({preflight:async()=>report});
    const plan=gemScenario(report);
    return {block:preview.block,blockHash:preview.blockHash,time:preview.time,
      syntheticDevIssuer:true,reviewHash:plan.reviewHash,launchFeeEth:report.hookit.launchFeeETH,
      zeroSeed:{selected:true,quoteSeedRaw:plan.quoteSeedRaw,minQuoteSeedRaw:plan.minQuoteSeedRaw,
        hktApprovalRequired:plan.hktApprovalRequired,launchFeeStillRequired:true},
      selectedScenario:plan,previewTotalBps:report.hookit.previewMaxFeeBps,
      gemMarket:preview.gemStatus,runtimeRemaining:report.build.mainnetMine.runtimeRemaining};
  },
  async funding(){
    const {localRoles}=await import("./ink-accounts.mjs");
    const snapshot=await funding(localRoles());
    const roles=Object.fromEntries(Object.entries(snapshot.roles).map(([role,{coversExampleSeed,...summary}])=>[role,summary]));
    return {block:snapshot.block,blockHash:snapshot.blockHash,time:snapshot.time,status:snapshot.status,
      launchFeeWei:snapshot.launchFeeWei,roles,requiredHkt:"0",notes:"Zero-seed rehearsal. Check ETH gas and authority separately."};
  },
  async quotes(){
    const s=await collectInkQuotes();
    const review=reviewInkQuotes(s);
    const examples={};
    for (const k of ["miner","motherlode","prize"]) {
      if(!s.legs[k].out) throw Error();
      examples[k]={usdcRaw:String(s.amounts[k]),out:formatEther(s.legs[k].out)};
    }
    return {block:s.block,blockHash:s.hash,examples,decisions:review.decisions};
  }
};

export async function releaseCheck(includeAccounts=false, run=checks){
  const result={status:"BLOCKED",chainId:57073,readOnly:true,executable:false,checks:{},unavailable:[],
    outstanding:["Review Dev issuer, LP custody and lock terms, verify final metadata and fresh HKT quote","Verify control, backup and funding for each role",
      "Review production keeper, independent quotes, monitoring and recovery",
      "Reconcile issued GEM, deployed code, vault and pool. Verify actual sell depth before opening",
      "Verify production frontend and independent review","Obtain separate approval for issuance and mining"]};
  // Each section is independently timestamped. Never mix the amounts as one signing snapshot.
  for (const name of ["build","market","funding","quotes"]) {
    if (name==="funding" && !includeAccounts) continue;
    try { result.checks[name]=await run[name](); }
    catch { result.unavailable.push(name); }
  }
  return result;
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const args=process.argv.slice(2);
  if (args.length>1 || args.length===1 && args[0]!=="--accounts") {
    console.error("Usage: node scripts/release-check.mjs [--accounts]");
    process.exitCode=1;
  } else {
    setDefaultResultOrder("ipv4first");
    const report=await releaseCheck(args.length===1);
    console.log(JSON.stringify(report,null,2));
    process.exitCode=report.unavailable.length ? 1 : 2;
  }
}
