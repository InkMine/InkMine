import {action,available,fmt,gemBreakdown,list,planPreview,stale,units,usd,verified} from "./model.mjs";

import {RELEASE} from "./release.mjs";

const template = [
  '<div class="ir-head"><div><h2>Auto-reload</h2><strong data-el="status" class="ir-tag" hidden></strong></div>',
  '<button type="button" data-el="enable" role="switch" aria-label="Use Auto-reload" aria-checked="false"><span></span></button>',
  '<button type="button" data-el="manage" class="ir-manage" aria-expanded="false" hidden>Manage</button></div>',
  '<p class="ir-lead" data-el="lead"></p>',
  '<p data-el="separate" hidden>Your prepaid plan keeps running separately. Its wallet refunds stay under Rewards.</p>',
  '<div data-el="body" hidden>',
    '<div class="ir-line" data-el="identity"><span>Dedicated miner</span><b data-el="address"></b></div>',
    '<p>Power, streak and rewards stay with this miner. Claim rewards and enter draws here.</p>',
    '<button type="button" class="ir-primary" data-call="create">Create dedicated miner</button>',
    '<section data-el="balance"><div class="ir-sum"><span>Available to mine</span><b data-el="funds"></b></div>',
      '<div class="ir-line"><span>Idle USDC</span><b data-el="cash"></b></div>',
      '<div class="ir-line"><span>Settled refunds</span><b data-el="pending"></b></div>',
      '<p data-el="surplus" hidden></p>',
      '<p>Unsettled rounds are excluded. Refunds can be smaller than the entry cost.</p>',
    '</section>',
    '<section data-el="setup">',
      '<h3>New plan</h3><p>Use the tiles and amount per tile selected on Mine.</p>',
      '<p class="ir-tiles" data-el="selection"></p>',
      '<div class="ir-line"><span>Per-round cap</span><b data-el="cost"></b></div>',
      '<label class="ir-field">Round limit <input data-field="rounds" value="10" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="Maximum rounds including the first"/></label>',
      '<p>1–1,000 rounds, including the first. Each entry uses the same tiles and cap.</p>',
      '<div class="ir-line"><span>Max. total deployed</span><b data-el="limit"></b></div>',
      '<label class="ir-field">Deposit USDC<input data-field="deposit" inputmode="decimal" placeholder="0" maxlength="78" autocomplete="off"/></label>',
      '<div class="ir-line"><span>Wallet USDC</span><b data-el="wallet"></b></div>',
      '<button type="button" class="ir-link" data-el="minimum">Fund first entry</button>',
      '<div class="ir-line"><span>Covered after deposit</span><b data-el="coverage"></b></div>',
      '<p data-el="planInfo"></p>',
      '<button type="button" data-call="start" class="ir-primary">Review &amp; start</button>',
    '</section>',
    '<section data-el="plan">',
      '<div class="ir-line"><h3>Plan progress</h3><b data-el="count"></b></div>',
      '<progress aria-label="Rounds entered" max="1" value="0"></progress>',
      '<p data-el="fixedTiles" class="ir-tiles"></p>',
      '<div class="ir-line"><span>Per-round cap</span><b data-el="fixedCost"></b></div>',
      '<div class="ir-line"><span>Last entry</span><b data-el="last"></b></div>',
      '<p data-el="next"></p>',
      '<button type="button" data-call="run">Enter current round</button>',
      '<label class="ir-field">Add USDC<input data-field="topUp" inputmode="decimal" maxlength="78" placeholder="0" autocomplete="off"/></label>',
      '<button type="button" class="ir-link" data-el="shortfall" hidden>Cover next entry</button>',
      '<p data-el="topHelp"></p>',
      '<div class="ir-actions"><button type="button" data-call="topUp">Top up</button>',
      '<button type="button" data-call="pause">Pause</button><button type="button" data-call="resume">Resume</button></div>',
      '<button type="button" class="ir-stop" data-call="stop">Stop &amp; refund</button>',
    '</section>',
    '<button type="button" data-call="withdraw">Withdraw available USDC</button>',
    '<section data-el="rewards">',
      '<h3>Miner rewards</h3>',
      '<div class="ir-line"><span>Unrefined GEM</span><b data-el="raw"></b></div>',
      '<div class="ir-line"><span>Refined GEM</span><b data-el="refined"></b></div>',
      '<div class="ir-line"><span>Refining fee</span><b data-el="fee"></b></div>',
      '<p>Only Unrefined GEM pays 10%. Claims go to your wallet.</p>',
      '<button type="button" data-call="claimTokens">Claim GEM</button>',
      '<button type="button" data-call="claimHkt">Claim HKT</button>',
      '<button type="button" data-call="claimQuotron">Claim QUOTRON</button>',
    '</section>',
    '<section data-el="prize">',
      '<div class="ir-line"><h3>QUOTRON draw</h3><b data-el="epoch"></b></div>',
      '<div class="ir-line"><span>Miner streak</span><b data-el="streak"></b></div>',
      '<div class="ir-line"><span>Available Power</span><b data-el="power"></b></div>',
      '<div class="ir-line"><span>Entered / total</span><b data-el="entered"></b></div>',
      '<label class="ir-field">Use Power<input data-field="power" inputmode="decimal" maxlength="78" placeholder="0" autocomplete="off"/></label>',
      '<p data-el="powerInfo"></p>',
      '<button type="button" data-call="enterDraw">Review draw entry</button>',
    '</section>',
  '</div>',
  '<p role="status" data-el="message" class="ir-note"></p>',
  '<dialog aria-label="Review miner transaction" class="ir-confirm">',
    '<h2 data-el="reviewTitle"></h2><p data-el="detail"></p><p data-el="approval"></p>',
    '<div class="ir-review-address">From <code data-el="from"></code>To <code data-el="to"></code></div>',
    '<p>Ink mainnet · ETH is needed for gas.</p>',
    '<div class="ir-actions"><button type="button" data-el="cancel" autofocus>Cancel</button>',
    '<button type="button" class="ir-primary" data-el="confirm">Confirm</button></div>',
  '</dialog>'
].join("");

