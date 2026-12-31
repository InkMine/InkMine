// Public reads and proposed scheduling only. No wallet, signer, transaction encoding or submission.
import {lstatSync,readFileSync} from "node:fs";
import {setDefaultResultOrder} from "node:dns";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual as same} from "node:util";
import {ZeroAddress,ZeroHash,getAddress,isHexString} from "ethers";
import {observeInkMine,openInkReadView,quoteInkBudgets} from "./ink-quotes.mjs";
import {rehearseKeeper} from "./keeper-rehearsal.mjs";
import {purchaseSchedule} from "./purchase-window.mjs";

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

async function readPurchases(view,state) {
  // The verified mine runtime pins this child via an immutable.
  const {opening}=state;
  requireThat(opening!==ZeroAddress && opening!==state.mine,"Unexpected opening contract");
  const [[parent],values]=await view.calls([[opening,"parent() view returns(address)"],
    [opening,"purchaseStatus() view returns(uint256,uint256,uint256,uint256,uint256,uint256)"]]);
  requireThat(parent===state.mine,"Wrong opening binding");
  return {opening,purchaseStatus:[...values]};
}

export async function readSchedule(view,d,{includePurchases=true}={}) {
  const {mine,autoMiner}=d;
  const getter=(name,type="uint256",target=mine)=>[target,name+"() view returns("+type+")"];
  const flags=["paused","purchasesPaused","retired","roundOpen","jackpotDrawOpen","settling","refunding","hktAllocationPending"];
  const [state,bindings,queues,window]=await Promise.all([
    observeInkMine(view,d),
    view.calls([getter("autoMiner","address"),getter("mine","address",autoMiner),getter("usdc","address",autoMiner),
      getter("owner","address"),getter("protocolFeeRecipient","address"),getter("roundBlocks"),getter("revealTimeout"),
      getter("opening","address"),getter("proposedAdapter","address"),getter("adapterReadyAt")]),
    view.calls(flags.map(name=>getter(name,"bool"))),
    view.calls([getter("due","uint256,uint256",autoMiner),getter("currentWindow","uint256,uint256,uint256"),
      getter("roundId"),getter("endBlock"),getter("jackpotFillEpoch"),getter("drawClosesAt")]),
    view.code({[autoMiner]:d.hashes.autoMiner})
  ]);
  const [[auto],[source],[usdc],[owner],[fees],[duration],[revealTimeout],[opening],[proposedAdapter],[adapterReadyAt]]=bindings;
  requireThat(opening!==ZeroAddress && opening!==mine,"Unexpected controller");
  const [[pendingOwner],[ownerDeadline]]=await view.calls([
    getter("pendingOwner","address",opening),getter("ownerDeadline","uint256",opening)]);
  requireThat((proposedAdapter===ZeroAddress)===(adapterReadyAt===0n) &&
    (pendingOwner===ZeroAddress)===(ownerDeadline===0n),"Inconsistent maintenance proposal");
  requireThat(auto===autoMiner && source===mine && usdc===getAddress(net.usdc),"AutoMiner bindings disagree");
  requireThat(duration===60n && revealTimeout===256n && new Set([owner,fees,state.keeper,ZeroAddress]).size===4,
    "Unexpected mainnet roles or timing");
  const [[paused],[purchasesPaused],[retired],[open],[drawing],[settling],[refunding],[allocating]]=queues;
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
  const result={chainId:57073,...view.head,...state,autoMiner,owner,fees,paused,purchasesPaused,retired,revealTimeout,
    opening,proposedAdapter,adapterReadyAt,pendingOwner,ownerDeadline,
    autoDue:[id,deadline],settling,refunding,windowId,closesAt,roundId,endBlock,epoch,drawClosesAt};
  if (includePurchases) {
    Object.assign(result,await readPurchases(view,result));
    purchaseSchedule(result);
  }
  return result;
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

export async function collectInkUpkeep({deployment,journal,proofReady,references,getReferences,read,now=clock}={}) {
  const d=publicDeployment(deployment);
  const view=await openInkReadView({read,now});
  const states=await Promise.all(view.nodes.map(node=>readSchedule(node,d,{includePurchases:false})));
  requireThat(same(...states),"RPC state disagreement");
  // The block is pinned. Re-read only the nonces after quote work.
  const metrics=await Promise.all(view.nodes.map(async node=>{
    const state=states[0];
    const balanceWei=await node.balance(state.keeper);
    if (!state.upkeep[3]) return {balanceWei};
    const [[cursor],[total]]=await node.calls([[d.mine,"settlementCursor() view returns(uint256)"],
      [d.mine,"roundMinerCount(uint256) view returns(uint256)",state.roundId]]);
    requireThat(total>0n && cursor<=total,"Invalid settlement cursor");
    return {balanceWei,progress:{cursor,total}};
  }));
  requireThat(same(...metrics),"Keeper telemetry disagreement");
  const observe=()=>Promise.all(view.nodes.map((node,i)=>reconcile(node,states[i],journal)));
  let observations=await observe();
  const alerts=[];
  const decide=snapshot=>rehearseKeeper(observations,{now:now(),proofReady,references,snapshot});
  const preliminary=decide();
  let snapshot;
  // Quote only the buy queue. Neither a pending receipt nor an outstanding
  // settlement should wait for a market read.
  const purchaseChecked=!states[0].purchasesPaused && preliminary.action==="deferBuys" && states[0].upkeep[4];
  if (purchaseChecked) {
    let schedule;
    try {
      const status=await Promise.all(view.nodes.map((node,i)=>readPurchases(node,states[i])));
      requireThat(same(...status),"RPC purchase status disagreement");
      for (const [i,row] of status.entries()) {
        Object.assign(states[i],row);
        Object.assign(observations[i],row);
      }
      schedule=purchaseSchedule(states[0]);
    } catch (error) {
      alerts.push(error.message==="Invalid local purchase policy"?"PURCHASE_POLICY_INVALID":
        error.message==="On-chain purchase policy mismatch"?"PURCHASE_POLICY_MISMATCH":
        error.message==="RPC purchase status disagreement"?"PURCHASE_STATUS_DISAGREEMENT":"PURCHASE_STATUS_UNAVAILABLE");
    }
    if (schedule) {
      const observed={mode:"observed",...states[0]};
      const amounts={...observed.amounts};
      if (!schedule.GEM.eligible) amounts.buyback=0n;
      if (!schedule.QUOTRON.eligible) amounts.prize=0n;
      if (observed.allocating) amounts.miner=amounts.motherlode=0n;
      const legs=await quoteInkBudgets(view,{...observed,amounts},d.market);
      // Keep actual chain balances in the decision snapshot. The reference
      // client only receives orders with usable local quotes for eligible legs.
      for (const [name,amount] of Object.entries(amounts)) {
        if (!amount) legs[name]={input:observed.amounts[name]};
        else if (!legs[name]?.out) {
          alerts.push("LOCAL_QUOTE_UNAVAILABLE_"+name.toUpperCase());
          amounts[name]=0n;
        }
      }
      snapshot={...observed,legs};
      if (Object.values(amounts).some(Boolean)) {
        if (getReferences!==undefined) {
          try {
            const request=structuredClone({snapshot:{...snapshot,amounts},deployment:d});
            for (const [k,input] of Object.entries(amounts)) request.snapshot.legs[k]={input};
            references=await getReferences(request);
          } catch { references=undefined; alerts.push("REFERENCE_UNAVAILABLE"); }
        }
        for (const [name,input] of Object.entries(amounts)) {
          if (input && !references?.[name]) alerts.push("REFERENCE_MISSING_"+name.toUpperCase());
        }
      }
    }
    const final=await observe();
    requireThat(same(observations,final),"Keeper nonce or receipt changed during price reads");
    observations=final;
  }
  await view.confirm();
  const decision=decide(snapshot);
  return {readOnly:true,executable:false,observations,snapshot,alerts,decision,purchaseChecked,...metrics[0]};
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
