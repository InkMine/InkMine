import { phase, roundSettlement, quotron, rewardQuote, enrichRows, hktPrice, HKT_POOL, STATE_VIEW } from "./ledger.mjs";
import { fetchProof, beaconTime, beaconURL } from "./quicknet.mjs";
import { installDiagnostics } from "./diagnostics.mjs";
import { walletPicker } from "./wallet.mjs";
import { gemQuote, claimKinds, claimMethods, claimButtonLabel } from "./claim.mjs";
import { legacyRefineSplit } from "./refine.mjs";
import { animateRoll, describeHistory, proofRoll } from "./fairness.mjs";
import { historyFilter, hitPage, historyNav, relativeTime, installRelativeTimes, mountMiners } from "./explore.mjs";
import { loadApr, APR_REFRESH_MS } from "./apr.mjs";
import { renderApr } from "./rates.mjs";
// Production builds pin the reviewed public deployment here. The development
// and Sepolia sites cannot enable mainnet via a query parameter or config file.
const MAINNET = null;
const LOCAL_CHAIN_ID = 31337n;
const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const INK_SEPOLIA_CHAIN_ID = 763373n;
const USDC_DECIMALS = 6;
const USDC_ABI = [
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function faucet()",
  "function faucetUsed(address) view returns (bool)",
];
const GEM_ABI = USDC_ABI;
const stakeAmtInput = document.getElementById("stakeAmt");
const selected = new Set();
let burnMode = false;
let claimKind = "all";

const honey = document.getElementById("honey");
const amtInput = document.getElementById("amt");
const selection = document.getElementById("selection");
const countEl = document.getElementById("count");
const toastEl = document.getElementById("toast");
// Both bars can change height on connection, overflow, rotation or safe-area changes.
const dock = document.querySelector("footer");
const navigation = document.querySelector("header nav");
function measureDock() {
  const barHeight = getComputedStyle(navigation).position === "fixed" ? navigation.offsetHeight : 0;
  document.documentElement.style.setProperty("--nav-h", barHeight+"px");
  document.documentElement.style.setProperty("--dock-h", dock.offsetHeight+"px");
}
const dockObserver = new ResizeObserver(measureDock);
dockObserver.observe(dock);
dockObserver.observe(navigation);
window.addEventListener("resize",measureDock);
measureDock();

let chain = null;
let state = null;
let busy = false;
let toastTimer = 0;
let refreshInFlight = false;
let connectionVersion = 0;

function $(id) {
  return document.getElementById(id);
}

function toast(msg) {
  toastEl.hidden = false;
  toastEl.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 4000);
}

function fmt(n, digits = 4) {
  const x = Number(n);
  if (!Number.isFinite(x)) return "0";
  if (x === 0) return "0";
  return x.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function shortAddr(addr) {
  if (!addr) return "Connect";
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

const E = window.ethers;
const usdc = (n) => E.formatUnits(n, 6);
const number = (n) => String(n).padStart(2, "0");
const set = (id, value) => {
  const node = $(id);
  const next = String(value ?? "—");
  if (node.textContent === next) return;
  node.textContent = next;
  if (["volume", "total", "count", "jackpotBal", "motherlode", "hktPrice", "gemPrice", "addedWeight"].includes(id)) {
    node.classList.remove("roll");
    void node.offsetWidth;
    node.classList.add("roll");
  }
};
const compact = (n) =>
  Number(n) >= 10000
    ? Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n)
    : Number(n) > 0 && Number(n) < 0.01
      ? "<.01"
      : Number(n).toFixed(2);
const label = (n, digits = 6) =>
  n == null ? "—" : Number(n) > 0 && Number(n) < 10 ** -digits ? "<" + 10 ** -digits : fmt(n, digits);
function perTile() {
  const input = amtInput.value.trim();
  if (input.length > 36) return 0n;
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(input)) return 0n;
  try {
    return E.parseUnits(input, 6);
  } catch {
    return 0n;
  }
}
let lastResult;
const cards = Array.from({ length: 25 }, (_, i) => {
  const el = document.createElement("button");
  el.className = "hex";
  el.style.setProperty("--x", (i % 5) + (Math.floor(i / 5) % 2) / 2);
  el.style.setProperty("--y", Math.floor(i / 5));
  el.style.setProperty("--seq", i);
  el.innerHTML =
    '<span class="id">#' +
    number(i + 1) +
    '</span><strong class="value"><img src="./assets/usdc.svg" alt=""><span></span></strong><span class="miners"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8" cy="6" r="3.5"/><path d="M1 17v-2c0-6 14-6 14 0v2zM14 4a3 3 0 0 1 0 6 5 5 0 0 0 0-6M15 11q5 0 4 6h-2q0-4-2-6"/></svg><span></span></span>';
  el.onclick = () => {
    if (busy) return;
    if (selected.has(i)) selected.delete(i);
    else {
      selected.add(i);
      chipOre(el);
    }
    render();
  };
  honey.append(el);
  return el;
});
function chipOre(el) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const layer = document.createElement("i");
  layer.className = "oreDust";
  layer.setAttribute("aria-hidden","true");
  layer.style.left = (el.offsetLeft+el.offsetWidth/2)+"px";
  layer.style.top = (el.offsetTop+el.offsetHeight*.46)+"px";
  for (let i=0; i<8; i++) {
    const particle = document.createElement("i");
    const angle = i*Math.PI/4, distance = el.offsetWidth*(.4 + Math.random()*.28);
    particle.style.setProperty("--x",Math.cos(angle)*distance+"px");
    particle.style.setProperty("--y",Math.sin(angle)*distance-10+"px");
    layer.append(particle);
  }
  honey.append(layer);
  setTimeout(()=>layer.remove(),700);
}
function renderBoard() {
  const winner = state?.winningIndex ?? -1;
  const result = winner >= 0 ? state.roundId : null;
  const reveal =
    result &&
    lastResult !== result &&
    lastResult !== undefined &&
    !document.hidden &&
    !$("honey").closest("[data-page]").hidden;
  if (state) lastResult = result;
  cards.forEach((el, i) => {
    const value = state?.tiles[i] || 0,
      miners = state?.miners[i] || 0;
    const mine = state?.mine[i] || 0,
      chosen = selected.has(i);
    const picked = chosen && !el.classList.contains("sel");
    el.classList.toggle("sel", chosen);
    el.classList.toggle("mine", mine > 0);
    el.classList.toggle("win", i === winner);
    if (picked || !chosen) el.classList.toggle("picked", picked);
    if (reveal || !result) {
      el.classList.toggle("flash", !!reveal && i !== winner);
      el.classList.toggle("hit", !!reveal && i === winner);
    }
    const valueSpan = el.querySelector(".value span");
    if (valueSpan.textContent !== compact(value)) {
      valueSpan.textContent = compact(value);
      valueSpan.classList.toggle("long",compact(value).length>5);
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
        valueSpan.animate(
          [
            { transform: "translateY(-4px)", opacity: 0.3 },
            { transform: "none", opacity: 1 },
          ],
          { duration: 230 },
        );
    }
    el.classList.toggle("vacant", !miners && !value);
    el.querySelector(".miners span").textContent = miners;
    el.title =
      "Tile " +
      number(i + 1) +
      " · " +
      label(value) +
      " USDC · " +
      miners +
      " miners · Yours " +
      label(mine) +
      " USDC" +
      (i === winner ? " · Winner" : "");
    el.setAttribute("aria-label", el.title);
    el.setAttribute("aria-pressed", chosen);
  });
}
function share(a, b) {
  if (!b || !a) return "0%";
  return label(Number((a * 1000000n) / b) / 10000, 4) + "%";
}
const AUTO_ABI = [
  "function plan(address) view returns(uint8[] tiles,uint256 cost,uint256 last,uint256 remaining,uint256 total)",
  "function start(uint256,uint8[],uint256,uint256)",
  "function stop()", "function topUp(uint256)",
];
let autoMode = false;
const roundsInput = $("autoRounds");
function planRounds() {
  if (!autoMode) return 1;
  const n = Number(roundsInput.value);
  return /^\d+$/.test(roundsInput.value) && n >= 2 && n <= 100 ? n : 0;
}
const money = value => usdc(value).replace(/\.0$/, "");
const tileNames = values => values.map(i=>"#"+number(Number(i)+1)).join(" · ");
function renderPlan(s, cost, pending) {
  const plan = s?.plan;
  const running = !!plan?.remaining;
  if (running || s?.archive) autoMode = false;
  const rounds = planRounds();
  $("mineMode").hidden = !!s?.archive;
  $("manualMode").disabled = pending;
  $("autoMode").disabled = pending || running;
  $("autoMode").setAttribute("aria-pressed", String(autoMode));
  $("manualMode").setAttribute("aria-pressed", String(!autoMode));
  $("autoSetup").hidden = !autoMode;
  roundsInput.disabled = pending;
  $("autoError").hidden = !autoMode || !!rounds;
  roundsInput.setAttribute("aria-invalid", String(!rounds));
  for (const b of document.querySelectorAll("[data-rounds]")) {
    b.disabled = pending;
    b.setAttribute("aria-pressed", String(Number(b.dataset.rounds) === rounds));
  }
  set("autoCost", money(cost) + " USDC");
  set("totalName", autoMode ? "Plan budget" : "Total");
  set("total", rounds ? money(cost * BigInt(rounds)) : "—");
  $("autoRunning").hidden = !running;
  $("planDone").hidden = running || !plan?.total;
  if (!$("planDone").hidden) set("planDone","AutoMiner ended · Last entry #"+plan.last+" · No prepaid rounds left");
  if (running) {
    const played = plan.total - plan.remaining;
    set("autoStatus", s.archive ? "AutoMiner · Archived" : s.paused ? "AutoMiner · Paused" : "AutoMiner · Running");
    set("autoProgress", played + " / " + plan.total + " rounds");
    $("autoMeter").max = Number(plan.total);
    $("autoMeter").value = Number(played);
    set("autoPosition", money(plan.cost) + " USDC per round · Last #" + plan.last);
    set("autoTileList", tileNames(plan.tiles));
    set("autoRemaining", money(plan.cost * plan.remaining) + " USDC left");
    $("stopAuto").disabled = pending;
    $("topUpAuto").hidden = !s.v5 || !!s.archive;
    $("topUpAuto").disabled = pending || s.paused || plan.remaining>=100n;
    if ($("topDialog").open) topPreview();
  }
  return rounds;
}
$("autoMode").onclick = () => { autoMode = true; render(); };
$("manualMode").onclick = () => { autoMode = false; render(); };
roundsInput.oninput = render;
roundsInput.onfocus = () => roundsInput.select();
for (const b of document.querySelectorAll("[data-rounds]"))
  b.onclick = () => { roundsInput.value = b.dataset.rounds; render(); };
