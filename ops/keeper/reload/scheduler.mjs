// Opt-in replacement for the single foreground tick in a future reviewed Keeper release.
// No CLI, process, wallet, secret reader, installer or independent nonce source.
import {isDeepStrictEqual as same} from "node:util";
import {tick as settlementTick,snapshot} from "../production/engine.mjs";
import {quietWindow} from "../production/purchases.mjs";
import {createCandidate} from "./candidate.mjs";

const seconds=()=>Math.floor(Date.now()/1000);
export function createReloadTick(spec){
 const reload=createCandidate(spec);
 let busy=false,preferPurchase=false;
 return async function tick(options){
  if(busy)return {status:"hold",reason:"BUSY"};
  busy=true;
  try{
   if(!spec)return await settlementTick(options);
   const {policy,directory,now=seconds,observe=snapshot,signTransaction,submit,purchases}=options;
   if((signTransaction||submit)&&(options.create||options.observe))throw Error("Live scheduler requires production observations");
   let captured;
   const inspect=async(p,journal,provider)=>{
    const result=await observe(p,journal,provider);
    if(result.observations.length===2&&same(...result.observations)){
     captured={journal,read:provider.read,initial:result.observations[0]};
    }
    return result;
   };
   // Settlement, refunds, proofs, jackpot draws, legacy AutoMiner and any checkpoint hold go first.
   const base=await settlementTick({...options,observe:inspect,purchases:undefined});
   if(!captured||base.status!=="idle"||!["idle","deferBuys","executeBuys"].includes(base.action))return base;
   const {initial,read,journal}=captured;
   const context={policy,directory,read,now,journal,signTransaction,submit};
   const canBuy=()=>purchases&&["deferBuys","executeBuys"].includes(base.action)&&quietWindow(initial,now());
   if(preferPurchase&&canBuy()){
    preferPurchase=false;
    return {...base,...await purchases(context)};
   }
   const {kind,warning,...outcome}=await reload({...context,initial,reloadAllowed:options.reloadAllowed});
   if(kind==="handled"){
    preferPurchase=true;
    return {...base,...outcome};
   }
   if(kind==="preempt"||now()-initial.timestamp>12){
    // At most one bounded rerun, with all optional work disabled.
    return await settlementTick({...options,purchases:undefined});
   }
   const extra=warning?{reloadWarning:warning}:outcome;
   if(canBuy())return {...base,...extra,...await purchases(context)};
   return {...base,...extra};
  }finally{busy=false;}
 };
}
