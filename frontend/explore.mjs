// Public, read-only history. Nothing here requires an account or a signer.
const PAGE = 10;
const checked = new WeakMap();
const keyOf = address => address.toLowerCase();

export function ageText(timestamp, now = Date.now() / 1000) {
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) return "—";
  const seconds = Math.max(0, Math.floor(now - timestamp));
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return Math.floor(seconds / 60) + " min ago";
  if (seconds < 86400) return Math.floor(seconds / 3600) + "h ago";
  return Math.floor(seconds / 86400) + "d ago";
}

export function relativeTime(timestamp) {
  const text = ageText(timestamp);
  if (text === "—") return text;
  const date = new Date(timestamp * 1000);
  if (Number.isNaN(date.valueOf())) return "—";
  const local = date.toLocaleString("en-GB",{dateStyle:"medium",timeStyle:"long"});
  return '<time data-round-time="' + timestamp + '" datetime="' + date.toISOString() +
    '" title="' + local + '" aria-label="' + local + '">' + text + '</time>';
}

export function installRelativeTimes() {
  const update = () => {
    if (document.hidden) return;
    for (const node of document.querySelectorAll("time[data-round-time]")) {
      const text = ageText(Number(node.dataset.roundTime));
      if (text !== node.textContent) node.textContent = text;
    }
  };
  const timer = setInterval(update, 15000);
  document.addEventListener("visibilitychange",update);
  return () => { clearInterval(timer); document.removeEventListener("visibilitychange",update); };
}

export function historyFilter(arg) {
  const hits = /^hits-\d+$/.test(arg);
  const active = ' aria-current="page"';
  return '<div class="history-filter" role="group" aria-label="Round filter">' +
    '<a href="#explore"' + (hits ? "" : active) + '>All rounds</a>' +
    '<a href="#explore/hits-1"' + (hits ? active : "") + '><span aria-hidden="true">★</span> Motherlode hits</a></div>';
}

export function historyNav(page, total, hits) {
  const pages = Math.ceil(total / PAGE);
  const url = hits ? "#explore/hits-" : "#explore/page-";
  return '<div class="pagination">' + (page > 1 ? '<a href="' + url + (page-1) + '">← Newer</a>' : '<span></span>') +
    '<small>' + (hits ? total + (total === 1 ? " hit · " : " hits · ") : "") + 'Page ' + page + ' of ' + pages +
    '</small>' + (page < pages ? '<a href="' + url + (page+1) + '">Older →</a>' : '<span></span>') + '</div>';
}

// Only completed positions are immutable. Scan in ascending order once per session,
// fetching just the indices and flags. Empty clock windows may separate adjacent IDs.
export async function hitPage({session,batch,end,page,current = () => true}) {
  let index = checked.get(session);
  if (!index || index.end > end) {
    index = {end:0,hits:[]};
    checked.set(session,index);
  }
  const guard = () => {
    if (!current() || checked.get(session) !== index) throw Error("History changed");
  };
  while (index.end < end) {
    guard();
    const start = index.end;
    const positions = Array.from({length:Math.min(96,end-start)},(_,i)=>start+i+1);
    const ids = session.deployment.legacy ? positions :
      (await batch(session,positions.map(n=>[session.mine,"playedRounds",n-1]))).map(Number);
    guard();
    const flags = await batch(session,ids.map(id=>[session.mine,"motherlodeHitOf",id]));
    guard();
    if (index.end !== start) continue; // another view already committed this chunk
    if (flags.length !== positions.length) throw Error("Incomplete Motherlode flags");
    for (let i=0;i<ids.length;i++) if (flags[i]) index.hits.push([ids[i],positions[i]]);
    index.end += positions.length;
  }
  const total = index.hits.length, stop = total-(page-1)*PAGE;
  const matches = stop > 0 ? index.hits.slice(Math.max(0,stop-PAGE),stop).reverse() : [];
  session.positions ??= new Map();
  for (const [id,position] of matches) session.positions.set(id,position);
  return {total,ids:matches.map(([id])=>id)};
}

