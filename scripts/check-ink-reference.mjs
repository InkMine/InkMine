// Explicit, read-only diagnostics. No .env, key stores, signing or transaction methods.
import {setDefaultResultOrder} from "node:dns";
import {lstatSync,readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {createInkPrelaunchProbe,createInkReferenceClient,prelaunchBudgets} from "./ink-reference.mjs";
import {openInkReadView,quoteInkBudgets,reviewInkQuotes} from "./ink-quotes.mjs";
import {publicDeployment,readSchedule} from "./ink-upkeep.mjs";
import {purchaseSchedule} from "./purchase-window.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const clock=()=>Math.floor(Date.now()/1000);
const tokens={miner:"HKT",motherlode:"HKT",prize:"QUOTRON",buyback:"GEM"};
const base={readOnly:true,executable:false,productionApproved:false};
const failed=(code,details={})=>({...base,...details,status:"failed",code});
const template={sourceId:"provider-test",endpoint:"https://quotes.example.invalid/ink",
  publicKey:"<44-byte Ed25519 SPKI DER in standard Base64>",independenceReviewed:false};

function referenceError(error) {
  // Do not relay arbitrary remote response bodies or URLs to operator logs.
  switch (error?.message) {
    case "Invalid reference signature": return "SIGNATURE_INVALID";
    case "Wrong request or replayed reference": return "REQUEST_MISMATCH";
    case "Expired or invalid reference time":
    case "Invalid or stale snapshot": return "STALE";
    case "Invalid order or reference amount":
    case "Incomplete reference": return "OUTPUTS_INVALID";
    case "Invalid HTTPS reference response":
    case "Reference too large":
    case "Expected a compact signed envelope": return "ENVELOPE_INVALID";
    default: return "SOURCE_UNAVAILABLE_OR_INVALID";
  }
}

async function observedSnapshot(view,d) {
  const state=await readSchedule(view,d);
  const schedule=purchaseSchedule(state);
  const amounts={...state.amounts};
  if (state.processing || state.paused || state.purchasesPaused || state.retired) return null;
  if (state.allocating) amounts.miner=amounts.motherlode=0n;
  if (!schedule.GEM.eligible) amounts.buyback=0n;
  if (!schedule.QUOTRON.eligible) amounts.prize=0n;
  return {mode:"observed",...state,amounts};
}

// "paths" has no provider. "prelaunch" uses a separate test domain and fixed
// amounts. Only "observed" may query the production protocol and live budgets.
export async function checkInkReference({mode,operator,deployment,read,fetchImpl,now=clock}={}) {
  const live=mode==="observed";
  if (!["paths","prelaunch","observed"].includes(mode) ||
      (mode==="paths" && operator!==undefined) || live!==(deployment!==undefined))
    return failed("INVALID_MODE");
  let get,d;
  try {
    if (live) d=publicDeployment(deployment);
    if (mode!=="paths") get=(live?createInkReferenceClient:createInkPrelaunchProbe)(operator,{fetchImpl,now});
  } catch { return failed("INVALID_CONFIGURATION",{mode}); }

  let view,s;
  try {
    view=await openInkReadView({read,now});
    s=live ? await observedSnapshot(view,d) : {
      mode:"prelaunch",chainId:57073,...view.head,amounts:prelaunchBudgets,
      tokens:{HKT:net.hkt,QUOTRON:net.quotron,GEM:null}
    };
    if (s && Object.values(s.amounts).some(Boolean)) s.legs=await quoteInkBudgets(view,s,d?.market);
    await view.confirm();
  } catch { return failed("RPC_OR_DEPLOYMENT_INVALID",{mode}); }
  const info={...base,mode,chainId:57073,...view.head};
  if (!s?.legs) return {...info,status:"idle",code:s?"NO_ELIGIBLE_BUDGET":"PURCHASES_DEFERRED"};
  const active=Object.keys(tokens).filter(k=>s.amounts[k]>0n);
  const orders=active.map(name=>({
    name,token:tokens[name],inputUsdcRaw:String(s.amounts[name]),
    localOutRaw:s.legs[name]?.out?String(s.legs[name].out):null
  }));
  if (orders.some(row=>!row.localOutRaw)) return failed("LOCAL_QUOTE_UNAVAILABLE",{...info,orders});
  if (!get) return {...info,status:"paths-only",orders};

  let response;
  try { response=await get(live?{snapshot:s,deployment:d}:s); }
  catch(error) { return failed(referenceError(error),{...info,orders}); }

  try { await view.confirm(); }
  catch { return failed("BLOCK_CHANGED_OR_STALE",info); }
  const {observedAt,validUntil}=live?response[active[0]]:response;
  const at=now();
  if (!Number.isSafeInteger(at) || at<observedAt || at-observedAt>30 ||
      at-s.timestamp>20 || s.timestamp>at+3 || validUntil<=at+5) return failed("STALE",info);
  for (const row of orders) {
    const ref=live?response[row.name].out:BigInt(response.outputs[row.name]);
    const delta=BigInt(row.localOutRaw)-ref;
    const scaled=(delta<0n?-delta:delta)*10000n;
    row.referenceOutRaw=String(ref);
    // Round up for display. Check the exact integer ratio at the threshold.
    row.deviationBpsCeil=String((scaled+ref-1n)/ref);
    row.withinTolerance=scaled<=200n*ref;
  }
  const data={...info,observedAt,validUntil,orders};
  if (orders.some(row=>!row.withinTolerance)) return failed("DEVIATION",data);
  if (live) {
    const {decisions}=reviewInkQuotes(s,response,at);
    if (orders.some(row=>decisions[row.token].status!=="review")) return failed("BOUNDS_INCOMPATIBLE",data);
  }
  return {...data,status:"matched"};
}

function publicJson(file) {
  if (!/\.json$/i.test(file)) throw Error("Expected public JSON");
  const info=lstatSync(file);
  if (!info.isFile() || info.size>16384) throw Error("Invalid config");
  return JSON.parse(readFileSync(file,"utf8").replace(/^\uFEFF/,""));
}

async function cli(args) {
  const [flag,file,manifest]=args;
  if (!args.length || (flag==="--help" && args.length===1))
    return {...base,status:"offline",offline:["--template","--validate operator.json"],
      online:["--paths","--prelaunch operator.json","--observed operator.json deployment.json"]};
  if (flag==="--template" && args.length===1) return template;
  if (flag==="--validate" && args.length===2) {
    const policy=publicJson(file);
    const mode=policy.independenceReviewed===true?"observed":"prelaunch";
    (mode==="observed"?createInkReferenceClient:createInkPrelaunchProbe)(policy);
    return {...base,status:"config-only",mode};
  }
  if (!((flag==="--paths" && args.length===1) || (flag==="--prelaunch" && args.length===2) ||
    (flag==="--observed" && args.length===3))) return failed("INVALID_ARGUMENTS");
  setDefaultResultOrder("ipv4first");
  return checkInkReference({mode:flag.slice(2),operator:file && publicJson(file),deployment:manifest && publicJson(manifest)});
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const report=await cli(process.argv.slice(2)).catch(()=>failed("INVALID_CONFIGURATION"));
  console.log(JSON.stringify(report,null,2));
  if (report.status==="failed") process.exitCode=1;
  if (report.status==="idle") process.exitCode=2;
}