$("stopAuto").onclick = () => {
  if (!state?.plan?.remaining || stale || busy) return;
  transact(session => session.auto.stop(), "Stopped · Unspent USDC returned to your wallet");
};
function topPreview() {
  const plan = state?.plan, input=$("topRounds");
  const rounds = /^\d{1,2}$/.test(input.value) ? BigInt(input.value) : 0n;
  const cost = (plan?.cost || 0n)*rounds;
  const valid = !!(rounds && plan?.remaining && plan.remaining+rounds<=100n);
  set("topPreview", !valid ? "Choose up to "+(plan ? 100n-plan.remaining : 0)+" extra rounds."
    : cost>state.balance ? "Insufficient USDC" : money(cost)+" USDC · "+(plan.remaining+rounds)+" rounds remaining");
  $("topConfirm").disabled = !valid || cost>state.balance || state.paused || state.archive || stale || busy;
  return {cost,rounds};
}
$("topRounds").oninput=topPreview;
$("topUpAuto").onclick=()=>{
  if (!state?.plan?.remaining || !state.v5 || state.archive || state.paused || busy || stale) return;
  const session=chain, plan=state.plan, dialog=$("topDialog");
  const limit=100n-plan.remaining;
  $("topRounds").max=String(limit);
  $("topRounds").value=String(limit<5n ? limit : 5n);
  set("topCost",money(plan.cost)+" USDC per round · Same tiles. Unspent USDC is refundable.");
  topPreview();
  dialog.returnValue="";
  dialog.onclose=()=>{
    if (dialog.returnValue!=="top" || session!==chain || busy || stale) return;
    const {cost,rounds}=topPreview();
    if ($("topConfirm").disabled) return;
    transact(async active=>{
      const {auto,usdc,account}=active;
      const samePlan=async()=>{
        const p=await auto.plan(account);
        if (active!==chain || stale || state.paused || !p.remaining || p.remaining+rounds>100n ||
          p.cost!==plan.cost || String(p.tiles)!==String(plan.tiles)) throw Error("Plan changed. Review remaining rounds.");
      };
      await samePlan();
      if (await usdc.allowance(account,auto.target)!==cost) {
        if (active!==chain) throw Error("Wallet changed");
        await (await usdc.approve(auto.target,cost)).wait();
        await samePlan();
      }
      return auto.topUp(rounds);
    },"AutoMiner funded");
  };
  dialog.showModal();
};
function canManageMining(s) {
  return Boolean(s?.operator && s.v5 && s.account && !s.archive && s.account === chain?.account);
}
function renderMaintenance(s, pending) {
  const allowed = canManageMining(s);
  const action = s?.paused ? "Resume" : "Pause";
  $("ownerControls").hidden = !MAINNET || !allowed;
  $("mineMaintenance").disabled = !MAINNET || !allowed || pending;
  set("mineMaintenance", action + " mining");
  $("maintenance").hidden = !allowed;
  $("maintenance").disabled = !allowed || pending;
  set("maintenance", action);
}
function reviewMaintenance() {
  if (!canManageMining(state) || connecting || busy || stale) return;
  const next=!state.paused, dialog=$("maintDialog"), session=chain;
  if (dialog.open || dialog.onclose) return;
  const account = state.account;
  set("maintTitle",next?"Pause new entries?":"Resume mining?");
  set("maintDetail",next?"Current rounds and draws settle on schedule. Claims, withdrawals and AutoMiner refunds stay open."
    : "New entries will reopen. Existing AutoMiner plans can spend their remaining prepaid rounds.");
  dialog.returnValue="";
  dialog.onclose=function finishReview() {
    if (dialog.onclose !== finishReview) return;
    dialog.onclose = null;
    if (dialog.returnValue!=="confirm" || session!==chain || !canManageMining(state) ||
        state.account!==account || state.paused===next || connecting || busy || stale) return;
    transact(({deployment:d,wallet,mine})=>MAINNET ? mine.setPaused(next)
      : new E.Contract(d.registry,registryABI,wallet).setPaused(d.season,next),
      next?"Maintenance enabled":"Mining resumed");
  };
  dialog.showModal();
}
$("maintenance").onclick = $("mineMaintenance").onclick = reviewMaintenance;

function reviewAuto() {
  if (!autoMode || !state?.account || !state.canDeploy || !planRounds() || !selected.size || busy || stale) return;
  const session = chain, id = state.roundId, periods = planRounds();
  const cost = perTile() * BigInt(selected.size);
  const dialog = $("autoDialog");
  set("autoSummary", money(cost * BigInt(periods)) + " USDC · " + periods + " rounds starting at #" + id);
  set("autoDetail", money(perTile()) + " USDC per tile · " + tileNames([...selected].sort((a,b)=>a-b)));
  dialog.returnValue = "";
  dialog.onclose = () => {
    if (dialog.returnValue !== "start" || session !== chain || !autoMode || busy || stale) return;
    if (state.roundId !== id || !clock || clock.end <= performance.now())
      return toast("Round changed. Review the plan again.");
    deploy();
  };
  dialog.showModal();
}

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const mainReaders = new Map();
let marketBusy = false, marketAt = 0, spotRates = [0n,0n];
async function marketTick() {
  if (document.hidden || marketBusy) return;
  marketBusy = true;
  try {
    for (const host of ["rpc-gel.inkonchain.com","ink-rpc.publicnode.com"]) {
      try {
        if (!mainReaders.has(host)) {
          const request = new E.FetchRequest("https://" + host);
          request.timeout = 5000;
          mainReaders.set(host,new E.JsonRpcProvider(request,57073,{staticNetwork:true}));
        }
        const reader = mainReaders.get(host);
        const view = new E.Contract(STATE_VIEW,
          ["function getSlot0(bytes32) view returns(uint160,int24,uint24,uint24)"],reader);
        const [network, slot] = await Promise.all([reader.send("eth_chainId",[]),view.getSlot0(HKT_POOL)]);
        if (BigInt(network) !== 57073n) continue;
        const price = hktPrice(slot[0]);
        if (MAINNET) {
          // USDC/HKT (6 / 18 decimals), then GEM/HKT (18 / 18).
          // Display and APR only. Never use spot as a transaction bound.
          const [sqrt] = await view.getSlot0(MAINNET.poolId);
          const hkt = slot[0] * slot[0] * 1000000n / (1n << 192n);
          if (!hkt || !sqrt) continue;
          spotRates = [hkt * (1n << 192n) / (sqrt * sqrt), hkt];
        }
        marketAt = Date.now();
        set("hktPrice",price.toFixed(6));
        set("hktSource","USDC · Ink");
        $("hktQuote").title = "HKT / USDC · Uniswap v4 on Ink · " + new Date().toLocaleTimeString();
        return;
      } catch { /* Try the other official public endpoint. */ }
    }
    if (Date.now() - marketAt > 90000) set("hktPrice","—");
    set("hktSource", $("hktPrice").textContent === "—" ? "Offline" : "Stale");
  } finally { marketBusy = false; }
}
function paintPrices(s) {
  const quote = !s || stale ? null : rewardQuote(s.rawGem,s.rawHkt,s.gemRate,s.hktRate);
  const display = quote == null ? "—" : quote > 0 && quote < .000001 ? "<0.000001" :
    quote.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:6});
  set("rewardValue",display);
  set("prizeValue",display);
  set("gemPrice",s?.gemRate && !stale ? (1e18/Number(s.gemRate)).toFixed(6) : "—");
  $("gemQuote").title = MAINNET ? "GEM/HKT × HKT/USDC · Indicative spot before fees and price impact"
    : "GEM has no confirmed live market. This rate is from the test swap contract.";
  $("prizeFill").parentElement.title = s ? quotron(s.rawDraw) + " QUOTRON in vault" : "";
}

let revealTimeout, revealVersion = 0;
function dismissReveal() {
  clearTimeout(revealTimeout);
  $("reveal").hidden = true;
  $("reveal").classList.remove("celebrate");
  document.body.classList.remove("revealing");
  cards.forEach(el=>el.classList.remove("landed","sweep"));
}
$("dismissResult").onclick = $("resultLink").onclick = dismissReveal;
function celebrate(type, value, target, tile = null) {
  dismissReveal();
  const el = $("reveal");
  set("resultType",type);
  set("resultValue",value);
  $("resultLink").href = target;
  set("resultLink",target.startsWith("#explore") ? "Round details ↗" : "View prize ↗");
  el.hidden = false;
  void el.offsetWidth;
  el.classList.add("celebrate");
  document.body.classList.add("revealing");
  if (tile !== null && route === "mine") {
    cards.forEach((card,i) => {
      const distance = Math.hypot(i%5 - tile%5,Math.floor(i/5) - Math.floor(tile/5));
      card.style.setProperty("--delay",Math.round(85*(6-distance))+"ms");
      card.classList.add(i === tile ? "landed" : "sweep");
    });
  }
  if (!reducedMotion.matches) {
    const burst = el.querySelector(".burst");
    burst.replaceChildren();
    for (let i=0;i<18;i++) {
      const shard = document.createElement("i");
      const angle = i*2.4, radius = 40 + (i%6)*12;
      shard.style.setProperty("--dx",Math.cos(angle)*radius+"px");
      shard.style.setProperty("--dy",Math.sin(angle)*radius+"px");
      shard.style.animationDelay = 160 + (i%4)*60 + "ms";
      burst.append(shard);
    }
  }
  revealTimeout = setTimeout(dismissReveal,4800);
}
function revealDraw(s) {
  if (!s?.jackpotWinner || s.drawRefunded) return;
  const mine = s.account?.toLowerCase() === s.jackpotWinner.toLowerCase();
  celebrate("QUOTRON · Draw #" + (s.epoch-1n),mine ? "You won 1 QUOTRON" :
    shortAddr(s.jackpotWinner) + " won 1 QUOTRON","#prize/quotron");
  $("drawStage").classList.remove("paid");
  void $("drawStage").offsetWidth;
  $("drawStage").classList.add("paid");
}
$("replayDraw").onclick = () => revealDraw(state);
function revealRound(r) {
  if (r.voided) return celebrate("Round #" + r.id,"USDC refunded","#explore/"+r.id);
  celebrate("Round #" + r.id + " · Settled","Tile #" + number(r.tile+1) +
    (r.hit ? r.occupied ? " · Motherlode!" : " · Rolled over" : r.occupied ? " won" : " · Empty"),"#explore/"+r.id,r.tile);
}
async function settlementChange(previous, current, session) {
  if (!previous || current.archive || document.hidden) return;
  const version = revealVersion;
  if (current.epoch > previous.epoch) {
    if (current.drawRefunded) celebrate("QUOTRON · Draw #" + (current.epoch-1n),"Draw voided · Power restored","#prize/quotron");
    else revealDraw(current);
    return;
  }
  if (previous.latest >= current.latest || route !== "mine") return;
  const [row] = await rounds(session,current.latest,1);
  if (row && session === chain && version === revealVersion && state.latest === current.latest && route === "mine") revealRound(row);
}
function paintDraw() {
  if (route !== "prize") return;
  const s = state;
  const remaining = s?.jackpotOpen ? Math.max(0, Math.ceil((s.drawEnd-performance.now())/1000)) : 0;
  const locked = !!s?.jackpotOpen && !remaining;
  $("drawStage").classList.toggle("drawing",locked && !stale);
  $("drawStage").classList.toggle("counting",remaining > 0);
  $("replayDraw").hidden = !s?.jackpotWinner || s.drawRefunded || !!s.jackpotOpen;
  set("drawPhase",!s || stale ? "QUOTRON" : locked ? "Entries locked" : remaining ? "Draw closes in" :
    s.drawRefunded ? "Last draw voided" : s.jackpotWinner ? "Last draw · Winner" : "Next draw");
  set("drawCounter",!s || stale ? "—" : locked ? "Verifying draw…" : remaining ?
    number(Math.floor(remaining/60))+":"+number(remaining%60) :
    s.drawRefunded ? "Power restored" : s.jackpotWinner ? shortAddr(s.jackpotWinner) :
    s.jackpotBal>=1 ? "Waiting for entry" : "Filling vault");
  if (s?.jackpotOpen) set("drawStatus", locked ? "Awaiting Quicknet" : "Closes in " + remaining + "s");
  if (locked && s.account) $("enterDraw").disabled = true;
}

// This shortcut only locates the existing button. It never requests a signature.
const settlementLink = document.createElement("a");
settlementLink.href = "#mine";
settlementLink.onclick = event => {
  event.preventDefault();
  const target = $("resolveRound");
  if (target.hidden || target.disabled) return;
  target.scrollIntoView({block:"center"});
  target.focus({preventScroll:true});
};
function renderSettlement(s, pending, queued) {
  const stage = !stale && s?.settlement;
  const button = $("resolveRound");
  button.hidden = !stage?.button;
  button.disabled = pending || button.hidden;
  set("resolveRound", stage?.button);
  const history = stale ? "Reconnecting · Checking round status" :
    stage ? "Round #" + s.roundId + " · " + stage.label : describeHistory(s) + queued;
  set("exploreTimeline", history);
  if (!stage?.button || pending) {
    set("mineTimeline", stage?.guide || history);
    return;
  }
  const timeline = $("mineTimeline");
  if (settlementLink.parentNode !== timeline) {
    timeline.replaceChildren(document.createTextNode(""), settlementLink);
  }
  timeline.firstChild.data = stage.guide + " ";
  settlementLink.textContent = stage.button + " ↓";
}