const events = [
  "event Deployed(uint256 indexed roundId,address indexed miner,uint256 amountPerTile,uint8[] tiles)",
  "event Played(address indexed player,uint256 indexed id,uint256 remaining)",
  "event RoundSettled(uint256 indexed roundId,uint8 winningTile,bool motherlodeHit,uint256 roundReward,uint256 motherlodePaid,uint256 motherlodeHktPaid,uint256 protocolFee)",
  "event RoundVoided(uint256 indexed roundId)",
  "event MinerSettled(uint256 indexed roundId,address indexed miner,uint256 refund,uint256 power)",
  "event MinerReward(uint256 indexed roundId,address indexed miner,uint256 gem,uint256 motherGem,uint256 motherHkt)",
  "event MinerHkt(uint256 indexed roundId,address indexed miner,uint256 amount)"
];

// Winners are ordered by their first entry on the winning tile, not their first
// appearance on the board. Each of the four reward components rounds separately.
function distribute(winners, tile, total, amount) {
  let remaining = amount;
  return winners.map((miner,i)=>{
    if (amount == null) return null;
    const share = i === winners.length-1 ? remaining : amount * miner.amounts[tile] / total;
    remaining -= share;
    return share;
  });
}

export function minerResults({row,totals,logs,streaks = new Map(),version}) {
  const accounts = new Map(), winners = [], sums = Array(25).fill(0n);
  const byEvent = {MinerSettled:new Map(),MinerReward:new Map(),MinerHkt:new Map()};
  const deployed = new Map();
  let settlement;
  for (const event of [...logs].sort((a,b)=>a.blockNumber-b.blockNumber || a.index-b.index)) {
    const {name,args,transactionHash} = event;
    if (Number(args.roundId ?? args.id) !== row.id) continue;
    if (name === "RoundSettled") { settlement = args; continue; }
    if (name === "RoundVoided") continue;
    const user = args.miner ?? args.player, key = keyOf(user);
    const txKey = transactionHash + ":" + key;
    if (byEvent[name]) { byEvent[name].set(key,args); continue; }
    if (name === "Played") {
      // One keeper transaction may include several different players.
      if (!deployed.get(txKey)) throw Error("Unmatched automatic entry");
      accounts.get(key).auto++;
      deployed.set(txKey,deployed.get(txKey)-1);
      continue;
    }
    if (name !== "Deployed") continue;
    deployed.set(txKey,(deployed.get(txKey) || 0)+1);
    if (!accounts.has(key)) accounts.set(key,{user,amounts:Array(25).fill(0n),entries:0,auto:0,deployed:0n});
    const miner = accounts.get(key);
    miner.entries++;
    for (const n of args.tiles) {
      const tile = Number(n);
      if (tile === row.tile && !miner.amounts[tile]) winners.push(miner);
      miner.amounts[tile] += args.amountPerTile;
      miner.deployed += args.amountPerTile;
      sums[tile] += args.amountPerTile;
    }
  }
  if (accounts.size !== Number(row.players) || sums.some((value,i)=>value !== totals[i]))
    throw Error("Incomplete round entries");
  if (settlement && Number(settlement.winningTile) !== row.tile) throw Error("Winning tile changed");
  const rewards = byEvent.MinerReward;
  // Never apply pre-V5 formulas to a partial V5 query. If the version is
  // unknown, only trust explicit credits and independently verifiable voids.
  const archive = [1,2,3,4].includes(version) && !Object.values(byEvent).some(map=>map.size);
  const share = amount => distribute(winners,row.tile,sums[row.tile],amount);
  const mined = share(settlement?.roundReward), motherGem = share(settlement?.motherlodePaid);
  const motherHkt = share(settlement?.motherlodeHktPaid);
  const boughtHkt = share(!row.budget ? 0n : !row.allocated || row.hkt == null || !settlement ? null :
    row.hkt-settlement.motherlodeHktPaid);
  const winnerIndex = new Map(winners.map((m,i)=>[m,i]));
  return Array.from(accounts,([key,m])=>{
    const tiles = m.amounts.filter(amount=>amount>0n).length;
    const i = winnerIndex.get(m), won = i != null && !row.voided;
    const result = byEvent.MinerSettled.get(key), credit = rewards.get(key), hkt = byEvent.MinerHkt.get(key);
    const refund = m.amounts.reduce((sum,amount,tile)=>sum + amount*(tile === row.tile ? 99n : 88n)/100n,0n);
    const streak = streaks.get(key);
    // MinerSettled.power already includes the round's rate and boost. Mining credits
    // precede the separate, later TokensClaimed payout and its Refine fee.
    const power = row.voided ? 0n : result?.power ??
      (archive && streak ? m.deployed*streak + m.deployed*25n/BigInt(tiles) : null);
    const gem = !won ? 0n : credit ? credit.gem + credit.motherGem :
      archive && mined[i] != null ? mined[i]+motherGem[i] : null;
    const extra = credit?.motherHkt ?? (archive ? motherHkt[i] : null);
    const bought = !row.budget ? 0n : hkt?.amount ?? (archive ? boughtHkt[i] : null);
    const pending = won && !!row.budget && !row.allocated && !hkt;
    const status = row.voided ? "Refunded" : won ? "Won" : "Miss";
    const mode = m.auto === m.entries ? "Auto" : m.auto ? "Mixed" : "Manual";
    return {...m,tiles,power,gem,won,pending,status,mode,payout:row.voided ? m.deployed : result?.refund ?? (archive ? refund : null),
      hkt:!won ? 0n : extra == null || bought == null ? null : extra+bought};
  });
}