const time=()=>Math.floor(Date.now()/1000);
const short=address=>address.slice(0,6)+"…"+address.slice(-4);
const blank=()=>({enabled:false,rounds:"10",deposit:"",topUp:"",power:""});
const dormant=Object.freeze({update:()=>false,destroy:()=>{}});

export function mountReload(host,{submit,selectReload=()=>{}}={}) {
  host.hidden=true;
  if (!RELEASE || typeof submit!=="function") return dormant;
  const root=host.ownerDocument.createElement("div");
  root.className="ir-miner";
  root.innerHTML=template; // static markup only
  host.replaceChildren(root);
  const q=selector=>root.querySelector(selector);
  const elements=Object.fromEntries([...root.querySelectorAll("[data-el]")].map(n=>[n.dataset.el,n]));
  const inputs=Object.fromEntries([...root.querySelectorAll("[data-field]")].map(n=>[n.dataset.field,n]));
  const buttons=Object.fromEntries([...root.querySelectorAll("[data-call]")].map(n=>[n.dataset.call,n]));
  const dialog=q("dialog"),meter=q("progress");
  const text=(k,value)=>{if (elements[k].textContent!==value) elements[k].textContent=value;};
  let s=null,draft=blank(),review=null,sending=false,pendingBlock=0n,destroyed=false,generation=0,note="",expanded=false;
  function cancel(message="") {
    review=null;
    if (dialog.open) dialog.close();
    note=message;
  }
  function reset() {
    ++generation;
    draft=blank();
    expanded=false;
    sending=false;
    pendingBlock=0n;
    cancel();
    for (const [key,input] of Object.entries(inputs)) input.value=draft[key];
  }
  function proposal(method) {return action(RELEASE,s,draft,method,time());}
  function current(intent,token) {
    if (generation!==token || destroyed || !s || pendingBlock || proposal(intent.method).review!==intent.review)
      throw Error("Miner or plan changed. Review again.");
  }
  function render() {
    if (destroyed || !s) return;
    const {miner:m}=s, p=m?.plan, f=m?.funds;
    const running=Boolean(p?.remaining);
    // Existing prepaid plans disable the ordinary AutoMiner tab. Keep the
    // independent account reachable in that case, without hijacking Manual.
    const standalone=s.autoMode===undefined, configure=standalone || s.autoMode || s.prepaid;
    const setup=Boolean(m && draft.enabled && !running && configure);
    const managing=Boolean(m && !standalone && (running || !configure));
    const details=managing ? expanded : draft.enabled || (standalone && !!m);
    host.hidden=!configure && !m;
    selectReload(details);
    const isStale=stale(s,time());
    const locked=isStale || s.busy || sending || Boolean(pendingBlock);
    if (review) {
      try { current(review,generation); }
      catch { cancel("The reviewed details changed or expired. Review again."); }
    }
    elements.enable.hidden=running || !configure;
    elements.enable.disabled=locked || s.retired;
    elements.enable.setAttribute("aria-checked",String(draft.enabled));
    elements.manage.hidden=!managing;
    elements.manage.disabled=sending || s.busy;
    elements.manage.setAttribute("aria-expanded",String(expanded));
    text("manage",expanded?"Close":"Manage");
    elements.status.hidden=!running;
    elements.body.hidden=!details;
    elements.separate.hidden=!s.prepaid || !details;
    text("lead",managing && !details ? usd(available(f))+" available"+(running?" · "+p.remaining+" entries left":" · View rewards")+
      (s.autoMode?"\nAny prepaid plan below runs separately.":"") :
      "Each new entry reuses settled USDC refunds. No automatic wallet charges.");
    elements.identity.hidden=!m;
    elements.balance.hidden=elements.rewards.hidden=elements.prize.hidden=!m;
    elements.plan.hidden=!running;
    elements.setup.hidden=!setup;
    buttons.create.hidden=Boolean(m) || !draft.enabled;
    buttons.withdraw.hidden=!m;
    if (m) {
      text("address",short(m.address));
      elements.address.title=m.address;
      text("funds",usd(available(f)));text("cash",fmt(f.cash));text("pending",fmt(f.pendingUsdc));
      elements.surplus.hidden=!m.surplus;
      text("surplus",usd(m.surplus)+" sent directly is excluded. Stop or withdraw to recover it.");
      buttons.withdraw.hidden=!(available(f)+m.surplus) || (running && !p.paused && !s.paused && !s.retired);
      if (setup) {
        const a=planPreview(s,draft);
        text("selection",a.tiles.length ? list(a.tiles)+" · "+usd(s.perTile)+" each" : "No tiles selected");
        text("cost",a.cost?usd(a.cost):"—");
        text("limit",a.cost && a.rounds && a.rounds<=1000n ? usd(a.limit) : "—");
        text("wallet",fmt(s.walletUsdc));
        elements.minimum.disabled=locked || !a.cost || a.missing>s.walletUsdc;
        text("minimum",a.missing?"Fund first entry · "+usd(a.missing):"Use miner balance only");
        const funded=a.cost && a.deposit!==null ? (available(f)+a.deposit)/a.cost : 0n;
        text("coverage",a.cost && a.rounds && a.rounds<=1000n && a.deposit!==null && a.deposit<=s.walletUsdc ?
          (funded>a.rounds?a.rounds:funded)+" / "+a.rounds+" entries" : "—");
        text("planInfo",a.error || (s.retired?"This mine is retired.":s.paused?"Mining paused.":s.round<=p.last || s.settling ||
          !s.entryOpen || s.closesAt<=BigInt(time())?"Waiting for the next open round.":
          a.deposit+available(f)>a.limit?"This deposit exceeds the full plan budget. Withdraw unused USDC when the plan ends.":
          "First entry now. Future refunds may fund more entries, up to the round limit. A short balance skips a round."));
      }
      if (running) {
        const cost=p.perTile*BigInt(p.tiles.length), gap=cost-available(f);
        text("status",s.retired?"Retired":s.paused?"Mine paused":p.paused?"Paused":gap>0n?"Low balance":"Active");
        text("count",(p.total-p.remaining)+" / "+p.total+" rounds");
        meter.max=Number(p.total);meter.value=Number(p.total-p.remaining);
        text("fixedTiles",list(p.tiles)+" · "+usd(p.perTile)+" each");
        text("fixedCost",usd(cost));text("last",p.last?"#"+p.last:"—");
        text("next",s.retired?"Stop to return available funds.":s.paused || p.paused?"New entries are paused.":
          gap>0n?"Short by "+usd(gap)+". Wait for refunds or top up manually.":
          m.due.id?"Entry due in round #"+m.due.id+". A keeper may enter first.":"Waiting for the next eligible round.");
        buttons.pause.hidden=p.paused;buttons.resume.hidden=!p.paused;
        buttons.run.hidden=!m.due.id;
        elements.shortfall.hidden=gap<=0n || s.retired;
        elements.shortfall.disabled=locked || gap>s.walletUsdc;
        if(gap>0n)text("shortfall","Cover next entry · "+usd(gap));
        const add=units(draft.topUp);
        text("topHelp",draft.topUp && (!add || add>s.walletUsdc)
          ?"Enter a positive amount within your wallet balance."
          :add && add+available(f)>p.remaining*cost?"This exceeds the remaining plan cost. Unused USDC is refundable."
          :"Wallet "+usd(s.walletUsdc)+". Top-ups keep the same round limit.");
      }
      const {raw,refined,fee,net}=gemBreakdown(f);
      text("raw",fmt(raw,18));text("refined",fmt(refined,18));text("fee",fmt(fee,18)+" GEM");
      buttons.claimTokens.textContent=s.settling && f.grossGem?"Waiting for settlement":"Claim "+fmt(net,18)+" GEM";
      buttons.claimHkt.textContent="Claim "+fmt(f.pendingHkt,18)+" HKT";
      buttons.claimQuotron.textContent="Claim "+fmt(f.prizeBalance,18)+" QUOTRON";
      text("epoch","#"+s.epoch);text("streak",m.streak+" / 100");text("power",fmt(f.availablePower));
      text("entered",fmt(m.entered)+" / "+fmt(s.totalPower));
      const power=units(draft.power);
      const closed=s.paused || s.retired || s.drawClosesAt>0n && s.drawClosesAt<=BigInt(time());
      text("powerInfo",closed?"Draw entries are closed.":power && power<=f.availablePower
        ?"Projected share "+fmt((m.entered+power)*100000000n/(s.totalPower+power))+"%. Other entries can change it."
        :"Use this miner’s Power only. Entries are final unless the draw is voided.");
    }
    for (const i of Object.values(inputs)) i.disabled=locked;
    for(const [method,button] of Object.entries(buttons)) {
      if (locked) {button.disabled=true;continue;}
      try {proposal(method);button.disabled=false;button.title="";}
      catch (err) {button.disabled=true;button.title=err.message;}
    }
    text("message",sending?"Check your wallet for confirmations.":pendingBlock?"Refreshing miner balances…":
      isStale?"Waiting for fresh chain data. Actions are disabled.":note);
  }
  for(const [key,input] of Object.entries(inputs)) input.oninput=()=>{
    if (sending || !s) return;
    draft[key]=input.value.trim();note="";render();
  };
  elements.enable.onclick=()=>{
    if (!s || sending || s.miner?.plan.remaining) return;
    draft.enabled=!draft.enabled;note="";render();
  };
  elements.manage.onclick=()=>{
    if (!s?.miner || sending) return;
    expanded=!expanded;render();
  };
  elements.shortfall.onclick=()=>{
    const m=s?.miner;
    if (!m?.plan.remaining || sending) return;
    const gap=m.plan.perTile*BigInt(m.plan.tiles.length)-available(m.funds);
    if (gap<=0n || gap>s.walletUsdc) return;
    draft.topUp=inputs.topUp.value=fmt(gap).replaceAll(",","");
    note="";render();
  };
  elements.minimum.onclick=()=>{
    if (!s || sending) return;
    const amount=planPreview(s,draft).missing;
    draft.deposit=inputs.deposit.value=fmt(amount).replaceAll(",","");
    note="";render();
  };
  for(const [method,button] of Object.entries(buttons)) button.onclick=()=>{
    if (sending || review || pendingBlock || !s) return;
    try {
      review=proposal(method);
      text("reviewTitle",review.title);
      text("detail",review.detail);text("from",review.from);text("to",review.to);
      text("approval",review.approval?"Approve exactly "+usd(review.approval.amount)+" to this miner if required, then confirm the deposit.":"No wallet USDC deposit.");
      dialog.showModal();
    } catch {cancel("Unable to review. Check the latest plan.");render();}
  };
  elements.cancel.onclick=()=>cancel();
  dialog.oncancel=()=>{review=null;};
  elements.confirm.onclick=async()=>{
    if (!review || sending) return;
    const intent=review, token=generation, block=s.block;
    cancel();
    sending=true;
    render();
    const assertCurrent=()=>current(intent,token);
    try {
      assertCurrent();
      const receipt=await submit(intent,{assertCurrent});
      if (destroyed || token!==generation) return;
      if (!receipt || receipt.status!==1 || !Number.isSafeInteger(receipt.blockNumber)) throw Error("Missing receipt");
      const mined=receipt?.blockNumber;
      pendingBlock=mined!=null && BigInt(mined)>block ? BigInt(mined) : block+1n;
      if (s.block>=pendingBlock) pendingBlock=0n;
      for (const key of ["topUp","deposit","power"]) inputs[key].value=draft[key]="";
      if (intent.method==="create") draft.enabled=true;
      else if (intent.method==="start" || intent.method==="stop") draft.enabled=false;
      note="Confirmed. Review your updated balances.";
    } catch (err) {
      if (token===generation) note=err?.code===4001 || err?.code==="ACTION_REJECTED"
        ?"Request cancelled. Check any approval already confirmed.":"Could not confirm. Check the plan and your wallet before retrying.";
    } finally {
      if (token===generation) {sending=false;render();}
    }
  };
  const timer=setInterval(()=>{if(s) render();},1000);
  return {
    update(snapshot) {
      if (destroyed) return false;
      if (!verified(RELEASE,snapshot)) {
        reset();s=null;host.hidden=true;selectReload(false);
        return false;
      }
      if (s && s.wallet===snapshot.wallet && snapshot.block<s.block) return false;
      if (s && (s.wallet!==snapshot.wallet || s.accountOf!==snapshot.accountOf)) {
        const created=s.wallet===snapshot.wallet && !s.miner && snapshot.miner && draft.enabled;
        reset();s=null;
        draft.enabled=Boolean(created);
      }
      if (s && !s.miner?.plan.remaining && snapshot.miner?.plan.remaining && draft.enabled) expanded=true;
      if (s && snapshot.autoMode===false && s.autoMode===true) {
        draft.enabled=false;expanded=false;
      }
      s=snapshot;
      if (s.block>=pendingBlock) pendingBlock=0n;
      if (s.miner?.plan.remaining) draft.enabled=false;
      render();return true;
    },
    destroy() {
      destroyed=true;reset();clearInterval(timer);host.hidden=true;s=null;root.remove();selectReload(false);
    }
  };
}
