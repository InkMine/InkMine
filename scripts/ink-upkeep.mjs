// Public reads and proposed scheduling only. No wallet, signer, transaction encoding or submission.
import {lstatSync,readFileSync} from "node:fs";
import {setDefaultResultOrder} from "node:dns";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual as same} from "node:util";
import {ZeroAddress,ZeroHash,getAddress,isHexString} from "ethers";
import {observeInkMine,openInkReadView,quoteInkBudgets} from "./ink-quotes.mjs";
import {rehearseKeeper} from "./keeper-rehearsal.mjs";
import {collectPurchaseWindow} from "./purchase-window.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const requireThat=(ok,message)=>{if (!ok) throw Error(message);};
const clock=()=>Math.floor(Date.now()/1000);
const contracts=["mine","autoMiner","adapter","vault","gem"];

export function publicDeployment(d) {
  const keys=(object,allowed)=>object && Object.keys(object).every(k=>allowed.includes(k));
  requireThat(d?.chainId===57073 && keys(d,["chainId","keeper",...contracts,"hashes","market"]) &&
    keys(d.hashes,contracts),"Expected an Ink public keeper manifest");
  const addresses=Object.fromEntries([...contracts,"keeper"].map(k=>[k,getAddress(d[k])]));
  const all=[...Object.values(addresses),net.hkt,net.quotron,net.usdc].map(a=>getAddress(a));
  requireThat(new Set(all).size===all.length && !all.includes(ZeroAddress),"Unexpected public addresses");
  requireThat(contracts.every(k=>isHexString(d.hashes[k],32) && d.hashes[k]!==ZeroHash),
    "Expected five reviewed runtime hashes");
  let market;
  if (d.market!=null) {
    const {launchId,poolId}=d.market;
    requireThat(keys(d.market,["launchId","poolId"]) && ["string","bigint"].includes(typeof launchId) &&
      /^[1-9][0-9]{0,77}$/.test(String(launchId)) && BigInt(launchId)<(1n<<256n) &&
      isHexString(poolId,32) && poolId!==ZeroHash,"Invalid public market");
    market={launchId:BigInt(launchId),poolId};
  }
  return {...addresses,hashes:{...d.hashes},market};
}

export async function readSchedule(view,d) {
  const {mine,autoMiner}=d;
  const getter=(name,type="uint256",target=mine)=>[target,name+"() view returns("+type+")"];
  const flags=["paused","retired","roundOpen","jackpotDrawOpen","settling","refunding","hktAllocationPending"];
  const [state,bindings,queues,window]=await Promise.all([
    observeInkMine(view,d),
    view.calls([getter("autoMiner","address"),getter("mine","address",autoMiner),getter("usdc","address",autoMiner),
      getter("owner","address"),getter("protocolFeeRecipient","address"),getter("roundBlocks"),getter("revealTimeout")]),
    view.calls(flags.map(name=>getter(name,"bool"))),
    view.calls([getter("due","uint256,uint256",autoMiner),getter("currentWindow","uint256,uint256,uint256"),
      getter("roundId"),getter("endBlock"),getter("jackpotFillEpoch"),getter("drawClosesAt")]),
    view.code({[autoMiner]:d.hashes.autoMiner})
  ]);
  const [[auto],[source],[usdc],[owner],[fees],[duration],[revealTimeout]]=bindings;
  requireThat(auto===autoMiner && source===mine && usdc===getAddress(net.usdc),"AutoMiner bindings disagree");
  requireThat(duration===60n && revealTimeout===256n && new Set([owner,fees,state.keeper,ZeroAddress]).size===4,
    "Unexpected mainnet roles or timing");
  const [[paused],[retired],[open],[drawing],[settling],[refunding],[allocating]]=queues;
  const [[id,deadline],[windowId,closesAt],[roundId],[endBlock],[epoch],[drawClosesAt]]=window;
  const [at,round,draw,processing,buys,distributing]=state.upkeep;
  requireThat(open===Boolean(round) && drawing===Boolean(draw) && distributing===allocating &&
    processing===(settling || refunding) && !(settling && refunding) && !(processing && !open) &&
    !(retired && (open || drawing)) && buys===Object.values(state.amounts).some(Boolean),"Inconsistent upkeep flags");
  requireThat((!id && !deadline) || (id>0n && !paused && !retired && !processing && deadline>at &&
    windowId===id && closesAt===deadline && (!open || endBlock>BigInt(view.head.block))),"Invalid AutoMiner window");
  // Query only active mappings. Closed rounds keep their historical beacon numbers.
  const check=[];
  if (open) {
    requireThat(windowId===roundId && roundId>0n,"Wrong open round");
    check.push(["roundBeacon",roundId,round,closesAt]);
  }
  if (drawing) check.push(["drawBeacon",epoch,draw,drawClosesAt]);
  if (check.length) {
    const values=await view.calls(check.map(([name,key])=>[mine,name+"(uint256) view returns(uint64)",key]));
    requireThat(check.every(([,key,value,close],i)=>key>0n && values[i][0]===value &&
      close>=1692803367n && (close-1692803367n)/3n+4n===value),"Incorrect active beacon");
  }
  return {chainId:57073,...view.head,...state,autoMiner,owner,fees,paused,retired,revealTimeout,
    autoDue:[id,deadline],settling,refunding,windowId,closesAt,roundId,endBlock,epoch,drawClosesAt};
}