function render() {
  const s = state;
  renderBoard();
  const total = perTile() * BigInt(selected.size);
  const logged = !!s?.account;
  $("amt").setAttribute("aria-invalid", amtInput.value && !perTile() ? "true" : "false");
  $("amountError").hidden = !amtInput.value || !!perTile();
  const status = s?.status || "Offline";
  const draw = s?.jackpotBal;
  $("selection").title = "Total cost: " + usdc(total) + " USDC";
  set("roundLabel", "Round " + (s?.roundId || "—"));
  set("roundStatus", status);
  document.body.classList.toggle("live", !!s && !stale && !s.archive);
  drawClock();
  set("volume", s ? label(s.volume) : "—");
  set("myTotal", logged ? label(s.personal) : "—");
  set("players", s?.players);
  set("minerWord", s?.players === 1n ? "miner" : "miners");
  set("selection", selected.size + " / 25 tiles");
  set("count", selected.size);
  $("all").setAttribute("aria-pressed",String(selected.size === 25));
  set("all", selected.size === 25 ? "Deselect all" : "Select all");
  set("usdcBalance", logged ? label(usdc(s.balance)) : "—");
  set("modeBadge", s?.mode || "Offline");
  set("accountLine", connecting ? "Connecting…" : logged ? shortAddr(s.account) : "Connect wallet");
  for (const id of ["gemBal", "stakedBal", "usdcClaim", "hktClaim"])
    set(id, logged ? label(s[id]) : "—");
  set("burnedBal", logged && s.hasBurn ? label(E.formatEther(s.burned)) : "—");
  for (const id of ["potGem", "motherlode"]) set(id, label(s?.motherlode, 4));
  for (const id of ["potHkt", "motherlodeHkt"]) set(id, label(s?.motherlodeHkt, 4));
  paintPrices(s);
  set("drawBal", s ? quotron(s.rawDraw) : "—");
  set("jackpotBal", s ? quotron(s.rawDraw,true) : "—");
  for (const id of ["prizeFill", "jackpotFill"])
    $(id).style.width = Math.min(100, Number(draw || 0) * 100) + "%";
  set("emission", label(s?.emission, 6));
  const stage = (MAINNET ? [1.2, 0.6, 0.3, 0.15, 0.075, 0.0375] : [
    1.2, 0.9, 0.675, 0.50625, 0.3796875, 0.284765625, 0.21357421875, 0.1601806640625, 0.12,
  ]).findIndex((x) => x === Number(s?.rate));
  document.querySelectorAll(".histogram i").forEach((el, i) => el.classList.toggle("lit", i === stage));
  if (!chain?.rollRow) set("motherResult", s?.motherlodeHit);
  set("odds", "1 / 625");
  set("drawStatus", !s ? "—" : s.jackpotOpen
    ? s.locked ? "Entries closed" : "Closes in " + (s.drawClose - s.now) + "s"
    : draw >= 1 ? "Waiting for first entry" : "Filling · entries open");
  set("lastWinner", s?.jackpotWinner ? shortAddr(s.jackpotWinner) : "—");
  $("lastWinner").title = s?.jackpotWinner || "";
  set("ticketShare", logged ? share(s.weight, s.totalWeight) : "—");
  const pending = busy || connecting || stale;
  const queued = s?.allocating ? " · HKT allocation pending" : s?.buys ?
    (s.purchasesPaused ? " · Purchases paused" : " · Token swaps pending") : "";
  renderSettlement(s, pending, queued);
  if (MAINNET) {
    const known = s && !stale;
    $("purchaseNote").hidden = Boolean(known && !s.purchasesPaused);
    set("purchaseStatus",known ? "Purchases paused" : "Checking purchase status");
    set("purchaseDetail",known
      ? "The mine holds USDC budgets for HKT rewards, GEM buybacks and QUOTRON until valid onchain quotes are available."
      : "HKT rewards, GEM buybacks and QUOTRON purchases may be paused.");
  }
  renderMaintenance(s, pending);
  $("maintNote").hidden = !s?.paused;
  set("maintNote", s?.paused ? "Maintenance · New entries paused. Settlement, claims, unstaking and AutoMiner refunds remain available." : "");
  set("boostStatus",s?.v5 ? s.boost>0n ? "2× Power · "+s.boost+" settled rounds left" : "A Motherlode payout starts 240 rounds of 2× Power." : "");
  renderGemClaim(logged ? s.gemQuote : null);
  if (!MAINNET) {
    $("resetSeason").hidden = !s?.operator;
    $("resetSeason").disabled = pending || !s?.resetReady;
    $("resetSeason").title = s?.resetReady ? "Start fresh test contracts" : "Wait for settlement, draws and swaps";
  }
  $("connectBtn").disabled = busy || connecting;
  const amount = powerAmount();
  const valid = logged && !s.paused && !s.archive && amount > 0n && amount <= s.power && !s.locked;
  set("epoch", s ? "#" + s.epoch : "—");
  set("entered", logged ? label(usdc(s.weight)) + " / " + label(usdc(s.totalWeight)) : "—");
  set("powerStreak", logged ? s.streak + " / 100" : "—");
  set("powerLedger", logged ? label(usdc(s.power)) : "—");
  set("availablePower", logged ? label(usdc(s.power)) : "—");
  set("powerPreview", valid ? share(s.weight + amount, s.totalWeight + amount) : "—");
  set("enterDraw", !logged ? "Connect wallet" : s.locked ? "Draw locked" : busy ? "Please wait…" : "Enter draw #" + s.epoch);
  $("enterDraw").disabled = pending || (logged && !valid);
  $("powerAmt").disabled = pending || !!s?.locked;
  document.querySelectorAll("#maxPower, [data-power]").forEach(b => b.disabled = pending || !logged || !s.power || s.locked);
  set("entryNote", !logged ? "Mine to earn Power. Entries are final." : s.locked ? "Waiting for settlement. Your unused Power carries forward."
    : !s.power ? "Play a round on Mine to earn Power." : amount > s.power ? "Amount exceeds available Power."
    : $("powerAmt").value && !amount ? "Enter a positive amount with up to six decimals."
    : "Power is spent on this draw. Your share can change before close.");
  if (!MAINNET) {
    $("faucet").hidden = !logged || s.archive || !s.faucet;
    $("faucet").disabled = pending;
  }
  const drawDue = s?.drawBeacon ? beaconTime(s.drawBeacon) : Infinity;
  $("resolveDraw").hidden = stale || !s || s.now < drawDue;
  $("resolveDraw").disabled = pending;
  set("resolveDraw", !logged ? "Connect to settle" : s.now > drawDue + s.timeout
    ? "Void & restore Power" : "Submit Quicknet proof #" + s.drawBeacon);
  $("amt").disabled = busy;
  $("stakeAmt").disabled = busy;
  $("minus").disabled = busy || !selected.size;
  $("plus").disabled = busy || selected.size === 25;
  $("clear").disabled = busy || !selected.size;
  $("random").disabled = $("all").disabled = busy;
  document.querySelectorAll("[data-amount]").forEach((b) => {
    b.classList.toggle("on", Number(b.dataset.amount) === Number(amtInput.value));
    b.disabled = busy;
  });
  $("amtMax").disabled = !logged || pending;
  $("stakeAmtMax").disabled = !logged || pending;
  const periods = renderPlan(s,total,pending);
  const belowMinimum = MAINNET && perTile() < BigInt(MAINNET.minimum);
  const insufficient = logged && total * BigInt(periods) > s.balance;
  const alreadyRan = autoMode && logged && s.plan?.last > 0n && s.plan.last === BigInt(s.roundId);
  set(
    "deploy",
    pending
      ? "Please wait…"
      : !logged
        ? "Connect wallet"
        : !s.canDeploy || alreadyRan
          ? "Waiting for next round"
          : belowMinimum ? "Minimum 0.01 USDC per tile" : insufficient
            ? "Insufficient USDC"
            : autoMode ? "Start AutoMiner" : "Deploy USDC",
  );
  $("deploy").disabled = pending || (logged && (!s.canDeploy || !total || !periods || alreadyRan || insufficient || belowMinimum));
  paintClaim(s, logged, pending);
  if (s?.paused) {
    set("deploy","Mining paused");
    $("deploy").disabled = true;
    $("enterDraw").disabled = true;
    set("enterDraw","Draw entries paused");
  }
  set("stakeBtn", s?.paused ? "Paused" : logged ? "Stake" : "Connect wallet");
  $("stakeBtn").disabled = pending || !!s?.paused || !!s?.archive;
  if (s?.archive) {
    set("deploy", "Archived · Claims only");
    $("deploy").disabled = true;
    $("enterDraw").disabled = true;
    set("enterDraw", "Archived");
  }
  if (s?.account && clock && clock.end <= performance.now()) $("deploy").disabled = true;
  $("unstakeAll").disabled = $("unstakeBtn").disabled = pending || !logged || !s.stakedRaw;
  paintStake();
  paintDraw();
}
let connecting = false;
async function loadDeployment() {
  const runtime = await loadRuntimeConfig();
  const file = runtime.deploymentFile || "./deployments/local.json";
  try {
    const res = await fetch(file, { cache: "no-store" });
    if (!res.ok) return { ...runtime, ready: false };
    const deployment = await res.json();
    return {
      ...runtime,
      ...deployment,
      rpcUrl: deployment.rpcUrl || runtime.rpcUrl,
      chainId: Number(deployment.chainId || runtime.chainId),
      allowLocalMiner: Boolean(
        deployment.allowLocalMiner ??
          runtime.allowLocalMiner ??
          Number(deployment.chainId || runtime.chainId) === 31337,
      ),
    };
  } catch {
    return { ...runtime, ready: false };
  }
}

const registryABI = [
  "function setPaused(uint256,bool)",
  "function season() view returns(uint256)", "function operator() view returns(address)",
  "function mines(uint256) view returns(address)", "function reset(uint256) returns(address)"
];
const query = new URLSearchParams(location.search);
let publicRPC, stale = false, lastGood = 0, failures = 0, clock, boundary = "";
const readRPC = (d) => {
  if (!publicRPC) {
    const req = new E.FetchRequest(d.rpcUrl);
    req.timeout = 5000;
    publicRPC = new E.JsonRpcProvider(req, Number(d.chainId), { staticNetwork: true });
  }
  return publicRPC;
};

// Only read requests may fail over. All signatures stay with the injected wallet.
async function publicRead(d, read) {
  const current = readRPC(d);
  try { return await read(current); }
  catch (error) {
    if (Number(d.chainId) !== (MAINNET ? 57073 : 763373) || error.code === "CALL_EXCEPTION") throw error;
    if (current !== publicRPC) return read(publicRPC);
    const secondary = MAINNET?.secondary ?? "https://rpc-qnd-sepolia.inkonchain.com";
    const url = current._getConnection().url.startsWith(secondary) ? d.rpcUrl : secondary;
    const req = new E.FetchRequest(url);
    req.timeout = 5000;
    const other = new E.JsonRpcProvider(req, d.chainId, {staticNetwork:true});
    if (BigInt(await other.send("eth_chainId", [])) !== BigInt(d.chainId)) throw Error("Wrong network");
    const value = await read(other);
    publicRPC = other;
    return value;
  }
}

const MULTICALL = "0xcA11bde05977b3631167028862bE2a173976CA11";
async function batch(session, calls) {
  if (!calls.length) return [];
  if (Number(session.deployment.chainId) === 31337)
    return Promise.all(calls.map(([c, method, ...args]) => method==="unrefinedPrincipal"
      ? c[method](...args).catch(()=>null) : c[method](...args)));
  const mc = new E.Contract(MULTICALL,
    ["function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[])"],
    readRPC(session.deployment));
  const data = calls.map(([c, method, ...args]) =>
    [c.target, method==="unrefinedPrincipal", c.interface.encodeFunctionData(method, args)]);
  const results = await publicRead(session.deployment, rpc=>mc.connect(rpc).aggregate3.staticCall(data));
  return results.map((r,i) => {
    const [c, method] = calls[i];
    if (method==="unrefinedPrincipal" && (!r.success || r.returnData==="0x")) return null;
    const decoded = c.interface.decodeFunctionResult(method, r.returnData);
    return decoded.length === 1 ? decoded[0] : decoded;
  });
}