// For pre-V5 rounds, only accept a streak whose last played ID matches this
// round. Later activity, spending Power and non-archive RPCs cannot inflate it.
async function pastStreaks(session,rpc,block,users,current) {
  const {ethers:E,mine,deployment:d} = session;
  const result = new Map();
  const abi = new E.Interface(["function lastPlayedRound(address) view returns(uint256)","function streakOf(address) view returns(uint256)"]);
  const mc = Number(d.chainId) !== 31337 && new E.Contract("0xcA11bde05977b3631167028862bE2a173976CA11",
    ["function aggregate3((address,bool,bytes)[]) payable returns ((bool,bytes)[])"],rpc);
  for (let start=0;start<users.length && current();start+=40) {
    const group = users.slice(start,start+40);
    const calls = group.flatMap(address=>["lastPlayedRound","streakOf"].map(method=>abi.encodeFunctionData(method,[address])));
    let values;
    try {
      if (mc) {
        const responses = await mc.aggregate3.staticCall(calls.map(data=>[mine.target,false,data]),{blockTag:block});
        values = responses.map(([,data])=>BigInt(data));
      } else {
        values = await Promise.all(calls.map(data=>rpc.call({to:mine.target,data,blockTag:block}).then(BigInt)));
      }
    } catch { continue; }
    group.forEach((user,i)=>result.set(keyOf(user),[values[2*i],values[2*i+1]]));
  }
  return result;
}

export async function readMinerRows({session,row,totals,beaconTime,current},rpc) {
  const {ethers:E,mine,deployment:d} = session;
  const abi = new E.Interface(events);
  const topic = name => abi.getEvent(name).topicHash;
  const wanted = ["Deployed","RoundSettled","RoundVoided","MinerSettled","MinerReward","MinerHkt"].map(topic);
  const [tip,receipt] = await Promise.all([rpc.getBlock("latest"),row.tx ? rpc.getTransactionReceipt(row.tx) : null]);
  if (!current()) return [];
  const local = Number(d.chainId) === 31337;
  const predicted = Math.max(0,tip.number - (tip.timestamp-beaconTime(row.beacon)));
  const center = receipt?.blockNumber ?? (local ? tip.number : predicted);
  const ranges = [[Math.max(0,center-510),Math.min(tip.number,center+400)]];
  // A late void may be mined long after every entry. Locate the entry window
  // independently, using Ink's one-second clock, and avoid overlapping queries.
  if (!local && predicted-100 < ranges[0][0]) {
    ranges.unshift([Math.max(0,predicted-150),Math.min(predicted+20,ranges[0][0]-1)]);
  }
  const id = E.toBeHex(row.id,32);
  const logs = (await Promise.all(ranges.flatMap(([fromBlock,toBlock])=>{
    const range = {fromBlock,toBlock};
    return [rpc.getLogs({...range,address:mine.target,topics:[wanted,id]}),
      ...(d.autoMiner ? [rpc.getLogs({...range,address:d.autoMiner,topics:[topic("Played"),null,id]})] : [])];
  }))).flat().map(log=>{
    const {name,args} = abi.parseLog(log);
    return {name,args,transactionHash:log.transactionHash,blockNumber:log.blockNumber,index:log.index};
  });
  if (!current()) return [];
  const settled = logs.find(log=>log.name==="RoundSettled");
  const streaks = new Map();
  const version = d.legacy ? 1 : d.version;
  if (!row.voided && [1,2,3,4].includes(version) && !logs.some(log=>log.name==="MinerSettled")) {
    const users = [...new Set(logs.filter(log=>log.name==="Deployed").map(log=>log.args.miner))];
    const values = await pastStreaks(session,rpc,settled?.blockNumber ?? center,users,current);
    for (const [key,[last,streak]] of values) if (last === BigInt(row.id)) streaks.set(key,streak);
  }
  return minerResults({row,totals,logs,streaks,version});
}

