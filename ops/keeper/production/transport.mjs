// Each public provider limits RPC *methods*, including methods inside a batch.
// Group only pinned contract views. Never wrap an actual transaction simulation or caller-bound call.
import {setTimeout as sleep} from "node:timers/promises";
import {Interface,isHexString,keccak256} from "ethers";
import {rpc} from "../../../scripts/check-ink.mjs";

// mds1/multicall3 deployments.json, chain 57073. Hash independently matches the canonical deployed runtime.
const address="0xcA11bde05977b3631167028862bE2a173976CA11";
const runtime="0xd5c15df687b16f2ff992fc8d767b4216323184a2bbc6ee2f9c398c318e770891";
const abi=new Interface(["function aggregate3((address target,bool allowFailure,bytes callData)[] calls) returns((bool success,bytes returnData)[])"]);
const endpoints=new Set(["https://rpc-gel.inkonchain.com","https://ink-rpc.publicnode.com"]);
const safeMethods=new Set(["eth_chainId","eth_getBlockByNumber","eth_getCode","eth_getBalance","eth_getTransactionCount",
 "eth_getTransactionReceipt","eth_getTransactionByHash","eth_call"]);
const check=value=>{if(!value)throw Error("RPC read verification failed");};
const canGroup=([method,p,tag])=>method==="eth_call"&&p&&Object.keys(p).length===2&&
 isHexString(p.to,20)&&isHexString(p.data,true)&&[10,74].includes(p.data.length)&&/^0x[0-9a-f]+$/.test(tag);

// A shared queue for each host also covers the receipt tracker and repeated pre-sign simulations.
export function createReadTransport({read=rpc,clock=()=>performance.now(),wait=sleep}={}){
 const hosts=new Map();
 function perHost(url){
  const window=[],verified=new Set();
  let pending=[],timer;
  async function paced(calls,retry=true){
   const results=[];
   while(results.length<calls.length){
    const at=clock();
    while(window.length&&at-window[0]>=1120)window.shift();
    if(window.length>=14){await wait(Math.max(1,Math.ceil(1120+window[0]-at)));continue;}
    const part=calls.slice(results.length,results.length+14-window.length);
    window.push(...part.map(()=>at));
    try{
     const response=await read(url,part);
     check(response.length===part.length);
     results.push(...response);
    }catch(error){
     if(!retry||!/429|rate limit|request limit|too many requests/i.test(error?.message))throw error;
     await wait(1350);
     results.push(...await paced(part,false));
    }
   }
   return results;
  }
  async function flush(){
   timer=undefined;
   const jobs=pending;
   pending=[];
   try{
    const unique=new Map(),groups=new Map(),native=[],slots=new Map();
    const key=call=>JSON.stringify(call);
    for(const {items} of jobs)for(const call of items)unique.set(key(call),call);
    for(const [k,call] of unique){
     if(canGroup(call)){
      const tag=call[2];
      if(!groups.has(tag))groups.set(tag,[]);
      groups.get(tag).push([k,call[1]]);
     }else{
      slots.set(k,native.length);
      native.push(call);
     }
    }
    const grouped=[];
    for(const [tag,rows] of groups){
     if(rows.length===1){
      const [[k]]=rows;
      slots.set(k,native.length);
      native.push(unique.get(k));
      continue;
     }
     const codeAt=verified.has(tag)?undefined:native.length;
     if(codeAt!==undefined)native.push(["eth_getCode",address,tag]);
     const data=abi.encodeFunctionData("aggregate3",[rows.map(([,p])=>[p.to,true,p.data])]);
     grouped.push({tag,rows,codeAt,index:native.length});
     native.push(["eth_call",{to:address,data},tag]);
    }
    const result=await paced(native);
    const values=new Map([...slots].map(([k,i])=>[k,result[i]]));
    for(const {tag,rows,codeAt,index} of grouped){
     if(codeAt!==undefined){
      check(keccak256(result[codeAt])===runtime);
      verified.add(tag);
      if(verified.size>12)verified.delete(verified.values().next().value);
     }
     const [parts]=abi.decodeFunctionResult("aggregate3",result[index]);
     check(parts.length===rows.length);
     for(const [i,[k]] of rows.entries())if(parts[i].success)values.set(k,parts[i].returnData);
    }
    for(const job of jobs){
     const row=job.items.map(call=>values.get(key(call)));
     if(row.some(value=>value===undefined))job.reject(Error("Pinned view reverted"));
     else job.resolve(row);
    }
   }catch(error){for(const job of jobs)job.reject(error);}
  }
  return items=>new Promise((resolve,reject)=>{
   pending.push({items,resolve,reject});
   timer??=setTimeout(flush,4);
  });
 }
 return async(url,items)=>{
  check(endpoints.has(url)&&Array.isArray(items)&&items.every(([method])=>safeMethods.has(method)));
  if(!hosts.has(url))hosts.set(url,perHost(url));
  return hosts.get(url)(items);
 };
}
export const productionRead=createReadTransport();