async function chooseSeason(d) {
  if (!d.ready || !d.registry) return d;
  const network = await publicRead(d,rpc=>rpc.send("eth_chainId",[]));
  if (BigInt(network) !== INK_SEPOLIA_CHAIN_ID) throw Error("Wrong test network");
  const rpc = readRPC(d);
  const registry = new E.Contract(d.registry, registryABI, rpc);
  const v2 = new E.Contract("0x76cc80A2143597Db8719CFF4359B79cD41a43Ee8",registryABI,rpc);
  const ctx = {deployment:d};
  const v4 = new E.Contract("0x4566e2942516c12b3b5FAfb9Df9C1D8a28F24b4F",registryABI,rpc);
  const v3 = new E.Contract("0xaa50dB5eF53b8D41cF1D5fFcb557DD2C5719Cc4D",registryABI,rpc);
  const [latest, operator, oldCount, v3Count=0n, v4Count=0n] = await batch(ctx, [[registry,"season"],[registry,"operator"],
    [v2,"season"],...(d.version>=4 ? [[v3,"season"]] : []),...(d.version===5 ? [[v4,"season"]] : [])]);
  const requested = query.get("season");
  const legacy = requested === "v1";
  const previous = /^v[234]-\d+$/.test(requested) ? Number(requested.slice(3)) : 0;
  const isV2 = previous > 0 && requested.startsWith("v2-") && previous <= Number(oldCount);
  const isV3 = previous > 0 && requested.startsWith("v3-") && previous <= Number(v3Count);
  const isV4 = previous > 0 && requested.startsWith("v4-") && previous <= Number(v4Count);
  const index = Number(requested);
  const season = isV2 || isV3 || isV4 ? previous : Number.isSafeInteger(index) && index > 0 && index <= Number(latest) ? index : Number(latest);
  const archive = legacy || isV2 || isV3 || isV4 || season !== Number(latest);
  const menu = $("seasons");
  menu.replaceChildren(new Option("Live · Season " + latest, ""));
  for (let i = Number(latest)-1; i > 0; i--) menu.add(new Option("Season " + i, i));
  for (let i = Number(v4Count); i > 0; i--) menu.add(new Option("V4 · Season " + i, "v4-" + i));
  for (let i = Number(v3Count); i > 0; i--) menu.add(new Option("V3 · Season " + i, "v3-" + i));
  for (let i = Number(oldCount); i > 0; i--) menu.add(new Option("V2 · Season " + i, "v2-" + i));
  menu.add(new Option("Original V1", "v1"));
  menu.value = legacy ? "v1" : isV2 || isV3 || isV4 ? requested : archive ? String(season) : "";
  menu.onchange = () => location.assign((menu.value ? "?season=" + menu.value : "./") + "#mine");
  $("archives").hidden = false;
  $("archiveNote").hidden = !archive;
  if (legacy) {
    const res = await fetch("./deployments/legacy.json", {cache:"no-store"});
    if (!res.ok) throw Error("Archive unavailable");
    const old = await res.json();
    if (old.mine.toLowerCase() !== "0x4400c5c045909dbf49f1c573b13491732bbbdd41") throw Error("Wrong V1");
    return {...old, legacy, archive};
  }
  const source = isV2 ? v2 : isV3 ? v3 : isV4 ? v4 : registry;
  const [mine] = await batch(ctx,[[source,"mines",season]]);
  const fields = {usdc:"usdc",gameToken:"gameToken",hkt:"hkt",quotron:"quotron",vault:"prizeVault",swap:"swapAdapter",verifier:"verifier"};
  if (!isV2) fields.autoMiner = "autoMiner";
  const contract = new E.Contract(mine,Object.values(fields).map(m=>"function "+m+"() view returns(address)"),rpc);
  const values = await batch(ctx,Object.values(fields).map(m=>[contract,m]));
  const {burnPool,useBurnSink,startedAt,deployedAtBlock,...base} = d;
  const config = isV2 || isV3 || isV4 ? {...base,version:isV2 ? 2 : isV3 ? 3 : 4} : season === 1 ? d : base;
  return {...config,registry:source.target,autoMiner:null,...Object.fromEntries(Object.keys(fields).map((key,i)=>[key,values[i]])),mine,season,operator,archive};
}

function calibrate(session, id, deadline, now, received, duration, active, processing) {
  if (session.deployment.archive || !deadline) { clock = null; return; }
  const sample = received + (deadline-now)*1000;
  const same = clock?.session === session && clock.deadline === deadline;
  // Smooth out RPC jitter without allowing the dial to run backwards at a poll.
  const end = same && Math.abs(clock.end-sample)<1800
    ? clock.end + Math.min(0, Math.max(-80, (sample-clock.end)*0.15)) : sample;
  clock = {session,id:Number(id),deadline,end,duration:duration*1000,active,processing};
}

function drawClock() {
  if (!clock || !state || stale || clock.session !== chain) {
    $("lockLine").hidden = true;
    document.body.classList.remove("settling");
    if (stale) set("roundStatus", "Reconnecting");
    document.body.classList.remove("closing");
    set("timer", "--:--");
    $("timeArc").style.strokeDashoffset = 100;
    return;
  }
  const {left,seconds,status} = phase(clock,performance.now());
  set("timer", number(Math.floor(seconds/60)) + ":" + number(seconds%60));
  set("roundLabel", "Round " + clock.id);
  set("roundStatus",state.settlement?.status || status);
  const waiting = left === 0;
  if ($("lockLine").hidden === waiting) {
    $("lockLine").hidden = !waiting;
    document.body.classList.toggle("settling",waiting);
  }
  if (waiting) set("lockText", state.settlement?.label ||
    (clock.active ? "Checking round status" : "Checking next window"));
  document.body.classList.toggle("closing", seconds > 0 && seconds <= 5);
  $("timeArc").style.strokeDashoffset = 100 - 100*Math.min(1,left/clock.duration);
  if (waiting) {
    if (state.account) $("deploy").disabled = true;
    const key = clock.session.deployment.mine + "/" + clock.id;
    if (boundary !== key) { boundary = key; queueMicrotask(poll); }
  }
}
function animateClock() {
  // render() handles chain changes. A closed dial needs no animation frames.
  if (!document.hidden && route === "mine" && clock && !stale && $("lockLine").hidden) drawClock();
  if (!document.hidden && route === "prize") paintDraw();
  requestAnimationFrame(animateClock);
}
function markFailure() {
  failures++;
  if (failures >= 3 || (lastGood && performance.now()-lastGood > 12000)) {
    stale = true;
    banner(MAINNET ? "Reconnecting to Ink · Transactions paused until synced" : "Reconnecting to Ink Sepolia · Transactions paused until synced");
    render();
  }
}
async function poll() {
  if (document.hidden || busy || connecting) return;
  if (!chain) return boot();
  try { await refreshChain(); } catch { markFailure(); }
}

function chainIdHex(chainId) {
  return `0x${BigInt(chainId).toString(16)}`;
}

async function loadRuntimeConfig() {
  if (window.INKMINE_CONFIG) return window.INKMINE_CONFIG;
  // The public manifest already contains the RPC and chain metadata. Porkbun
  // closes connections to /config.json, so reserve that path for local development.
  if (!loopback) return {
    environment: "ink-sepolia",
    deploymentFile: "./deployments/ink-sepolia.json",
    allowLocalMiner: false,
    chainId: 763373,
  };
  try {
    const res = await fetch("./config.json", { cache: "no-store" });
    if (res.ok) return await res.json();
  } catch {
    // Local development can fall back to the default Anvil endpoint.
  }
  return {
    environment: "local",
    deploymentFile: "./deployments/local.json",
    allowLocalMiner: true,
    chainId: 31337,
    rpcUrl: "http://127.0.0.1:8545",
    chainName: "Anvil",
    blockTimeSeconds: 1,
  };
}

function assertPlayableDeployment(deployment) {
  if (!deployment || deployment.ready === false || !deployment.mine) {
    throw new Error("This frontend is not pointed at a live deployment yet");
  }
  if (!loopback && (BigInt(deployment.chainId) !== INK_SEPOLIA_CHAIN_ID || deployment.allowLocalMiner))
    throw Error("Public builds only support Ink Sepolia");
  if (![LOCAL_CHAIN_ID, INK_SEPOLIA_CHAIN_ID].includes(BigInt(deployment.chainId))) {
    throw new Error("Only local and Ink Sepolia deployments are enabled");
  }
}

async function connectLocal(deployment) {
  assertPlayableDeployment(deployment);
  if (!deployment.allowLocalMiner || BigInt(deployment.chainId) !== LOCAL_CHAIN_ID) {
    throw new Error("Connect an injected wallet for this network");
  }
  const ethers = window.ethers;
  const abi = await (await fetch("./abi/InkGridMine.json?v=7")).json();
  const provider = new ethers.JsonRpcProvider(deployment.rpcUrl);
  if ((await provider.getNetwork()).chainId !== LOCAL_CHAIN_ID) throw new Error("Local RPC chain mismatch");
  await provider.getBlockNumber();
  if (!loopback) throw Error("Local wallet disabled");
  const { ANVIL_KEY } = await import("./anvil-local.mjs");
  const wallet = new ethers.Wallet(ANVIL_KEY, provider);
  const mine = new ethers.Contract(deployment.mine, abi, wallet);
  const vault = new ethers.Contract(
    deployment.vault,
    ["function quotronBalance() view returns (uint256)"],
    provider,
  );
  const usdc = new ethers.Contract(deployment.usdc, USDC_ABI, wallet);
  const gem = new ethers.Contract(deployment.gameToken, GEM_ABI, wallet);
  deployment.autoMiner = await mine.autoMiner();
  chain = { ethers, provider, wallet, mine, vault, usdc, gem, deployment, kind: "local miner" };
}

async function connectInjected(deployment, injected, expectedAddress) {
  assertPlayableDeployment(deployment);
  if (!injected) throw new Error("No injected wallet");
  const ethers = window.ethers;
  const abi = await (await fetch("./abi/InkGridMine.json?v=7")).json();
  let provider = new ethers.BrowserProvider(injected);
  if (!expectedAddress) await provider.send("eth_requestAccounts", []);
  const expected = BigInt(deployment.chainId);
  const network = await provider.getNetwork();
  if (network.chainId !== expected) {
    const hexId = chainIdHex(expected);
    try {
      await injected.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: hexId }],
      });
    } catch (err) {
      if (expected === (MAINNET ? 57073n : INK_SEPOLIA_CHAIN_ID) && Number(err.code) === 4902) {
        await injected.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: hexId,
              chainName: deployment.chainName || "Ink Sepolia",
              nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
              rpcUrls: [deployment.rpcUrl],
              blockExplorerUrls: deployment.explorer ? [deployment.explorer] : [],
            },
          ],
        });
      } else {
        throw new Error(`Switch the wallet to chain ${deployment.chainId}`);
      }
    }
  }
  provider = new ethers.BrowserProvider(MAINNET ? guardedWallet(injected) : injected);
  if ((await provider.getNetwork()).chainId !== expected)
    throw new Error("Wallet network does not match deployment");
  if (MAINNET) await checkRuntime(provider);
  const signer = await provider.getSigner(expectedAddress);
  if (expectedAddress && (await signer.getAddress()).toLowerCase() !== expectedAddress.toLowerCase())
    throw Error("Email wallet address changed");
  const mine = new ethers.Contract(deployment.mine, abi, signer);
  if (expected === LOCAL_CHAIN_ID) deployment.autoMiner = await mine.autoMiner();
  const vault = new ethers.Contract(
    deployment.vault,
    ["function quotronBalance() view returns (uint256)"],
    provider,
  );
  const usdc = new ethers.Contract(deployment.usdc, USDC_ABI, signer);
  const gem = new ethers.Contract(deployment.gameToken, GEM_ABI, signer);
  return {
    ethers,
    provider,
    wallet: signer,
    mine,
    vault,
    usdc,
    gem,
    deployment,
    kind: "wallet",
    account: await signer.getAddress(),
  };
}

const BURN_ABI = [
  "function mine() view returns(address)", "function gameToken() view returns(address)",
  "function usdc() view returns(address)", "function useBurnSink() view returns(bool)",
  "function burnedOf(address) view returns(uint256)", "function earned(address) view returns(uint256)",
  "function totalBurned() view returns(uint256)", "function totalFundedUsdc() view returns(uint256)",
  "function burn(uint256)", "function claim()"
];

async function attachBurnPool(session) {
  if (session.hasBurn != null) return;
  const {deployment:d, mine, wallet, provider} = session;
  if (d.version !== 4 && d.version !== 5 && BigInt(d.chainId) !== LOCAL_CHAIN_ID) {
    session.hasBurn = false;
    return;
  }
  const [address] = await batch(session, [[mine,"burnPool"]]);
  const pool = new E.Contract(address, BURN_ABI, wallet || provider);
  const [owner, gem, usd, sink] = await batch(session,
    ["mine","gameToken","usdc","useBurnSink"].map(method=>[pool,method]));
  if (owner !== E.getAddress(d.mine) || gem !== E.getAddress(d.gameToken) || usd !== E.getAddress(d.usdc) ||
      (d.burnPool && E.getAddress(d.burnPool) !== address) || (d.useBurnSink != null && d.useBurnSink !== sink))
    throw Error("Wrong Burn pool for this season");
  if (!MAINNET) {
    d.burnPool = address;
    d.useBurnSink = sink;
  }
  session.burnPool = pool;
  session.hasBurn = true;
}

// APR uses historical blocks. Slow archive nodes must never block live rounds or claims.
function refreshRates(session, s) {
  $("poolRates").hidden = $("refineApr").hidden = !session.hasBurn;
  if (!session.hasBurn) return;
  if (session.readingRates || Date.now() < (session.rateNext ?? 0)) return;
  const paint = result => {
    if (session !== chain) return;
    for (const kind of ["stake","burn","refine"]) renderApr($(kind+"Apr"),kind,result);
  };
  if (!session.rateNext) paint(null);
  session.readingRates = true;
  const d = session.deployment;
  publicRead(d, rpc=>loadApr({ethers:E, rpc, mine:session.mine, pool:session.burnPool,
    chainId:d.chainId, gemRate:s.gemRate})).then(result=>{
    session.rateNext = Date.now()+(MAINNET && !s.gemRate ? 30000 : APR_REFRESH_MS);
    paint(result);
  }).catch(()=>{
    session.rateNext = Date.now()+30000;
    paint(false);
  }).finally(()=>{ session.readingRates = false; });
}

