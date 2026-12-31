// All quotes come from the configured pools at identical USDC sizes on Ink.
// Time-separated samples catch transient moves, not sustained mispricing.
import {quoteInkBudgets} from "../../../scripts/ink-quotes.mjs";
import {purchaseSchedule} from "../../../scripts/purchase-window.mjs";

const routes={HKT:["miner","motherlode"],QUOTRON:["prize"],GEM:["buyback"]};
const unit=1_000_000n, bps=10_000n, max=(1n<<256n)-1n;
const check=(value,reason)=>{if(!value)throw Error(reason);};
const ceil=(a,b)=>(a+b-1n)/b;
const positive=v=>typeof v==="bigint"&&v>0n&&v<(1n<<127n);
function stable(current,previous){
  check(current*100n>=previous*97n&&current*100n<=previous*103n,"POOL_MOVED");
}
function bound(symbol,names,amounts,samples,at){
  let minimum=0n, maximum=max;
  for(const name of names){
    const input=amounts[name];
    const mid=name==="prize"?"eth":name==="buyback"?"hkt":null;
    const [current,...older]=samples.map(s=>s[name]);
    for(const row of [current,...older]){
      check(row?.input===input&&positive(row.out)&&(!mid||positive(row[mid])),"POOL_UNAVAILABLE");
    }
    for(const row of older){
      stable(current.out,row.out);
      if(mid){
        stable(current[mid],row[mid]);
        stable(current.out*row[mid],row.out*current[mid]);
      }
    }
    // The mine floors input * rate / 1e6. Round both divisions up to keep
    // the minimum received at least 99% of the current net quote, even for dust.
    const low=ceil(ceil(current.out*9900n,bps)*unit,input);
    const high=current.out*unit/input;
    if(low>minimum)minimum=low;
    if(high<maximum)maximum=high;
  }
  check(minimum>0n&&maximum>=minimum&&names.every(k=>amounts[k]*maximum<=max),
    symbol==="HKT"?"NO_SHARED_HKT_RATE":"UNFILLABLE_RATE");
  return {minimumPerUsdc:minimum,maximumPerUsdc:maximum,validUntil:at+120};
}

export async function poolPrices({view,state,deployment,now,onSkip}){
  const {head}=view;
  check(state.chainId===57073&&state.mine===deployment.mine&&state.tokens.GEM===deployment.gem&&
    state.hash===head.hash&&state.block===head.block&&state.timestamp===head.timestamp&&
    Number.isSafeInteger(now)&&Number.isSafeInteger(head.timestamp)&&head.timestamp<=now&&
    now-head.timestamp<=12,"INVALID_QUOTE_HEAD");
  if(state.paused||state.purchasesPaused||state.retired||state.processing)return {};
  const schedule=purchaseSchedule(state);
  const amounts={miner:state.allocating?0n:state.amounts.miner,motherlode:state.amounts.motherlode,
    prize:schedule.QUOTRON.eligible?state.amounts.prize:0n,buyback:schedule.GEM.eligible?state.amounts.buyback:0n};
  check(Object.values(amounts).every(x=>x===0n||positive(x)),"INVALID_BUDGET");
  if(!Object.values(amounts).some(Boolean))return {};
  const sample=async v=>{
    const legs=await quoteInkBudgets(v,{tokens:state.tokens,amounts},deployment.market);
    await v.confirm();
    return legs;
  };
  const samples=await Promise.all([sample(view),...[60,180].map(async lag=>sample(await view.historical(lag)))]);
  const prices={};
  for(const [symbol,legs] of Object.entries(routes)){
    const active=legs.filter(k=>amounts[k]);
    if(!active.length)continue;
    try{prices[symbol]=bound(symbol,active,amounts,samples,head.timestamp);}
    catch(error){onSkip?.(symbol,error.message);}
  }
  return prices;
}
