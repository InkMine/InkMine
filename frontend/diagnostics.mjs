// This panel never requests a signer. All balances and liabilities use one block tag.
export function reserve(balance, accounted) {
  return { balance, accounted, surplus: balance > accounted ? balance-accounted : 0n,
    shortfall: balance < accounted ? accounted-balance : 0n };
}

export async function snapshot(E, rpc, d, mineInterface, beaconTime) {
  const [chain, block] = await Promise.all([rpc.send("eth_chainId", []), rpc.getBlock("latest")]);
  if (Number(chain) !== Number(d.chainId) || !block) throw Error("Network unavailable");
  const at = { blockTag: block.number };
  const mine = new E.Contract(d.mine, mineInterface, rpc);
  const funds = (token, holder) => new E.Contract(token, [
    "function balanceOf(address) view returns (uint256)"
  ], rpc).balanceOf(holder, at);
  const burn = d.burnPool && new E.Contract(d.burnPool, [
    "function totalFundedUsdc() view returns(uint256)", "function totalClaimedUsdc() view returns(uint256)"
  ], rpc);
  const [upkeep, window, endBlock, timeout, cursor, refunding, due, pool, pot, unrefined, staked,
    pending, usdBal, gemBal, autoFunds, prepaid, burnFunds, funded, claimed, paused] = await Promise.all([
    mine.upkeep(at), d.legacy ? mine.roundId(at).then(id=>[id,0n]) : mine.currentWindow(at),
    mine.endBlock(at), mine.revealTimeout(at), mine.settlementCursor(at), mine.refunding(at),
    mine.totalUsdcLiabilities(at), mine.rewardPool(at), mine.motherlodePot(at), mine.totalUnrefined(at),
    mine.totalStaked(at), mine.pendingSettlementGem(at), funds(d.usdc,d.mine), funds(d.gameToken,d.mine),
    d.autoMiner ? funds(d.usdc,d.autoMiner) : null,
    d.autoMiner ? new E.Contract(d.autoMiner, ["function reserved() view returns(uint256)"],rpc).reserved(at) : null,
    burn ? funds(d.usdc,d.burnPool) : null, burn ? burn.totalFundedUsdc(at) : null, burn ? burn.totalClaimedUsdc(at) : null,
    d.version===5 ? mine.paused(at) : false
  ]);
  const [now, beacon, draw, processing, swaps, allocating] = upkeep;
  const [id, close] = window;
  const dueAt = beacon ? beaconTime(beacon) : null;
  const phase = d.archive ? "Archived" : processing ? refunding ? "Refunding" : "Settling"
    : !beacon ? paused ? "Paused" : "Idle" : block.number < endBlock && (!close || now < close) ? "Open"
    : Number(now) < dueAt ? "Waiting for proof" : Number(now) <= dueAt + Number(timeout) ? "Proof ready" : "Proof expired";
  return {
    chainId: Number(chain), block: block.number, timestamp: block.timestamp, mine: d.mine,
    round: id, phase, paused, closesAt: close || null, cursor: processing ? cursor : null,
    roundBeacon: beacon || null, proofDue: dueAt, proofDeadline: beacon ? dueAt + Number(timeout) : null,
    drawBeacon: draw || null, swaps, allocating,
    reserves: {
      USDC: reserve(usdBal, due),
      GEM: reserve(gemBal, pool + pot + unrefined + staked + pending),
      ...(burn ? {burnUSDC: reserve(burnFunds, funded - claimed)} : {}),
      ...(d.autoMiner ? {autoUSDC: reserve(autoFunds, prepaid)} : {})
    }
  };
}

export function installDiagnostics({E, publicRead, session, beaconTime}) {
  const el = id=>document.getElementById(id);
  const dialog=el("healthDialog"), details=el("healthDetails"), status=el("healthState");
  const copy=el("healthCopy"), refresh=el("healthRefresh"), raw=el("healthText");
  let request=0;
  function row(name,value,warning=false) {
    const dt=document.createElement("dt"), dd=document.createElement("dd");
    dt.textContent=name;
    dd.textContent=String(value);
    if (warning) dd.className="shortfall";
    details.append(dt,dd);
  }
  async function load() {
    const key=++request, current=session();
    details.replaceChildren();
    copy.disabled=true;
    raw.hidden=true;
    raw.value="";
    copy.textContent="Copy report";
    if (!current) {
      status.textContent="Waiting for a network connection. Retry after the mine connects.";
      return;
    }
    const d=current.deployment;
    refresh.disabled=true;
    status.textContent="Reading public balances and round state…";
    try {
      const r=await publicRead(d,rpc=>snapshot(E,rpc,d,current.mine.interface,beaconTime));
      if (key!==request || !dialog.open) return;
      if (current!==session()) throw Error("Session changed");
      const deficit=Object.values(r.reserves).some(x=>x.shortfall>0n);
      status.textContent=(deficit ? "Reserve shortfall" : "Snapshot")+" · "+new Date(r.timestamp*1000).toISOString().slice(11,19)+" UTC";
      row("Network", d.chainName+" · "+r.chainId);
      row("Block",r.block);
      row("Mine",r.mine.slice(0,8)+"…"+r.mine.slice(-6));
      row("Round","#"+r.round+" · "+r.phase);
      if (r.cursor!=null) row("Settlement cursor",r.cursor);
      row("Quicknet",r.roundBeacon ? "#"+r.roundBeacon : "No pending proof");
      if (r.proofDeadline) row("Proof deadline",new Date(r.proofDeadline*1000).toISOString().slice(11,19)+" UTC");
      row("Swaps / HKT",[r.swaps,r.allocating].map(b=>b?"Pending":"Clear").join(" / "));
      for (const [name,res] of Object.entries(r.reserves)) {
        const format=n=>E.formatUnits(n,name==="GEM" ? 18 : 6).replace(/\.0$/,"");
        const remaining=res.shortfall ? "Short "+format(res.shortfall) : res.surplus ? "Extra "+format(res.surplus) : "Balanced";
        row(name==="autoUSDC" ? "AutoMiner USDC" : name==="burnUSDC" ? "Burn USDC" : "Mine "+name, remaining, !!res.shortfall);
      }
      raw.value=JSON.stringify(r,(_,v)=>typeof v==="bigint"?String(v):v,2);
      copy.disabled=false;
    } catch {
      if (key!==request) return;
      status.textContent="Snapshot unavailable. Check the network or retry. Older seasons may lack these views.";
    } finally { if (key===request) refresh.disabled=false; }
  }
  el("healthBtn").onclick=()=>{dialog.showModal();load()};
  el("healthClose").onclick=()=>dialog.close();
  dialog.onclose=()=>{request++;refresh.disabled=false;raw.value=""};
  refresh.onclick=load;
  copy.onclick=async()=>{
    try {await navigator.clipboard.writeText(raw.value);copy.textContent="Copied";}
    catch {raw.hidden=false;raw.focus();raw.select();}
  };
}
