// Pure calculations only. Addresses and amounts in a snapshot come from a
// single verified Ink block. The host owns all reads and transaction handling.
const MAX = (1n << 256n) - 1n;
const ZERO = "0x" + "0".repeat(40);
const uint = n => typeof n === "bigint" && n >= 0n && n <= MAX;
const bool = v => typeof v === "boolean";
const address = v => typeof v === "string" && /^0x[0-9a-f]{40}$/i.test(v) && v !== ZERO;
const same = (a,b) => address(a) && address(b) && a.toLowerCase() === b.toLowerCase();
const hash = v => typeof v === "string" && /^0x[0-9a-f]{64}$/i.test(v) && !/^0x0+$/.test(v);
const requireThat = (condition,reason) => { if (!condition) throw Error(reason); };
const assets = ["mine","usdc","gem","hkt","quotron"];

export function verified(release,s) {
  if (!release || !s || s.chainId !== 57073 || release.chainId !== s.chainId ||
      !same(s.mine,release.mine) || !same(s.factoryMine,release.mine) ||
      !same(s.factory,release.factory) || !hash(release.factoryHash) ||
      s.factoryHash !== release.factoryHash || s.factoryVersion!==1n || !address(s.wallet) ||
      !assets.every(k=>address(release[k]))) return false;
  const unique = [s.wallet,s.factory,...assets.map(k=>release[k])].map(a=>a.toLowerCase());
  if (new Set(unique).size !== unique.length) return false;
  if (!uint(s.block) || !s.block || !Number.isSafeInteger(s.timestamp) || s.timestamp<=0 ||
      ![s.paused,s.retired,s.settling,s.entryOpen,s.busy,s.stale].every(bool) ||
      ![s.walletUsdc,s.round,s.closesAt,s.epoch,s.drawClosesAt,s.totalPower].every(uint)) return false;
  if (s.accountOf === ZERO) return s.miner == null;
  const m=s.miner;
  if (!m || !m.plan || !m.funds || !m.due || m.runtimeChecked !== true || m.registered!==true ||
      !same(m.address,s.accountOf) || unique.includes(m.address.toLowerCase()) ||
      !same(m.owner,s.wallet) || !same(m.factory,s.factory) ||
      !assets.every(k=>same(m[k],release[k]))) return false;
  const {plan:p,funds:f,due}=m;
  return bool(p.paused) && Array.isArray(p.tiles) &&
    [m.streak,m.entered,m.surplus,p.perTile,p.last,p.remaining,p.total,p.revision,due.id,due.deadline,due.revision,
      f.cash,f.pendingUsdc,f.grossGem,f.principalGem,f.pendingHkt,f.availablePower,f.prizeBalance].every(uint) &&
    m.entered <= s.totalPower && p.remaining<=p.total && p.total<=1000n &&
    (!p.remaining || (validTiles(p.tiles) && p.perTile>=10000n)) &&
    due.revision===p.revision && (!due.id || (due.id===s.round && due.id>p.last && due.deadline===s.closesAt &&
      p.remaining>0n && !p.paused && available(f)>=p.perTile*BigInt(p.tiles.length)));
}

export function units(input) {
  if (typeof input !== "string" || input.length>78 || !/^(?:[0-9]+(?:\.[0-9]{0,6})?|\.[0-9]{1,6})$/.test(input)) return null;
  const [whole,part=""]=input.split(".");
  const amount=BigInt(whole || "0")*1000000n+BigInt(part.padEnd(6,"0"));
  return amount<MAX ? amount : null;
}

export function fmt(n,decimals=6) {
  if (typeof n!=="bigint") return "—";
  const scale=10n**BigInt(decimals);
  const frac=String(n%scale).padStart(decimals,"0").slice(0,6).replace(/0+$/,"");
  if (n>0n && n<scale && !frac) return "<0.000001";
  return (n/scale).toLocaleString("en-US")+(frac?"."+frac:"");
}
export const usd = n => fmt(n)+" USDC";
export const list = tiles => tiles.map(id=>"#"+String(Number(id)+1).padStart(2,"0")).join(" · ");
const validTiles=tiles=>Array.isArray(tiles) && tiles.length>=1 && tiles.length<=25 &&
  tiles.every(id=>Number.isInteger(id) && id>=0 && id<25) && new Set(tiles).size===tiles.length;