function claimHasBalance(kind, s) {
  if (!s) return false;
  if (kind === "usdc") return Number(s.usdcClaim) > 0;
  if (kind === "hkt") return Number(s.hktClaim) > 0;
  if (kind === "gem") return Number(s.gemQuote?.gross) > 0;
  return ["usdc", "gem", "hkt"].some((name) => claimHasBalance(name, s));
}

function claimReady(kind, s, logged, pending) {
  if (pending || !logged || !s) return false;
  if ((kind === "all" || kind === "gem") && s.processing) return false;
  return claimHasBalance(kind, s);
}

function paintClaim(s, logged, pending) {
  for (const button of document.querySelectorAll("#claimKind [data-claim]")) {
    button.setAttribute("aria-pressed", String(button.dataset.claim === claimKind));
    button.disabled = pending;
  }
  set("claim", pending ? "Please wait…" : claimButtonLabel(claimKind));
  $("claim").disabled = !claimReady(claimKind, s, logged, pending);
}

function renderGemClaim(quote) {
  const combined=Boolean(quote && !quote.split);
  $("refinedRow").hidden=combined;
  set("unrefinedLabel",combined ? "Pending GEM" : "Unrefined GEM");
  for(const [id,amount] of [["unrefined",quote?.split?.unrefined ?? quote?.gross],["refined",quote?.split?.refined],
    ["gemClaimFee",quote?.fee],["gemClaimNet",quote?.net]]) {
    const exact=amount==null ? "" : E.formatEther(amount);
    set(id,exact ? label(exact,6) : "—");
    $(id).title=exact;
  }
  set("gemClaimNote",quote?.note || "Connect a wallet to preview your GEM claim.");
}

function loadLegacyBreakdown(session, account, gross) {
  if (session.readingSplit || gross===0n) return;
  session.readingSplit=true;
  const d=session.deployment;
  legacyRefineSplit({ethers:E, provider:readRPC(d), mine:d.mine, account, gross, fromBlock:d.deployedAtBlock ?? null})
    .then(split=>{
      if (!split || chain!==session || state?.account!==account || state.gemQuote?.gross!==gross) return;
      session.split={account,gross,value:split};
      state.gemQuote=gemQuote(gross,null,5,split);
      renderGemClaim(state.gemQuote);
    }).catch(()=>{}).finally(()=>{ session.readingSplit=false; });
}

async function refreshChain() {
  if (!chain || busy || refreshInFlight) return;
  refreshInFlight = true;
  const session = chain;
  const version = connectionVersion;
  try {
    const { ethers, wallet, mine, vault, deployment:d } = session;
    const account = session.account || wallet?.address || E.ZeroAddress;
    session.account = account;
    const hasWallet = session.kind !== "reader";
    const registry = !MAINNET && d.registry && new E.Contract(d.registry,registryABI,readRPC(d));
    if (BigInt(d.chainId)===LOCAL_CHAIN_ID) d.version=5;
    const v5=d.version===5;
    // Only query owner status for the account accepted by the pinned wallet guard.
    const ownerCandidate = MAINNET && hasWallet && account.toLowerCase() === d.admin.toLowerCase();
    if (MAINNET) session.height ??= new E.Contract(MULTICALL, ["function getBlockNumber() view returns(uint256)"]);
    const started = performance.now();
    const [roundId,roundOpen,rewardPool,motherlode,motherlodeHkt,jackpotOpen,lastWinner,roundBlocks,
      upkeep,vaultBal,poolRaw,emission,rate,epoch,drawCloseRaw,timeout,...remainingCalls] =
      await batch(session,[
        ...["roundId","roundOpen","rewardPool","motherlodePot","motherlodeHktPot","jackpotDrawOpen",
          "lastJackpotWinner","roundBlocks","upkeep"].map(method=>[mine,method]),
        [vault,"quotronBalance"],...["totalStaked","currentRoundEmission","currentEmissionRate",
          "jackpotFillEpoch","drawClosesAt","revealTimeout"].map(method=>[mine,method]),
        ...(v5 ? [[mine,"paused"],[mine,"powerBoostRemaining"]] : []),
        ...(!d.legacy ? [[mine,"currentWindow"]] : []),
        ...(MAINNET ? [[mine,"purchasesPaused"],[mine,"endBlock"],[session.height,"getBlockNumber"]] : []),
        ...(v5 ? [[mine,"refunding"]] : []),
        ...(ownerCandidate ? [[mine,"owner"],[mine,"retired"]] : []),
        ...(registry ? [[registry,"season"]] : [])
      ]);
    const [paused,boost]=v5 ? remainingCalls.splice(0,2) : [false,0n];
    const windowData = d.legacy ? null : remainingCalls.shift();
    const [purchasesPaused,endBlock,block] = MAINNET ? remainingCalls.splice(0,3) : [false];
    const refunding = v5 && remainingCalls.shift();
    const [owner, retired] = ownerCandidate ? remainingCalls.splice(0,2) : [];
    const [season] = remainingCalls;
    const received = (started + performance.now())/2;
    if (chain !== session || version !== connectionVersion || busy) return;
    if (registry && !d.archive && Number(season) !== d.season) { location.replace("./"); return; }
    const [nowRaw, mineBeacon, drawBeacon, processing, buys, allocating] = upkeep;
    const now = Number(nowRaw);
    // Repeated successful responses from a frozen endpoint are stale too.
    if (MAINNET && session.lastTimestamp != null && (now < session.lastTimestamp ||
        (now === session.lastTimestamp && performance.now() - lastGood > 12000))) {
      throw Error("Stale Ink block");
    }
    const [displayId,closesAt,played] = windowData || [roundId,0n,roundId];
    const latest = Number(played)-(roundOpen ? 1 : 0);
    const showBoard = roundOpen || (d.archive && roundId>0n);
    const showResult = !roundOpen && roundId>0n;
    if (!MAINNET) session.swap ??= new E.Contract(d.swap,["function tokensPerUsdc(address) view returns(uint256)"],session.provider);
    await attachBurnPool(session);
    const calls = [[mine,"epochTotalWeight",epoch],[mine,"drawVoided",epoch-1n]];
    if (!MAINNET) calls.push([session.swap,"tokensPerUsdc",d.gameToken],[session.swap,"tokensPerUsdc",d.hkt]);
    if (showBoard) calls.push(...["getTileTotals","getTileMinerCounts","roundMinerCount","roundDeployed"]
      .map(method=>[mine,method,roundId]));
    if (showResult) calls.push(...["roundSettled","winningTileOf","motherlodeHitOf"].map(method=>[mine,method,roundId]));
    if (hasWallet) {
      calls.push(...["usdcClaimable","unrefinedOf","hktClaimable","stakedOf","stakingRewardOf",
        "availablePower","streakOf"].map(method=>[mine,method,account]), [mine,"ticketWeight",epoch,account],
        [session.gem,"balanceOf",account],[session.usdc,"balanceOf",account]);
      if (!MAINNET && d.mock) calls.push([session.usdc,"faucetUsed",account]);
      if (showBoard) calls.push([mine,"getMinerTileDeploys",roundId,account],[mine,"minerRoundDeploy",roundId,account]);
    }
    if (hasWallet && d.autoMiner) {
      session.auto ??= new E.Contract(d.autoMiner,AUTO_ABI,wallet);
      calls.push([session.auto,"plan",account]);
    }
    if (session.hasBurn) {
      const pool = session.burnPool;
      calls.push([mine,"totalStakingFundedUsdc"],[pool,"totalFundedUsdc"],[pool,"totalBurned"]);
      if (hasWallet) calls.push([pool,"burnedOf",account],[pool,"earned",account]);
    }
    if (hasWallet) {
      session.basis ??= new E.Contract(d.mine,["function unrefinedPrincipal(address) view returns(uint256)"],session.provider);
      calls.push([session.basis,"unrefinedPrincipal",account]);
    }
    const values = await batch(session, calls);
    const principal=hasWallet ? values.pop() : null;
    if (MAINNET && hasWallet && principal == null) throw Error("Unable to verify Unrefined GEM");
    const burnYield = session.hasBurn && hasWallet ? usdc(values.pop()) : "0";
    const burned = session.hasBurn && hasWallet ? values.pop() : 0n;
    const poolBurned = session.hasBurn ? values.pop() : 0n;
    const burnFunds = session.hasBurn ? values.pop() : 0n;
    const stakeFunds = session.hasBurn ? values.pop() : 0n;
    const plan = session.auto ? values.pop() : null;
    const [totalWeight,drawRefunded] = values.splice(0,2);
    const [gemRate,hktRate] = MAINNET ? (Date.now()-marketAt < 90000 ? spotRates : [0n,0n]) : values.splice(0,2);
    const [totals,counts,players=0n,volume=0n] = showBoard ? values.splice(0,4) : [];
    const [settled,winning,motherHit] = showResult ? values.splice(0,3) : [];
    const [usdcClaim=0n,unrefined=0n,hktClaim=0n,stakedBal=0n,stakeYield=0n,power=0n,streak=0n,
      weight=0n,gemBal=0n,balance=0n] = values.splice(0,10);
    const used = !hasWallet || !d.mock || values.shift();
    const [own,personal=0n] = values;
    const amounts = (vs) => vs ? vs.map(v=>Number(usdc(v))) : Array(25).fill(0);
    const tiles = amounts(totals), miners = counts ? counts.map(Number) : Array(25).fill(0), mineAmt = amounts(own);
    const jackpotBal = Number(ethers.formatEther(vaultBal));
    const awaiting = roundOpen && (now >= Number(closesAt) || (MAINNET && block >= endBlock));
    if (chain !== session || version !== connectionVersion || busy) return;
    if (!MAINNET || now !== session.lastTimestamp) lastGood = performance.now();
    session.lastTimestamp = now;
    failures = 0;
    stale = false;
    calibrate(session,displayId,Number(closesAt),now,received,Number(roundBlocks),roundOpen,processing);
    if (clock && awaiting) clock.end = received;
    const status = d.archive ? "Archive" : paused && !roundOpen ? "Paused" : awaiting ? "Confirming" : "Open";
    const previous = state;
    if (session.split?.gross!==unrefined || session.split?.account!==account) session.split=null;
    const liveV5=!MAINNET && v5 && Number(d.chainId)===763373 && principal===null;
    state = {
      paused, purchasesPaused, boost, v5, awaiting, buys, allocating, lastVoid:showResult && !settled,
      rawGem:motherlode, rawHkt:motherlodeHkt, rawDraw:vaultBal, gemRate,hktRate,drawRefunded,
      drawEnd:previous?.drawClose === Number(drawCloseRaw) && Math.abs(previous.drawEnd-received-(Number(drawCloseRaw)-now)*1000)<1800
        ? previous.drawEnd : received + (Number(drawCloseRaw)-now)*1000,
      mode: MAINNET ? "Ink mainnet" : session.deployment.environment === "ink-sepolia" ? "Ink Sepolia" : "Anvil",
      roundId: displayId ? displayId.toString() : "—",
      plan, status, active:roundOpen, archive:d.archive, lastPlayed:Number(roundId),
      operator: MAINNET ? ownerCandidate && !retired && account.toLowerCase() === owner.toLowerCase() :
        !!(d.registry && !d.archive && hasWallet && account.toLowerCase() === d.operator.toLowerCase()),
      resetReady: !roundOpen && !jackpotOpen && !processing && !buys && !allocating,
      winningIndex: d.archive && settled ? Number(winning) : -1,
      tiles,
      miners,
      mine: mineAmt,
      usdcClaim: ethers.formatUnits(usdcClaim, USDC_DECIMALS),
      gemQuote: gemQuote(unrefined,principal,liveV5 ? 5 : 0,session.split?.value),
      hktClaim: ethers.formatEther(hktClaim),
      gemBal: ethers.formatEther(gemBal),
      stakedBal: ethers.formatEther(stakedBal),
      stakeYield: ethers.formatUnits(stakeYield, USDC_DECIMALS),
      rewardPool: ethers.formatEther(rewardPool),
      motherlode: ethers.formatEther(motherlode),
      motherlodeHkt: ethers.formatEther(motherlodeHkt),
      motherlodeHit: settled ? (motherHit ? "Hit" : "Miss") : showResult ? "Refunded" : state?.motherlodeHit || "—",
      jackpotBal,
      jackpotOpen,
      jackpotWinner: lastWinner === ethers.ZeroAddress ? "" : lastWinner,
      account: session.kind === "reader" ? null : account,
      weight,
      totalWeight,
      balance,
      poolRaw,
      poolBurned, burned, burnYield, burnFunds, stakeFunds, hasBurn:session.hasBurn,
      players,
      stakedRaw: stakedBal,
      processing, refunding,
      emission: E.formatEther(emission[0]),
      rate: E.formatEther(rate),
      volume: usdc(volume),
      personal: usdc(personal),
      latest,
      canDeploy: !paused && !d.archive && !awaiting && !processing,
      power, streak, epoch, mineBeacon, drawBeacon, now, timeout: Number(timeout),
      drawClose: Number(drawCloseRaw), locked: jackpotOpen && now >= Number(drawCloseRaw), faucet: !used,
    };
    state.settlement = roundSettlement(state, mineBeacon ? beaconTime(mineBeacon) : null);
    if (state.settlement) state.status = state.settlement.status;
    if (entryEpoch !== epoch) {
      $("powerAmt").value = "";
      entryEpoch = epoch;
    }
    $("chainBanner").hidden = true;
    render();
    if (hasWallet && liveV5 && !session.split) loadLegacyBreakdown(session,account,unrefined);
    refreshRates(session, state);
    if (route==="mine" || route==="prize") void loadRoll(session,latest);
    updateHistory();
    updateRecent();
    settlementChange(previous,state,session).catch(()=>{});
  } finally {
    refreshInFlight = false;
  }
}

