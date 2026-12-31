// Read-only post-deployment verification from the public manifest. Never accesses a key or a journal.
import {readFileSync} from "node:fs";
import {setDefaultResultOrder} from "node:dns";
import {baselineFor,policyFor,snapshot,decisionFor} from "./engine.mjs";
import {publicDeployment} from "../../../scripts/ink-upkeep.mjs";
import {openInkReadView} from "../../../scripts/ink-quotes.mjs";
import {poolPrices} from "./pool-prices.mjs";
import {productionRead as read} from "./transport.mjs";

setDefaultResultOrder("ipv4first");
const args=process.argv.slice(2);
if(args.length>1||args.length===1&&args[0]!=="--sample")throw Error("Only --sample is supported");
const manifest=JSON.parse(readFileSync(new URL("../../../../../outputs/InkMine-Mainnet/deployment.json",import.meta.url)));
const policy=policyFor(manifest),d=publicDeployment(manifest);
const now=()=>Math.floor(Date.now()/1000);
const print=object=>console.log(JSON.stringify({readOnly:true,...object},(_,v)=>typeof v==="bigint"?String(v):v));
if(!args.length){
 const baseline=await baselineFor(manifest,{read});
 const {observations,balance}=await snapshot(policy,baseline,{read});
 const decision=decisionFor(observations,now());
 if(decision.action!=="idle"||!observations[0].paused)throw Error("Not an idle prelaunch state");
 print({mine:d.mine,baseline,balanceWei:balance,action:decision.action,paused:true,verifiedRuntimeHashes:5});
}else{
 const net=JSON.parse(readFileSync(new URL("../../../config/networks.json",import.meta.url))).inkMainnet;
 const start=performance.now(),view=await openInkReadView({read});
 const [[opening]]=await view.calls([[d.mine,"opening() view returns(address)"]]);
 const amounts={miner:1000000n,motherlode:250000n,buyback:50000000n,prize:5000000n};
 const state={chainId:57073,mine:d.mine,opening,...view.head,tokens:{GEM:d.gem,HKT:net.hkt,QUOTRON:net.quotron},
  amounts,purchaseStatus:[50000000n,30n,0n,5000000n,10n,0n]};
 const skipped={};
 const quotes=await poolPrices({view,state,deployment:d,now:now(),onSkip:(symbol,reason)=>{skipped[symbol]=reason;}});
 await view.confirm();
 print({sampleOnly:true,block:view.head.block,amountsUSDCraw:amounts,quoted:Object.keys(quotes),skipped,
  elapsedMs:Math.round(performance.now()-start)});
 if(Object.keys(quotes).length!==3)process.exitCode=1;
}