export const available = f => f ? f.cash+f.pendingUsdc : 0n;
export function gemBreakdown(f) {
  const raw=f.principalGem>f.grossGem ? f.grossGem : f.principalGem;
  const fee=raw/10n;
  return {raw,refined:f.grossGem-raw,fee,net:f.grossGem-fee};
}

export function planPreview(s,draft) {
  const tiles=validTiles(s.tiles) ? [...s.tiles].sort((a,b)=>a-b) : [];
  const cost=tiles.length && uint(s.perTile) ? s.perTile*BigInt(tiles.length) : 0n;
  const rounds=/^[1-9][0-9]{0,3}$/.test(draft.rounds) ? BigInt(draft.rounds) : 0n;
  const deposit=units(draft.deposit===""?"0":draft.deposit);
  const balance=available(s.miner?.funds);
  const missing=cost>balance ? cost-balance : 0n;
  const limit=cost*rounds;
  let error="";
  if (!tiles.length) error="Select up to 25 different tiles on the board.";
  else if (cost===0n || s.perTile<10000n) error="Set at least 0.01 USDC per tile on the board.";
  else if (!rounds || rounds>1000n) error="Choose 1 to 1,000 whole rounds, including the first.";
  else if (!uint(limit)) error="Reduce the amount per tile.";
  else if (deposit===null || !uint(balance+deposit)) error="Enter USDC with up to six decimal places.";
  else if (deposit>s.walletUsdc) error="Insufficient wallet USDC.";
  else if (deposit<missing) error="Deposit at least "+usd(missing)+" for the first round.";
  return {tiles,cost,rounds,deposit,limit,missing,error};
}

export function stale(s,now) {
  return s.stale || !Number.isSafeInteger(now) || s.timestamp>now+3 || now-s.timestamp>18;
}