let entryEpoch;
function powerAmount() {
  const value = $("powerAmt").value.trim();
  if (!/^(?:\d+(?:\.\d{0,6})?|\.\d{1,6})$/.test(value)) return 0n;
  return E.parseUnits(value, 6);
}
$("powerAmt").oninput = render;
document.querySelectorAll("#maxPower, [data-power]").forEach(b => {
  b.onclick = () => {
    $("powerAmt").value = usdc(state.power * BigInt(b.dataset.power || 100) / 100n);
    render();
  };
});
async function transact(make, message) {
  if (busy) return;
  if (!state?.account) return connect();
  const session = chain;
  busy = true;
  render();
  try {
    const tx = await make(session, state);
    await tx.wait();
    if (session === chain) {
      if (route === "prize") $("powerAmt").value = "";
      toast(message);
    }
  } catch (err) {
    toast(err.shortMessage || err.message);
  } finally {
    busy = false;
    render();
    await refreshChain().catch(markFailure);
  }
}
if (!MAINNET) $("resetSeason").onclick = () => {
  if (!state?.operator || !state.resetReady || busy || stale) return;
  const session = chain;
  const dialog = $("resetDialog");
  dialog.returnValue = "";
  dialog.onclose = () => {
    if (dialog.returnValue !== "reset" || chain !== session || !state?.operator || !state.resetReady || stale) return;
    transact(({deployment:d,wallet}) => new E.Contract(d.registry,registryABI,wallet).reset(d.season), "Test season started");
  };
  dialog.showModal();
};
$("enterDraw").onclick = () => transact(({ mine }, s) => mine.enterDraw(s.epoch, powerAmount()), "Power entered");
if (!MAINNET) $("faucet").onclick = () => transact(({ usdc }) => usdc.faucet(), "100 test USDC received");
function submitProof(prize) {
  return transact(async (session, s) => {
    const m = session.mine;
    if (!prize && s.processing) return m.processSettlement();
    const beacon = prize ? s.drawBeacon : s.mineBeacon;
    if (s.now > beaconTime(beacon) + s.timeout) return prize ? m.voidJackpotDraw() : m.voidRound();
    const proof = await fetchProof(beacon);
    if (session !== chain) throw Error("Wallet changed");
    return prize ? m.resolveJackpot(proof) : m.resolve(proof);
  }, "Settlement transaction confirmed");
}
$("resolveRound").onclick = () => submitProof(false);
$("resolveDraw").onclick = () => submitProof(true);

async function deploy() {
  if (!chain) return toast("Connect a wallet first");
  const per = amtInput.value.trim();
  if (selected.size === 0) return toast("Pick at least one tile");
  if (!perTile()) return toast("Enter USDC per tile");
  if (MAINNET && perTile() < BigInt(MAINNET.minimum)) return toast("Minimum 0.01 USDC per tile");
  busy = true;
  render();
  try {
    const session = chain, expected = BigInt(state.roundId);
    if (!state.canDeploy || stale || !clock || clock.end <= performance.now()) throw Error("Wait for the new round");
    const tiles = [...selected].sort((a, b) => a - b);
    const periods = planRounds(), automatic = autoMode;
    const unit = chain.ethers.parseUnits(per, USDC_DECIMALS);
    const value = unit * BigInt(tiles.length) * BigInt(periods);
    if (!periods || value > state.balance || (automatic && (!session.auto || state.plan?.remaining)))
      throw Error("Review your budget and active plan");
    const spender = automatic ? session.auto.target : session.deployment.mine;
    const account = chain.account || chain.wallet.address || (await chain.wallet.getAddress());
    const allowance = await session.usdc.allowance(account, spender);
    if (chain !== session) throw Error("Wallet changed");
    if (allowance !== value) {
      const approveTx = await session.usdc.approve(spender, value);
      await approveTx.wait();
    }
    if (session !== chain || !clock || clock.end <= performance.now() || expected !== BigInt(state.roundId))
      throw Error("Round changed. Check the board before deploying again.");
    const tx = automatic
      ? await session.auto.start(expected, tiles, unit, periods)
      : await session.mine.deployForRound(expected, tiles, value);
    await tx.wait();
    if (session === chain) {
      selected.clear();
      autoMode = false;
      toast(automatic ? "AutoMiner started · First round entered" : "Deployed");
    }
  } catch (err) {
    toast(err.shortMessage || err.message);
  } finally {
    busy = false;
    render();
    await refreshChain().catch(markFailure);
  }
}

async function claimRewards() {
  if (!chain) return toast("Connect a wallet first");
  const kind = claimKind;
  busy = true;
  render();
  try {
    const account = chain.account;
    const reads = {
      usdc: () => chain.mine.usdcClaimable(account),
      gem: () => chain.mine.unrefinedOf(account),
      hkt: () => chain.mine.hktClaimable(account),
    };
    const amounts = {usdc: 0n, gem: 0n, hkt: 0n};
    await Promise.all(claimKinds(kind).map(async (name) => {
      amounts[name] = await reads[name]();
    }));
    const methods = claimMethods(kind, amounts);
    let claimed = 0;
    for (const method of methods) {
      await (await chain.mine[method]()).wait();
      claimed += 1;
    }
    toast(claimed ? (kind === "all" ? "Claimed" : claimButtonLabel(kind).replace("Claim ", "") + " claimed") : "Nothing to claim");
  } catch (err) {
    toast(err.shortMessage || err.message);
  } finally {
    busy = false;
    render();
    await refreshChain().catch(markFailure);
  }
}

$("plus").onclick = () => {
  for (let i = 0; i < 25; i++) {
    if (!selected.has(i)) {
      selected.add(i);
      break;
    }
  }
  render();
};
$("minus").onclick = () => {
  const ids = [...selected].sort((a, b) => b - a);
  if (ids.length) selected.delete(ids[0]);
  render();
};
async function ensureGemApproval(session, amount, spender = session.deployment.mine) {
  const allowance = await session.gem.allowance(session.account, spender);
  if (allowance !== amount) {
    if (chain !== session) throw Error("Wallet changed");
    const approveTx = await session.gem.approve(spender, amount);
    await approveTx.wait();
  }
  if (session !== chain || stale) throw Error("Reconnect and review your position");
}

function stakeAmount() {
  const value = stakeAmtInput.value.trim();
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(value) || value.length > 42) return 0n;
  try { return E.parseEther(value); } catch { return 0n; }
}
function paintStake() {
  const s = state;
  const amount = stakeAmount();
  const pending = busy || connecting || stale;
  const insufficient = s?.account && amount > E.parseEther(s.gemBal);
  $("flexMode").disabled = $("burnMode").disabled = busy;
  $("flexMode").setAttribute("aria-pressed",String(!burnMode));
  $("burnMode").setAttribute("aria-pressed",String(burnMode));
  $("flexActions").hidden = $("unstakeAll").hidden = burnMode;
  $("reviewBurn").hidden = !burnMode;
  $("stakeAmt").setAttribute("aria-invalid",String(!!stakeAmtInput.value && !amount));
  $("stakeBtn").disabled = pending || !!s?.paused || !!s?.archive || !!(s?.account && (!amount || insufficient));
  $("unstakeBtn").disabled = pending || !s?.account || !amount || amount > s.stakedRaw;
  $("reviewBurn").disabled = pending || !!s?.paused || !s?.hasBurn || !!s.archive || !!(s.account && (!amount || insufficient));
  set("reviewBurn", s?.paused ? "Paused" : !s?.hasBurn || s.archive ? "Burn unavailable" : s.account ? "Review burn" : "Connect wallet");
  const position = burnMode ? s?.burned : s?.stakedRaw;
  const pool = burnMode ? s?.poolBurned : s?.poolRaw;
  const earned = burnMode ? s?.burnYield : s?.stakeYield;
  const funded = burnMode ? s?.burnFunds : s?.stakeFunds;
  const name = burnMode ? "Burn" : "Stake";
  const available = !!s && (!burnMode || s.hasBurn);
  const logged = available && !!s.account;
  set("stakeTerms", burnMode
    ? "Burn GEM permanently to share 4% of losing tile deposits. Burned GEM cannot be recovered."
    : "Withdraw GEM anytime. Stakers share 0.5% of losing tile deposits.");
  set("positionLabel", burnMode ? "Your burn total after" : "Your stake after");
  set("nextPosition", logged && amount && !insufficient ? label(E.formatEther(position+amount),6)+" GEM" : "—");
  set("yieldHeading", name+" rewards");
  set("stakeYield", (logged ? label(earned,6) : "—")+" USDC");
  set("claimYield", "Claim "+name+" USDC");
  $("claimYield").disabled = pending || !logged || Number(earned) <= 0;
  set("poolCut", burnMode ? "4%" : "0.5%");
  $("poolCutRow").hidden = !available;
  set("poolLabel", burnMode ? "Total burned by players" : "Total staked");
  set("poolStake", available ? label(E.formatEther(pool))+" GEM" : "—");
  $("poolFundsRow").hidden = !s?.hasBurn;
  set("poolFunds", s?.hasBurn ? label(usdc(funded),6) : "—");
  set("stakeShare", logged ? share(position,pool) : "—");
  $("poolShareFill").style.width = (logged && pool ? Number(position*10000n/pool)/100 : 0)+"%";
  set("yieldNote", s?.hasBurn === false ? "This archive supports ordinary staking only."
    : "Pool fees come from losing tiles. USDC streams over 24 hours. APR uses the past 24 hours or available history, updated every 30 min.");
  $("afterStake").hidden = !s?.account || !amount || insufficient || !!s.archive || (burnMode && !s.hasBurn);
  if (!$("afterStake").hidden) {
    $("afterStake").firstElementChild.textContent = burnMode ? "Share after burn" : "Share after stake";
    set("postShare",share(position+amount,pool+amount));
  }
  const hint = burnMode && s?.archive ? "This season is archived. You can still claim rewards."
    : burnMode && !s?.hasBurn ? "Waiting for the Burn pool."
    : !amount && stakeAmtInput.value ? "Enter a positive GEM amount with up to 18 decimals."
    : insufficient && (burnMode || amount > s.stakedRaw) ? "Not enough GEM in your wallet." : "";
  $("stakeHint").hidden = !hint;
  set("stakeHint",hint);
}
function pickStakeMode(burn) {
  if (busy || burnMode === burn) return;
  burnMode = burn;
  document.querySelector('[data-page="stake"]').classList.toggle("burning",burn);
  if (burn) stakeAmtInput.value = "";
  if (!burn && !stakeAmtInput.value) stakeAmtInput.value = "1";
  paintStake();
}
$("burnMode").onclick = () => pickStakeMode(true);
$("flexMode").onclick = () => pickStakeMode(false);
stakeAmtInput.addEventListener("input",paintStake);
$("burnAck").onchange = () => { $("burnConfirm").disabled = !$("burnAck").checked; };
$("reviewBurn").onclick = () => {
  if (state?.paused || !state?.hasBurn || !burnMode || stale || busy || state.archive) return;
  if (!state.account) return connect();
  const session = chain, amount = stakeAmount(), account = state.account;
  if (!amount || amount > E.parseEther(state.gemBal)) return;
  const dialog = $("burnDialog");
  dialog.returnValue = "";
  $("burnAck").checked = false;
  $("burnConfirm").disabled = true;
  const action = session.deployment.useBurnSink ? "Send to 0x000000000000000000000000000000000000dEaD" : "Burn";
  set("burnSummary", action+" · "+E.formatEther(amount)+" GEM on "+state.mode+" · "+shortAddr(account)+"?");
  dialog.onclose = () => {
    if (dialog.returnValue !== "burn" || !$("burnAck").checked || session !== chain ||
        !burnMode || !state?.hasBurn || state.paused || state.account !== account || stakeAmount() !== amount ||
        route !== "stake" || stale || busy || state.archive) return;
    transact(async active => {
      await ensureGemApproval(active,amount,active.burnPool.target);
      if (active !== session || state?.paused || state?.account !== account || route !== "stake") throw Error("Review your position again");
      const tx = await active.burnPool.burn(amount);
      stakeAmtInput.value = "";
      return tx;
    }, "GEM burned · Burn share updated");
  };
  dialog.showModal();
};

