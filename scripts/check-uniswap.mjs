// Direct Ink contract reads only. No trading API, credentials, order submission or independent reference.
import {lstatSync,readFileSync} from "node:fs";
import {setDefaultResultOrder} from "node:dns";
import {pathToFileURL} from "node:url";
import {AbiCoder,ZeroAddress,ZeroHash,formatUnits,keccak256} from "ethers";
import {HKT_POOL,STATE_VIEW} from "../frontend/ledger.mjs";
import {openInkReadView,quoteInkBudgets} from "./ink-quotes.mjs";
import {publicDeployment,readSchedule} from "./ink-upkeep.mjs";
import {prelaunchBudgets} from "./ink-reference.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
// https://developers.uniswap.org/docs/protocols/v4/deployments (Ink 57073)
const uni="0x8928074CA1b241D8Ec02815881c1Af11E8bC5219";
const manager="0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32";
const cal="0x0739Cbf29d499e8c6C3c0b2e3bC2151E986AAA3c";
const ethPool="0x45a5aed4efc11ff55290b5504f357d6204f7027d14de4af56c1c23faecfb2583";
const prizePool="0x2edb48a4d01bf1cccd40410c6ed38efdc955bc8d8e8e73c535b7236611df4a5a";
const encoding=AbiCoder.defaultAbiCoder();
const safety={readOnly:true,executable:false,independentReference:false};
const check=ok=>{if(!ok) throw Error("Unverified Ink route");};

async function activePool(view,poolId,fee) {
  const [[owner],[sqrtPriceX96,tick,protocolFee,lpFee],[liquidity]]=await view.calls([
    [STATE_VIEW,"poolManager() view returns(address)"],
    [STATE_VIEW,"getSlot0(bytes32) view returns(uint160,int24,uint24,uint24)",poolId],
    [STATE_VIEW,"getLiquidity(bytes32) view returns(uint128)",poolId]
  ]);
  check(owner===manager && sqrtPriceX96>0n && liquidity>0n && (fee===8388608 || Number(lpFee)===fee));
  return {stateView:STATE_VIEW,sqrtPriceX96:String(sqrtPriceX96),tick:Number(tick),
    protocolFee:Number(protocolFee),lpFee:Number(lpFee),activeLiquidity:String(liquidity)};
}

// Trace the very same inputs passed to quoteInkBudgets. Never label a quote
// by its final token alone. Only Uniswap pools are read through its StateView.
function reader(view) {
  const managers=new Map(),pools=new Map();
  return async function quote(name,input,tokens,market,expected) {
    const hops=[];
    const symbols={[net.usdc]:"USDC",[ZeroAddress]:"ETH",[net.hkt]:"HKT",[net.quotron]:"QUOTRON",[tokens.GEM]:"GEM"};
    const calls=async items=>{
      check(items.length===1);
      const [[to,signature,params]]=items;
      if (signature.startsWith("poolManager(")) {
        if (!managers.has(to)) managers.set(to,view.calls(items));
        return managers.get(to);
      }
      if (signature.startsWith("poolKeyOfMarket(")) return view.calls(items);
      check(signature.startsWith("quoteExactInputSingle("));
      const [key,forward,amount,hookData]=params;
      const poolId=keccak256(encoding.encode(["address","address","uint24","int24","address"],key));
      const [quoter,expectedId,source,target]=expected[hops.length];
      check(to===quoter && poolId===expectedId && hookData==="0x" &&
        key[forward?0:1]===source && key[forward?1:0]===target &&
        amount===(hops.length?BigInt(hops.at(-1).outRaw):input));
      const [[poolManager]]=await managers.get(to);
      const result=await view.calls(items);
      const fee=Number(key[2]);
      if(to===uni && !pools.has(poolId)) pools.set(poolId,activePool(view,poolId,fee));
      hops.push({venue:to===uni?"Uniswap v4":"Calamari",quoter:to,poolManager,poolId,
        from:source,to:target,tokenIn:symbols[source],tokenOut:symbols[target],
        inRaw:String(amount),outRaw:String(result[0][0]),fee,feeMode:fee===8388608?"dynamic":"fixed",
        tickSpacing:Number(key[3]),hooks:key[4],...(to===uni?await pools.get(poolId):{})});
      return result;
    };
    const {[name]:leg}=await quoteInkBudgets({calls},{amounts:{[name]:input},tokens},market);
    check(leg.out>0n && hops.length===expected.length && String(leg.out)===hops.at(-1).outRaw);
    return {status:"quoted",uniswapOnly:hops.every(h=>h.quoter===uni),hops,
      outputRaw:String(leg.out),output:formatUnits(leg.out,18)};
  };
}

export async function checkUniswap({deployment,read,now}={}) {
  const d=deployment===undefined?null:publicDeployment(deployment);
  const view=await openInkReadView({read,now});
  check(view.head.hash!==ZeroHash);
  const {tokens,amounts}=d?await readSchedule(view,d,{includePurchases:false}):{
    tokens:{HKT:net.hkt,QUOTRON:net.quotron,GEM:null},amounts:prelaunchBudgets
  };
  const hkt=[uni,HKT_POOL,net.usdc,net.hkt];
  const plans={
    miner:["HKT",[hkt]],
    motherlode:["HKT",[hkt]],
    prize:["QUOTRON",[[uni,ethPool,net.usdc,ZeroAddress],[cal,prizePool,ZeroAddress,net.quotron]]],
    buyback:["GEM",[hkt,[uni,d?.market?.poolId,net.hkt,tokens.GEM]]]
  };
  const quote=reader(view);
  const rows=await Promise.all(Object.entries(plans).map(async([name,[token,hops]])=>{
    const input=amounts[name];
    const row={token,inputUsdcRaw:String(input),inputUsdc:formatUnits(input,6)};
    if(name==="buyback" && !d?.market)
      return [name,{...row,status:"skipped",reason:"No verified GEM/HKT market. Supply a reviewed launchId and poolId."}];
    if(!input) return [name,{...row,status:"idle",reason:"No pending USDC budget."}];
    try {return [name,{...row,...await quote(name,input,tokens,d?.market,hops)}];}
    catch {return [name,{...row,status:"failed",reason:"Quote unavailable or pool, state or RPC mismatch."}];}
  }));
  await view.confirm();
  const quoted=rows.some(([,r])=>r.status==="quoted");
  const status=rows.some(([,r])=>r.status==="failed")?(quoted?"partial":"failed"):(quoted?"quoted":"idle");
  return {...safety,status,chainId:57073,mode:d?"pending-budgets":"sample",...view.head,
    routes:Object.fromEntries(rows),
    note:"Separate simulations at one block. No combined execution, final receipt or independent price guarantee."};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const args=process.argv.slice(2);
    let deployment;
    if(args.length) {
      check(args.length===2 && args[0]==="--deployment" && /\.json$/i.test(args[1]));
      const st=lstatSync(args[1]);
      check(st.isFile() && st.size<=16384);
      deployment=JSON.parse(readFileSync(args[1],"utf8").replace(/^\uFEFF/,""));
    }
    setDefaultResultOrder("ipv4first");
    const result=await checkUniswap({deployment});
    console.log(JSON.stringify(result,null,2));
    if(result.status==="partial") process.exitCode=2;
    if(result.status==="failed") process.exitCode=1;
  } catch {
    console.error(JSON.stringify({...safety,status:"failed",
      reason:"Check the two Ink RPCs and optional --deployment public.json manifest."}));
    process.exitCode=1;
  }
}