// Results describe intent, never calldata. The only wallet funding paths are
// an explicit start deposit or top-up approved for exactly the displayed sum.
export function action(release,s,draft,method,now=Math.floor(Date.now()/1000)) {
  requireThat(verified(release,s),"Reconnect to the verified Ink miner.");
  requireThat(!stale(s,now),"Waiting for fresh chain data.");
  requireThat(!s.busy,"Wait for the current transaction.");
  const {miner:m}=s, p=m?.plan, f=m?.funds;
  const live=p?.remaining>0n, open=!s.paused && !s.retired;
  const inWindow=open && s.entryOpen && !s.settling && s.closesAt>BigInt(now) && s.round>0n;
  const funds=available(f);
  const make=(title,detail,args=[],amount=0n,guard=[])=>{
    const to=method==="create"?s.factory:m.address;
    const approval=amount ? Object.freeze({token:release.usdc,spender:to,amount}) : null;
    // Ignore a new block by itself. Invalidate the review on a changed wallet,
    // miner, plan revision, next entry, or action-specific guard.
    const review=JSON.stringify([s.wallet,to,method,args,amount,p?.revision,p?.last,p?.remaining,guard],
      (_,v)=>typeof v==="bigint"?v.toString():v);
    return Object.freeze({method,from:s.wallet,to,chainId:s.chainId,args:Object.freeze(args),approval,title,detail,review});
  };
  if (method==="create") {
    requireThat(draft.enabled && !m && !s.retired,"Choose Auto-reload first.");
    return make("Create dedicated miner","One miner per wallet. Creating it costs gas and moves no USDC. Only you can fund it and claim its rewards.");
  }
  requireThat(m,"Create your miner first.");
  if (method==="start") {
    requireThat(draft.enabled && !live,"Choose Auto-reload to set up a new plan.");
    requireThat(inWindow && s.round>p.last,"Wait for the next open round.");
    const {tiles,cost,limit,rounds,deposit,error}=planPreview(s,draft);
    requireThat(!error,error);
    return make("Start in round #"+s.round,
      list(tiles)+"\n"+usd(s.perTile)+" per tile · "+usd(cost)+" per round\n"+
      rounds+" rounds maximum · "+usd(limit)+" maximum deployed, including reused refunds.\n"+
      "Deposit "+usd(deposit)+" now. The first entry is immediate. Later entries spend only this miner’s cash and settled refunds.",
      [s.round,Object.freeze(tiles),s.perTile,rounds,deposit],deposit,[s.closesAt,funds]);
  }
  if (method==="topUp") {
    const amount=units(draft.topUp);
    requireThat(live && !s.retired,"Top-ups need an unfinished plan.");
    requireThat(amount && amount<=s.walletUsdc && uint(funds+amount),"Enter a positive amount within your wallet balance.");
    return make("Add "+usd(amount),"This moves wallet USDC to your miner. Your "+p.remaining+
      " remaining rounds and per-round cap stay the same.",[amount],amount);
  }
  if (method==="pause" || method==="resume") {
    const resume=method==="resume";
    requireThat(live && p.paused===resume && (!resume || open),"This plan cannot change status right now.");
    return make(resume?"Resume Auto-reload":"Pause Auto-reload",resume?
      "The miner can spend up to "+usd(p.perTile*BigInt(p.tiles.length))+" each round for "+p.remaining+" more entries.":
      "Pause future entries. An entry confirmed before this transaction still counts.");
  }
  if (method==="stop" || method==="withdraw") {
    const stop=method==="stop";
    requireThat(stop ? live : funds+m.surplus>0n && (!live || p.paused || !open),"Pause the plan before withdrawing.");
    return make(stop?"Stop & refund":"Withdraw USDC",
      (stop?"Cancel the remaining entries. ":live?"The plan stays paused. ":"")+
      "Return "+usd(f.cash+m.surplus)+" held in the miner and collect up to "+usd(f.pendingUsdc)+
      " in settled refunds. An entry already confirmed stays in its round. Withdraw any later refund separately.",[],0n,[f.cash,f.pendingUsdc,m.surplus]);
  }
  if (method==="run") {
    requireThat(inWindow && live && !p.paused && m.due.id===s.round && m.due.deadline>BigInt(now),
      "No entry is due in the current window.");
    return make("Enter round #"+s.round,"Use "+usd(p.perTile*BigInt(p.tiles.length))+
      " from this miner for one scheduled entry. You pay gas. A keeper may enter first.",[m.due.id,m.due.revision]);
  }
  if (method==="claimTokens") {
    const {fee,net}=gemBreakdown(f);
    requireThat(f.grossGem>0n && !s.settling,"Wait for settled GEM rewards.");
    return make("Claim GEM","Estimated "+fmt(net,18)+" GEM after "+fmt(fee,18)+
      " GEM refining fee. Only Unrefined GEM pays 10%. Your wallet receives the final onchain amount.",[],0n,[f.grossGem,f.principalGem]);
  }
  if (method==="claimHkt" || method==="claimQuotron") {
    const hkt=method==="claimHkt", amount=hkt?f.pendingHkt:f.prizeBalance;
    requireThat(amount>0n,"Nothing to claim.");
    return make("Claim "+(hkt?"HKT":"QUOTRON"),"Send "+fmt(amount,18)+(hkt?" HKT":" QUOTRON")+" to your wallet.",[],0n,[amount]);
  }
  if (method==="enterDraw") {
    const amount=units(draft.power);
    requireThat(open && s.epoch>0n && (!s.drawClosesAt || s.drawClosesAt>BigInt(now)),"Draw entries are closed.");
    requireThat(amount && amount<=f.availablePower,"Enter Power within this miner’s balance.");
    return make("Enter draw #"+s.epoch,"Commit "+fmt(amount)+" Power from this miner. Entries are final unless the draw is voided. Claim a winning QUOTRON here.",
      [s.epoch,amount],0n,[m.entered,s.drawClosesAt]);
  }
  throw Error("Unsupported miner action.");
}