async function stakeGem() {
  if (!chain) return toast("Connect a wallet first");
  if (busy) return;
  busy = true;
  render();
  try {
    const raw = stakeAmtInput.value.trim();
    const amount = chain.ethers.parseEther(raw || "0");
    if (amount <= 0n) throw new Error("Enter GEM to stake");
    const session = chain;
    await ensureGemApproval(session,amount);
    await (await session.mine.stake(amount)).wait();
    toast("Staked");
  } catch (err) {
    toast(err.shortMessage || err.message);
  } finally {
    busy = false;
    render();
    await refreshChain().catch(markFailure);
  }
}

async function unstakeGem() {
  if (!chain) return toast("Connect a wallet first");
  if (busy) return;
  busy = true;
  render();
  try {
    const raw = stakeAmtInput.value.trim();
    const amount = chain.ethers.parseEther(raw || "0");
    if (amount <= 0n) throw new Error("Enter GEM to unstake");
    await (await chain.mine.unstake(amount)).wait();
    toast("Unstaked");
  } catch (err) {
    toast(err.shortMessage || err.message);
  } finally {
    busy = false;
    render();
    await refreshChain().catch(markFailure);
  }
}

function claimYield() {
  const burn = burnMode;
  if ($("claimYield").disabled || (burn && !chain?.burnPool)) return;
  return transact(session => burn ? session.burnPool.claim() : session.mine.claimStakingRewards(),
    (burn ? "Burn" : "Stake")+" USDC claimed");
}