const columns = [
  ["user","User"],["tiles","Tiles"],["deployed","Deployed","usdc.svg"],
  ["hkt","HKT","hkt-icon.png"],["gem","GEM","gem-icon.png"],["power","Power","power.svg"],
  ["status","Status"],["payout","Payout","usdc.svg"]
];

export function sortMiners(rows,field,descending) {
  const value = m => field === "status" ? m.status + m.mode : field === "user" ? keyOf(m.user) : m[field];
  return rows.slice().sort((a,b)=>{
    const x = value(a), y = value(b);
    if (x == null || y == null) return Number(x == null)-Number(y == null);
    if (x === y) return 0;
    return (x > y ? 1 : -1) * (descending ? -1 : 1);
  });
}

function el(tag,classes,text) {
  const node = document.createElement(tag);
  if (classes) node.className = classes;
  if (text != null) node.textContent = text;
  return node;
}

export function displayUnits(amount,decimals,places=6) {
  if (amount == null) return "—";
  const scale = 10n**BigInt(decimals);
  const integer = (amount/scale).toLocaleString("en-US");
  const fraction = String(amount%scale).padStart(decimals,"0").slice(0,places).replace(/0+$/,"");
  if (integer === "0" && !fraction && amount > 0n) return "<0." + "0".repeat(places-1) + "1";
  return fraction ? integer+"."+fraction : integer;
}

function quantity(field,miner) {
  const token = field === "gem" || field === "hkt", decimals = token ? 18 : 6;
  const amount = miner[field];
  const node = el("td","xp-"+field,field === "hkt" && miner.pending ? "Pending" : displayUnits(amount,decimals));
  if (amount == null) node.classList.add("xp-muted");
  else {
    const unit = token ? field.toUpperCase() : field === "power" ? "Power" : "USDC";
    node.title = displayUnits(amount,decimals,decimals)+" "+unit;
  }
  return node;
}

function showMiner(miner,{session,row,account}) {
  const tr = el("tr","xp-miner"), detail = el("tr","xp-breakdown");
  const me = account && keyOf(account) === keyOf(miner.user);
  const address = el("td","xp-user");
  const short = miner.user.slice(0,6)+"…"+miner.user.slice(-4);
  const explorer = session.deployment.explorer;
  const link = el(explorer ? "a" : "span","xp-address",short);
  link.title = miner.user;
  if (explorer && explorer.startsWith("https://")) {
    link.href = explorer + "/address/"+miner.user;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }
  address.append(link);
  if (me) address.append(el("small","xp-you","You"));
  const tiles = el("td"), toggle = el("button","xp-tiles",miner.tiles+"");
  toggle.type = "button";
  toggle.setAttribute("aria-label","Show "+miner.tiles+" tiles for "+short);
  toggle.setAttribute("aria-expanded","false");
  toggle.onclick = () => {
    detail.hidden = !detail.hidden;
    toggle.setAttribute("aria-expanded",String(!detail.hidden));
    toggle.setAttribute("aria-label",(detail.hidden ? "Show " : "Hide ")+miner.tiles+" tiles for "+short);
  };
  tiles.append(toggle);
  const status = el("td","xp-status");
  status.append(el("span",miner.won ? "xp-won" : "xp-muted",miner.status));
  if (miner.mode !== "Manual") {
    const badge = el("span","xp-auto",miner.mode);
    badge.title = miner.auto+" of "+miner.entries+" entries from AutoMiner";
    status.append(badge);
  }
  tr.append(address,tiles,...["deployed","hkt","gem","power"].map(k=>quantity(k,miner)),status,quantity("payout",miner));
  detail.hidden = true;
  const cell = el("td"), list = el("div","xp-choices");
  cell.colSpan = columns.length;
  list.append(el("span",null,"USDC per tile"));
  miner.amounts.forEach((value,i)=>{
    if (!value) return;
    const chip = el("span",i===row.tile ? "xp-winning" : "xp-tile");
    chip.append(el("b",null,"#"+String(i+1).padStart(2,"0")),document.createTextNode(displayUnits(value,6)));
    list.append(chip);
  });
  cell.append(list);
  detail.append(cell);
  return [tr,detail];
}