async function reconcile(view,state,journal) {
  const [pinnedNonce,latestNonce,pendingNonce]=(await view.nonces(state.keeper)).map(value=>{
    requireThat(typeof value==="string" && /^0x(0|[1-9a-f][0-9a-f]*)$/i.test(value) &&
      Number.isSafeInteger(Number(value)),"Invalid public nonce");
    return Number(value);
  });
  // No RPC nonce proves the absence of a timed-out submission. Only the caller's
  // trusted reconciler can clear this gate, never the deployment manifest.
  const clear=journal?.chainId===57073 && journal.keeper===state.keeper && journal.receiptPending===false &&
    journal.nextNonce===pinnedNonce && pinnedNonce===latestNonce && latestNonce===pendingNonce;
  return {...state,pinnedNonce,latestNonce,pendingNonce,receiptPending:!clear};
}

export async function collectInkUpkeep({deployment,journal,proofReady,references,purchaseWindow,read,now=clock}={}) {
  const d=publicDeployment(deployment);
  const view=await openInkReadView({read,now});
  const states=await Promise.all(view.nodes.map(node=>readSchedule(node,d)));
  requireThat(same(...states),"RPC state disagreement");
  const observe=()=>Promise.all(view.nodes.map((node,i)=>reconcile(node,states[i],journal)));
  let observations=await observe();
  const decide=snapshot=>rehearseKeeper(observations,{now:now(),proofReady,references,purchaseWindow,snapshot});
  const preliminary=decide();
  let snapshot;
  // Quote only the buy queue. Neither a pending receipt nor an outstanding
  // settlement should wait for a market read.
  if (preliminary.action==="deferBuys" && states[0].upkeep[4]) {
    const observed={mode:"observed",...states[0]};
    const [legs,window]=await Promise.all([
      quoteInkBudgets(view,observed,d.market),
      purchaseWindow===undefined ? collectPurchaseWindow(observed,read) : purchaseWindow
    ]);
    snapshot={...observed,legs};
    purchaseWindow=window;
    const final=await observe();
    requireThat(same(observations,final),"Keeper nonce or receipt changed during price reads");
    observations=final;
  }
  await view.confirm();
  const decision=decide(snapshot);
  return {readOnly:true,executable:false,observations,snapshot,purchaseWindow,decision};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const args=process.argv.slice(2);
    requireThat(args.length===2 && args[0]==="--input" && /\.json$/i.test(args[1]),"Expected a public JSON manifest");
    const file=lstatSync(args[1]);
    requireThat(file.isFile() && file.size<=16384,"Expected a small public manifest");
    const deployment=JSON.parse(readFileSync(args[1],"utf8").replace(/^\uFEFF/,""));
    setDefaultResultOrder("ipv4first");
    // CLI input never establishes the status of a signing service's receipt journal.
    const result=await collectInkUpkeep({deployment});
    console.log(JSON.stringify(result,(_,value)=>typeof value==="bigint"?String(value):value,2));
    if (result.decision.action==="hold") process.exitCode=2;
  } catch {
    console.error(JSON.stringify({readOnly:true,executable:false,action:"hold",
      reason:"Observation failed. Check --input <public-manifest.json>, deployed bindings and RPC agreement."}));
    process.exitCode=1;
  }
}