$("all").onclick = () => {
  if (selected.size === 25) selected.clear();
  else for (let i = 0; i < 25; i++) selected.add(i);
  render();
};
$("clear").onclick = () => {
  selected.clear();
  render();
};
$("random").onclick = () => {
  const count = selected.size && selected.size < 25 ? selected.size : 5;
  const pool = Array.from({ length: 25 }, (_, i) => i);
  selected.clear();
  while (selected.size < count) selected.add(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  render();
};
$("random").title = "Shuffle your selection, or pick five tiles";
$("amtMax").onclick = () => {
  amtInput.value = usdc(state.balance / BigInt(selected.size || 1) / BigInt(planRounds() || 1));
  render();
};
$("stakeAmtMax").onclick = () => {
  stakeAmtInput.value = state.gemBal;
  paintStake();
};
$("unstakeAll").onclick = () => {
  stakeAmtInput.value = state.stakedBal;
  unstakeGem();
};
for (const b of document.querySelectorAll("[data-amount]"))
  b.onclick = () => {
    amtInput.value = b.dataset.amount;
    render();
  };
$("deploy").onclick = () => (state?.account ? autoMode ? reviewAuto() : deploy() : connect());
$("claim").onclick = claimRewards;
for (const button of document.querySelectorAll("#claimKind [data-claim]"))
  button.onclick = () => {
    claimKind = button.dataset.claim;
    render();
  };
$("stakeBtn").onclick = () => (state?.account ? stakeGem() : connect());
$("unstakeBtn").onclick = unstakeGem;
$("claimYield").onclick = claimYield;
amtInput.addEventListener("input", render);
$("connectBtn").onclick = connect;
function banner(message) {
  set("chainBanner", message);
  $("chainBanner").hidden = !message;
}
const picker=walletPicker($("walletDialog"));
function resetSession() {
  picker.clear();
  for(const id of ["maintDialog","topDialog","autoDialog","resetDialog"]) if ($(id)?.open) $(id).close("cancel");
  reelVersion++;
  clearRoll();
  set("rollRound","");
  set("rollSource","Quicknet · 000 wins");
  $("playRoll").disabled=true;
  if ($("burnDialog").open) $("burnDialog").close("cancel");
  revealVersion++;
  dismissReveal();
  connectionVersion++;
  chain = null;
  state = null;
  selected.clear();
  $("powerAmt").value = "";
  lastResult = undefined;
  historyKey = "";
  recentKey = "";
  roundCache.clear();
  set("wins", "—");
  render();
  updateHistory();
}
async function connect() {
  if (connecting || busy) return;
  connecting = true;
  render();
  let pendingEmail;
  try {
    if (!MAINNET && !window.ethereum && deployment.allowLocalMiner) await connectLocal(await loadDeployment());
    else {
      const choice=await picker.pick(chain?.kind === "wallet" ? chain.account : state?.account, deployment);
      if (!choice) return;
      if (choice.disconnect) {
        try { await picker.disconnect(); } finally { resetSession(); }
        return;
      }
      pendingEmail=choice.bridge;
      const config = await chooseSeason(await loadDeployment());
      if (!config?.mine || config.ready === false) throw new Error("No deployment is available yet.");
      if (choice.email && config.chainId !== (MAINNET ? 57073 : 763373)) throw Error("Email wallet network mismatch");
      const next=await connectInjected(config, choice.provider, choice.address);
      if (picker.hasEmail()) {
        try { await picker.disconnect(); } finally { resetSession(); }
      }
      chain=next;
      picker.watch(choice,walletChanged);
      pendingEmail=null;
    }
    connectionVersion++;
    state = null;
    roundCache.clear();
    historyKey = recentKey = "";
    await refreshChain();
  } catch (e) {
    if (pendingEmail) await pendingEmail.disconnect().catch(()=>{});
    toast(e.shortMessage || e.message);
  } finally {
    connecting = false;
    render();
    if (!chain) void boot();
  }
}
function walletChanged() {
  if (chain?.kind !== "wallet") return;
  if (picker.hasEmail()) void picker.disconnect().catch(()=>toast("Check your email session before reconnecting."));
  resetSession();
  banner("Wallet changed. Reconnect to see your balances.");
  void boot();
}


// Cache completed rounds only. Ongoing and partial settlements must never look final.
let historyKey = "",
  recentKey = "";
let route = "mine",
  arg = "";
const roundCache = new Map();
const historyColumns = ["Round","Winner","Deployed","HKT Earned","GEM Mined","Miners","Time"];
const ledgerNumber = value => value == null ? "—" : label(E.formatEther(value),6);
const ledgerTime = row => relativeTime(row.time);
installRelativeTimes();
function historyTable(rows) {
  return '<div class="box ledger"><div class="history-row headings">' +
    historyColumns.map((title,i)=>'<span>'+([2,3,4].includes(i) ?
      '<img src="./assets/'+["usdc.svg","hkt-icon.png","gem-icon.png"][i-2]+'" alt=""/>':"")+title+'</span>').join("") + '</div>' +
    rows.map(r=> {
      const data = ["#"+r.id, r.voided ? "Refunded" : "#"+number(r.tile+1)+(r.hit ? " ★" : ""),
        label(r.volume),r.budget && !r.allocated ? "Pending" : ledgerNumber(r.hkt),ledgerNumber(r.gem),r.players,ledgerTime(r)];
      return '<a class="history-row" href="#explore/'+r.id+'">' +
        data.map((value,i)=>'<span data-key="'+historyColumns[i]+'"><b>'+value+'</b></span>').join("") + '</a>';
    }).join("") + '</div>';
}

async function fillLedger(session, rows) {
  if (!rows.length) return;
  const read = rpc => enrichRows(rpc,session.mine,rows,beaconTime);
  try {
    if (Number(session.deployment.chainId) === 31337) await read(session.provider);
    else await publicRead(session.deployment,read);
  } catch { /* Keep confirmed tile and volume available while logs are unavailable. */ }
}
let ledgerRetry;
function retryLedger(rows,key) {
  clearTimeout(ledgerRetry);
  if (rows.some(row=>row.hkt == null || !row.time)) {
    ledgerRetry = setTimeout(()=>{
      if (route !== "explore" || historyKey !== key || document.hidden) return;
      historyKey = "";
      updateHistory();
    },15000);
  }
}

async function readRows(session, ids) {
  const missing = ids.filter(id=>!roundCache.has(id) || (roundCache.get(id).budget && !roundCache.get(id).allocated));
  const methods = ["roundSettled","roundVoided","roundMinerCount","roundDeployed","winningTileOf","motherlodeHitOf","roundBeacon","roundHktUsdc","roundHktAllocated"];
  const data = await batch(session,missing.flatMap(id=>methods.map(method=>[session.mine,method,id])));
  if (session !== chain) return [];
  for (const id of missing) {
    const [settled,voided,players,amount,tile,hit,beacon,budget,allocated] = data.splice(0,methods.length);
    if (!settled && !voided) throw Error("Round not final");
    if (roundCache.size >= 100) roundCache.delete(roundCache.keys().next().value);
    roundCache.set(id,{id,voided,players,volume:usdc(amount),tile:voided?null:Number(tile),hit,
      beacon,budget,allocated,occupied:allocated || budget > 0n,...(voided ? {hkt:0n,gem:0n} : {})});
  }
  return ids.map(id=>roundCache.get(id));
}
async function readRound(session,id) {
  return (await readRows(session,[id]))[0];
}
async function rounds(session, end, limit) {
  const positions = Array.from({length:Math.min(end,limit)},(_,i)=>end-i);
  const ids = session.deployment.legacy ? positions :
    (await batch(session,positions.map(pos=>[session.mine,"playedRounds",pos-1]))).map(Number);
  session.positions ??= new Map();
  ids.forEach((id,i)=>session.positions.set(id,positions[i]));
  return readRows(session,ids);
}
function updateRecent() {
  if (route !== "mine" || !state) return;
  const key = connectionVersion + "-" + state.latest;
  if (key === recentKey) return;
  recentKey = key;
  const recent = $("wins");
  if (!state.latest) {
    recent.textContent = "—";
    return;
  }
  rounds(chain, state.latest, 7)
    .then((rows) => {
      if (recentKey !== key) return;
      recent.innerHTML = rows
        .map(
          (r) =>
            '<a href="#explore/' +
            r.id +
            '" title="Round ' +
            r.id +
            (r.voided ? " · Refunded" : "") +
            '">' +
            (r.voided ? "—" : number(r.tile + 1)) +
            "</a>",
        )
        .join("");
    })
    .catch(() => {
      if (recentKey === key) {
        recent.textContent = "Unavailable";
        recentKey = "";
      }
    });
}
const cell = (name, v) => '<div class="row"><span>' + name + "</span><b>" + v + "</b></div>";
async function verifyRoll(session, r) {
  if (r.voided) throw Error("Refunded round");
  const m=session.mine;
  const [address,tileDomain,motherDomain]=await batch(session,["verifier","TILE_DOMAIN","MOTHERLODE_DOMAIN"].map(name=>[m,name]));
  const proof=await fetchProof(r.beacon);
  const verifier=new E.Contract(address,["function verify(bytes,uint64) view returns(bytes32)"],session.provider);
  const random=await publicRead(session.deployment,rpc=>verifier.connect(rpc).verify(proof,r.beacon));
  const result=proofRoll(E,random,session.deployment.chainId,m.target,r.id,tileDomain,motherDomain);
  if (result.tile!==r.tile || (result.roll===0)!==r.hit) throw Error("Result mismatch");
  return result;
}

async function verifyResult(session,id,button) {
  button.disabled=true;
  button.textContent="Checking proof…";
  try {
    const result=await verifyRoll(session,await readRound(session,id));
    if (session!==chain || !button.isConnected) return;
    const digits=$("proofDigits");
    digits.hidden=false;
    animateRoll(digits,result,!reducedMotion.matches);
    button.textContent="Verified · tile #"+number(result.tile+1)+" · Roll "+String(result.roll).padStart(3,"0");
    button.disabled=false;
  } catch(e) {
    button.textContent=e.message==="Result mismatch" ? e.message : "Couldn’t verify · Retry";
    button.disabled=false;
  }
}

let reelVersion=0;
function clearRoll() {
  for(const digit of $("rollDigits").children) digit.textContent="–";
  $("rollDigits").classList.remove("motherHit");
  $("rollDigits").setAttribute("aria-label","No proof yet");
}
async function loadRoll(session,end,play=false) {
  if (!session || !end || session!==chain || (session.reelAt===end && !play)) return;
  const serial=++reelVersion;
  session.reelAt=end;
  const current=()=>session===chain && serial===reelVersion && end===state?.latest;
  clearRoll();
  set("rollRound","");
  set("rollSource","Verifying Quicknet…");
  $("playRoll").disabled=true;
  try {
    const row=session.rollRow?.position===end ? session.rollRow.r : (await rounds(session,end,1))[0];
    if (!current()) return;
    session.rollRow={position:end,r:row};
    set("rollRound","#"+row.id);
    $("rollLink").href="#explore/"+row.id;
    if (row.voided) {set("rollSource","Refunded · no draw");set("motherResult","Refunded");return;}
    set("motherResult",row.hit?"Hit":"Miss");
    const result=await verifyRoll(session,row);
    if (!current()) return;
    animateRoll($("rollDigits"),result,!reducedMotion.matches && route==="mine");
    set("playRoll","Replay");
    set("rollSource",result.roll===0 ? "Verified · 000 hit" : "Verified · 000 wins");
    $("rollDigits").title="Quicknet #"+row.beacon+" · "+result.digest+" mod 625 = "+result.roll;
  } catch(e) {
    if (!current()) return;
    set("rollSource",e.message==="Result mismatch" ? "Result mismatch" : "Proof unavailable");
    set("playRoll","Retry");
  }
  if(current()) $("playRoll").disabled=false;
}
$("playRoll").onclick=()=>loadRoll(chain,state?.latest,true);

async function updateHistory() {
  if (route !== "explore") return;
  const list = $("history"),
    session = chain;
  const end = state?.latest || 0;
  const key = [connectionVersion, end, arg].join("-");
  if (historyKey === key) return;
  historyKey = key;
  const current = () => key === historyKey && session === chain && route === "explore";
  const hits = /^hits-\d+$/.test(arg);
  $("historyFilters").innerHTML = /^\d+$/.test(arg) ? "" : historyFilter(arg);
  if (!state || (!end && !/^\d+$/.test(arg))) {
    list.innerHTML =
      '<div class="box empty">' +
      (!state ? "Retrieving round history…" : "No completed rounds yet. Empty windows are skipped.") +
      "</div>";
    return;
  }
  list.innerHTML = '<div class="empty" role="status">Loading rounds…</div>';
  const detail = /^\d+$/.test(arg);
  const id = Number(arg);
  const page = /^(?:page|hits)-\d+$/.test(arg) ? Number(arg.split("-")[1]) : 1;
  const last = end - (page - 1) * 10;
  if (detail && Number.isSafeInteger(id) && id>0 && id<=Number(state.roundId) && (id>state.lastPlayed || (state.active && id===state.lastPlayed))) {
    const msg = stale ? "Checking round status" : id !== Number(state.roundId) ? "No entries · no settlement required" :
      state.paused && !state.active ? "Paused before opening" : state.settlement?.label ||
      (state.awaiting ? "Checking round status" : "Still open");
    list.innerHTML='<div class="box empty">#'+id+' · '+msg+' <a href="#explore">Played rounds ↗</a></div>';
    historyKey="";
    return;
  }
  if ((detail && (!Number.isSafeInteger(id) || !id || id > state.lastPlayed)) || (!detail && last < 1) || !Number.isSafeInteger(page) || page < 1) {
    list.innerHTML =
      '<div class="box empty">No completed round found. <a href="#explore">Latest rounds</a></div>';
    return;
  }
  try {
    let html, minerContext;
    if (detail) {
      const m = session.mine;
      if (!session.deployment.legacy && !roundCache.has(id) && !(await batch(session,[[m,"roundDeployed",id]]))[0]) {
        if (key === historyKey) list.innerHTML = '<div class="box empty">No entries in this window. <a href="#explore">View played rounds</a></div>';
        return;
      }
      const player=state.account;
      const [r, [totals,counts,beacon,mine=null,personal=null]]=await Promise.all([
        readRound(session,id),
        batch(session,[[m,"getTileTotals",id],[m,"getTileMinerCounts",id],[m,"roundBeacon",id],
          ...(player ? [[m,"getMinerTileDeploys",id,player],[m,"minerRoundDeploy",id,player]] : [])])
      ]);
      await fillLedger(session,[r]);
      if (key !== historyKey || session !== chain) return;
      retryLedger([r],key);
      minerContext = {session,row:r,totals,publicRead,beaconTime,current,account:state.account};
      const position = session.deployment.legacy ? id : session.positions?.get(id);
      const neighbors = position ? [
        position > 1 ? position-1 : 0, position < end ? position+1 : 0
      ] : [0,0];
      const [prev,next] = session.deployment.legacy ? neighbors : await Promise.all(
        neighbors.map(async pos=>pos ? (await batch(session,[[m,"playedRounds",pos-1]]))[0] : 0));
      const grid = totals
        .map(
          (amount, i) =>
            '<div class="' +
            (r.tile === i ? "victor" : "") +
            '"><small>#' +
            number(i + 1) +
            "</small><b>" +
            usdc(amount) +
            "</b><small>" +
            counts[i] +
            (counts[i] === 1n ? " miner" : " miners") +
            "</small>" +
            (mine?.[i] ? "<small>You " + usdc(mine[i]) + "</small>" : "") +
            "</div>",
        )
        .join("");
      const win = r.voided
        ? "Refunded"
        : "#" + number(r.tile + 1) + (totals[r.tile] === 0n ? " · Empty" : "");
      html =
        '<a href="#explore/page-' +
        (position ? 1 + Math.floor((end - position) / 10) : 1) +
        '">← All rounds</a><section class="box panel detail"><h2>Round #' +
        id +
        '</h2><div class="statGrid">' +
        cell(r.voided ? "Status" : "Winning tile", win) +
        cell("Total deployed", label(r.volume) + " USDC") +
        cell("HKT earned",r.budget && !r.allocated ? "Pending" : ledgerNumber(r.hkt)) +
        cell("GEM mined",ledgerNumber(r.gem)) +
        cell("Miners", r.players) +
        cell("Settlement time",ledgerTime(r)) +
        (r.tx && session.deployment.explorer ? cell("Settlement",'<a href="'+session.deployment.explorer+'/tx/'+r.tx+'" target="_blank" rel="noopener">Transaction ↗</a>'):"") +
        cell("Quicknet", '<a href="' + beaconURL(beacon) + '" target="_blank" rel="noopener">#' + beacon + ' ↗</a>') +
        cell("Motherlode", r.voided ? "—" : r.hit ? (totals[r.tile] ? "Hit" : "Hit · Rolled over") : "Miss") +
        (personal !== null ? cell("Your deployment", label(usdc(personal)) + " USDC") : "") +
        '</div>' +
        (r.voided ? "" : '<div class="proofTools"><button class="relay" id="replayRound">Replay result</button>' +
          '<button class="relay" id="verifyRound">Verify tile &amp; Motherlode</button>' +
          '<div id="proofDigits" class="rollDigits" role="img" hidden><span class="rollDigit"></span><span class="rollDigit"></span><span class="rollDigit"></span></div></div>') +
        '<details><summary>USDC &amp; miners by tile</summary><div class="mini">' +
        grid +
        '</div></details></section><div id="roundMiners"></div><div class="pagination">' +
        (prev ? '<a href="#explore/' + prev + '">← Previous round</a>' : "<span></span>") +
        (next ? '<a href="#explore/' + next + '">Next round →</a>' : "") +
        "</div>";
    } else {
      const filtered = hits ? await hitPage({session,batch,end,page,current}) : null;
      if (!current()) return;
      if (hits && !filtered.ids.length) {
        list.innerHTML = '<div class="box empty">' + (filtered.total ? "No results on this page." : "No Motherlode hits in completed rounds yet.") + ' <a href="#explore">All rounds</a></div>';
        return;
      }
      const rows = hits ? await readRows(session,filtered.ids) : await rounds(session,last,10);
      if (!current()) return;
      list.innerHTML = historyTable(rows);
      await fillLedger(session,rows);
      if (!current()) return;
      retryLedger(rows,key);
      html = historyTable(rows) + historyNav(page,hits ? filtered.total : end,hits);
    }
    if (key === historyKey && session === chain) {
      list.innerHTML = html;
      if (minerContext) void mountMiners({root:$("roundMiners"),...minerContext});
      const verify = $("verifyRound");
      if (verify) verify.onclick = () => verifyResult(session, id, verify);
      if ($("replayRound")) $("replayRound").onclick = () => {
        revealRound(minerContext.row);
        if(verify && !verify.disabled) void verifyResult(session,id,verify);
      };
    }
  } catch {
    if (key !== historyKey) return;
    list.innerHTML = '<div class="box empty">Couldn’t load rounds.<button>Retry</button></div>';
    list.querySelector("button").onclick = () => {
      historyKey = "";
      updateHistory();
    };
  }
}
$("lookup").onsubmit = (e) => {
  e.preventDefault();
  const value = e.target.querySelector("input").value.trim().replace(/^#/, "");
  if (!/^\d+$/.test(value)) return toast("Enter a round number.");
  location.hash = "explore/" + value;
};
function navigate() {
  [route, arg = ""] = location.hash.slice(1).split("/");
  if (!["mine", "stake", "explore", "prize", "about"].includes(route)) route = "mine";
  for (const section of document.querySelectorAll("[data-page]"))
    section.hidden = section.dataset.page !== route;
  for (const link of document.querySelectorAll("nav a")) {
    if (link.hash === "#" + route) {
      link.setAttribute("aria-current", "page");
      document.title = link.textContent + " · InkMine";
    } else link.removeAttribute("aria-current");
  }
  $("motherPrize").classList.toggle("highlight", arg === "motherlode");
  $("drawPrize").classList.toggle("highlight", arg === "quotron");
  historyKey = "";
  window.scrollTo(0, 0);
  for (const link of document.querySelectorAll(".chapters a")) {
    if (link.hash === "#about/" + (arg || "start")) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
  if (route === "about" && $("help-" + arg)) {
    $("help-" + arg).scrollIntoView({ block: "start" });
  }
  if (route === "prize" && arg === "quotron") $("drawPrize").scrollIntoView({ block: "center" });
  updateHistory();
  updateRecent();
  paintDraw();
  if (route==="mine" || route==="prize") void loadRoll(chain,state?.latest);
}
window.addEventListener("hashchange", navigate);
navigate();
render();
let deployment = await loadDeployment();
const local = deployment.environment === "local";
set("footerNote", MAINNET ? "Real assets" : local ? "Local test assets" : "Test assets only");
let booting = false;
async function boot() {
  if (booting) return;
  booting = true;
  try {
  if (!deployment.mine || deployment.ready === false) deployment = await loadDeployment();
  if (!deployment.mine || deployment.ready === false) {
    banner(local ? "Local mine offline. You can still select tiles." : "Ink Sepolia preview · Contracts pending. Explore the guide and board without connecting a wallet.");
    return;
  }
    deployment = await chooseSeason(deployment);
    if (!MAINNET && deployment.allowLocalMiner) await connectLocal(deployment);
    else {
      assertPlayableDeployment(deployment);
      if (MAINNET) await publicRead(deployment,checkRuntime);
      const provider = readRPC(deployment);
      if ((await provider.getNetwork()).chainId !== BigInt(deployment.chainId))
        throw Error("Network mismatch");
      const abi = await (await fetch("./abi/InkGridMine.json?v=7")).json();
      if (chain || connecting) return;
      chain = {
        ethers: E,
        provider,
        mine: new E.Contract(deployment.mine, abi, provider),
        vault: new E.Contract(
          deployment.vault,
          ["function quotronBalance() view returns(uint256)"],
          provider,
        ),
        deployment,
        kind: "reader",
      };
    }
    await refreshChain();
  } catch {
    markFailure();
  } finally {
    booting = false;
  }
}
installDiagnostics({ E, publicRead, session:()=>chain, beaconTime });
boot();
requestAnimationFrame(animateClock);
setInterval(poll, 4000);
setInterval(() => {
  if (!stale && (clock && performance.now() >= clock.end || state?.jackpotOpen && performance.now() >= state.drawEnd)) poll();
},1200);
$("hktQuote").href = "https://dexscreener.com/ink/"+HKT_POOL;
marketTick();
setInterval(marketTick,30000);
document.addEventListener("visibilitychange",()=>{ if (Date.now()-marketAt > 30000) marketTick(); });
setInterval(() => {
  if (state && !busy && !document.hidden && !stale && performance.now()-lastGood>14000) markFailure();
},1000);
document.addEventListener("visibilitychange", poll);
window.addEventListener("online",poll);