function renderMiners(options,miners) {
  const {root} = options;
  const panel = el("section","box xp-panel");
  const heading = el("div","xp-heading");
  const title = el("h2",null,"Miners");
  title.append(el("small","xp-count",String(miners.length)));
  heading.append(title,el("span","xp-hint","Select a tile count for the breakdown"),
    el("span","xp-hint xp-compact","Tap tiles · Swipe for payouts →"));
  const scroll = el("div","xp-scroll"), table = el("table","xp-table");
  scroll.tabIndex = 0;
  scroll.setAttribute("role","region");
  scroll.setAttribute("aria-label","Sortable miner results");
  table.setAttribute("aria-label","Round "+options.row.id+" miners");
  const head = table.createTHead().insertRow(), body = table.createTBody();
  const controls = el("div","xp-nav");
  const prev = el("button",null,"← Previous"), next = el("button",null,"Next →"), counter = el("small");
  prev.type = next.type = "button";
  controls.append(prev,counter,next);
  const pageSize = 20;
  controls.hidden = miners.length <= pageSize;
  let field = "deployed", descending = true, page = 0;
  const paint = () => {
    for (const th of head.cells) th.setAttribute("aria-sort",th.dataset.field !== field ? "none" : descending ? "descending" : "ascending");
    const rows = sortMiners(miners,field,descending).slice(page*pageSize,(page+1)*pageSize);
    body.replaceChildren(...rows.flatMap(miner=>showMiner(miner,options)));
    prev.disabled = page === 0;
    next.disabled = (page+1)*pageSize >= miners.length;
    counter.textContent = "Page "+(page+1)+" of "+Math.ceil(miners.length/pageSize);
  };
  for (const [name,label,asset] of columns) {
    const th = el("th"), button = el("button","xp-sort");
    th.scope = "col";
    th.dataset.field = name;
    if (asset) {
      const icon = el("img");
      icon.src = "./assets/"+asset;
      icon.alt = "";
      button.append(icon);
    }
    button.append(document.createTextNode(label));
    button.type = "button";
    button.onclick = () => {
      descending = name === field ? !descending : !["status","user"].includes(name);
      field = name;
      page = 0;
      paint();
    };
    th.append(button);
    head.append(th);
  }
  prev.onclick = () => { page--; paint(); };
  next.onclick = () => { page++; paint(); };
  paint();
  scroll.append(table);
  const missing = miners.some(m=>m.power == null || m.payout == null || m.gem == null || (!m.pending && m.hkt == null));
  const note = el("p","xp-note","Payout is the USDC refund for this round. GEM is shown before refining." +
    (options.session.deployment.version >= 5 ? " A 10% fee applies at claim. The last holder’s fee goes to the developer." : "") +
    (miners.some(m=>m.mode === "Mixed") ? " Mixed means both manual and AutoMiner entries." : "") +
    (missing ? " A dash means historical data could not be verified." : ""));
  panel.append(heading,scroll,controls,note);
  root.replaceChildren(panel);
}

export async function mountMiners(options) {
  const {root,session,publicRead,current} = options;
  const active = () => root?.isConnected && current();
  if (!active()) return;
  const message = el("div","box empty","Loading miner results…");
  message.setAttribute("role","status");
  root.replaceChildren(message);
  try {
    const read = rpc => readMinerRows({...options,current:active},rpc);
    const miners = await publicRead(session.deployment,read);
    if (active()) renderMiners(options,miners);
  } catch {
    if (!active()) return;
    const retry = el("button",null,"Retry");
    retry.type = "button";
    retry.onclick = () => mountMiners(options);
    message.replaceChildren(document.createTextNode("Couldn’t verify the full miner list."),retry);
  }
}
