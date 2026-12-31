// One reviewed Ink launch. Reads only public artifacts and JSON-RPC. No account files.
import {lstatSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {isDeepStrictEqual as equal} from "node:util";
import {formatEther,getAddress,id,isHexString,keccak256,parseEther,toQuantity,toUtf8Bytes} from "ethers";
import {rpc,readWithRetry} from "./check-ink.mjs";
import {openInkReadView} from "./ink-quotes.mjs";
import {publicDeployment,readSchedule} from "./ink-upkeep.mjs";
import {openingQuotes} from "./check-opening.mjs";

export const dir=fileURLToPath(new URL("../../../outputs/InkMine-Mainnet/",import.meta.url));
export const owner="0xc91c538cbB71C6E1C63361F816F9Ccdb4fD5dD9c";
const dev="0x4B390e80e8863A14b44EAB4B365588f1e4A1d2D4";
const launcher="0x1e0a08cE4EC49C55113E133830e1A485bD01A711";
const planPin="0x5c339d40f8867a9d0907e82ce5290e3d8b31d5770300217ae4f54ccba09c0ca0";
// Runtime hashes include all constructor immutables, independently reproduced on an Ink fork.
export const expected={
  chainId:57073,keeper:"0xD7F59904C285779A272C10d4557ED3ed74F8599b",
  mine:"0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38",
  adapter:"0x683848727b6CF60adEbF4cf61A4C1E2d4593B569",
  vault:"0xd9A4A99ABa6664d71405F893764F678ec297064E",
  autoMiner:"0x448b4B7E286Df04b20088b57083458cE1610385f",
  gem:"0x950001ef0f9CaCD550BE41016f6cD65b26b7C8C8",
  hashes:{
    mine:"0x931ddd8dcd94981b0fe797d1bc3a738db694f5b7fafde0f880b8f2fbcd202786",
    adapter:"0xf45331e460c2ebee8b7b92d474f995d0a83319ad0c166cd00c9b3a6e6892a900",
    gem:"0x902cf2eba7c913125e2330e8de304e8f0b4d348f4ca795a33c176dff1d3ce8d5",
    vault:"0x9b8dde812e1a77b54ade24c1769bbcfcb104c1d34f4ea5e565aab2a98b8c8b4f",
    autoMiner:"0x1b9f403fef186f90e20dcc0dd288fad7d76e6bc03ec2c0e13e785e3c10b7605a"
  },
  market:{launchId:"8",poolId:"0xd083fabc5374a84d4cbb7f9711c160e4e7f3a6d7e6416111944ef97d8d30bc10"}
};
const {mine,gem,keeper}=expected;
const opening="0x098Ae78d2a4D8791ABAf737443bfF341c73AE9E9";
const verifier="0x4AE1eF407956C928f21484FCC29E4867130BD194";
const burn="0x3F13837912ba3cd885aD099C3919ad286fe3Dc49";
export const tx=Object.freeze({from:owner,to:mine,value:"0x0",data:id("setPaused(bool)").slice(0,10)+"0".repeat(64)});
const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const urls=[net.rpcUrl,net.rpcUrlSecondary];
export function check(ok,msg){if(!ok)throw Error(msg)}
export function jsonFile(dir,name) {
  const file=join(dir,name), stat=lstatSync(file);
  check(stat.isFile()&&stat.size<65536,"Missing or invalid public record");
  return JSON.parse(readFileSync(file,"utf8"));
}
export function evidence(folder=dir){
  const deployment=jsonFile(folder,"deployment.json");
  const {planHash,...plan}=jsonFile(folder,"deployment-plan.json");
  check(planHash===planPin&&keccak256(toUtf8Bytes(JSON.stringify(plan)))===planPin,"Deployment plan changed");
  check(equal(deployment,expected),"Unexpected deployment, role, runtime hash or market");
  const history=plan.steps.map((step,i)=>{
    const r=jsonFile(folder,(i+1)+"-verified.json");
    check(r.index===i&&isHexString(r.hash,32)&&isHexString(r.blockHash,32)&&Number.isSafeInteger(r.block)&&
      r.block>0&&r.method===step.method&&(i!==6||equal(r.deployment,deployment)),"Check deployment receipt "+(i+1));
    return {hash:r.hash,block:r.block,blockHash:r.blockHash,step};
  });
  return {d:publicDeployment(deployment),history};
}
// Each provider counts individual methods in batches. Share a rolling budget between
// history, state, gas and price checks, including concurrent readSchedule requests.
export function limiter(clock=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  const buckets=new Map();
  return async function reserve(url,n,fn){
    check(n>0&&n<=6,"Invalid RPC batch size");
    if(!buckets.has(url))buckets.set(url,[]);
    const recent=buckets.get(url);
    for(let attempt=0;;attempt++){
      for(;;){
        const now=clock();
        while(recent.length&&recent[0]+1100<=now)recent.shift();
        if(recent.length+n<=12){recent.push(...Array(n).fill(now));break}
        await sleep(recent[recent.length+n-13]+1100-now);
      }
      try{return await fn()}
      catch(e){
        if(attempt>=2||!/HTTP 429|request limit|rate limit|too many requests/i.test(e.message))throw e;
        await sleep(1250*(attempt+1));
      }
    }
  };
}
const reserve=limiter();
async function read(url,calls){
  const results=[];
  for(let i=0;i<calls.length;i+=6){
    const batch=calls.slice(i,i+6);
    results.push(...await readWithRetry((u,b)=>reserve(u,b.length,()=>rpc(u,b)),url,batch));
  }
  return results;
}
const both=fn=>Promise.all(urls.map(fn));
const same=([a,b])=>{check(equal(a,b),"Ink RPC mismatch");return a};
const zero=toQuantity(0n);

export function validateReceipt(t,r,h,hash,step,from){
  check(t.hash===hash&&r.transactionHash===hash&&Number(t.chainId)===57073&&
    getAddress(t.from)===from&&getAddress(r.from)===from&&Number(t.nonce)===step.nonce&&
    t.value===zero&&keccak256(t.input)===step.dataHash&&r.status==="0x1"&&
    t.blockHash===r.blockHash&&r.blockHash===h.hash&&isHexString(h.hash,32)&&
    t.blockNumber===r.blockNumber&&r.blockNumber===h.number&&t.transactionIndex===r.transactionIndex&&
    h.transactions[Number(r.transactionIndex)]===hash&&
    (step.to?getAddress(t.to)===step.to&&getAddress(r.to)===step.to:
      t.to===null&&r.to===null&&getAddress(r.contractAddress)===step.predicted),
    "Transaction / receipt mismatch or failed transaction");
  if(from===owner){
    check(t.input===tx.data&&r.logs.some(l=>getAddress(l.address)===mine&&!l.removed&&
      l.topics.length===1&&l.topics[0]===id("MaintenanceChanged(bool)")&&l.data==="0x"+"0".repeat(64)),
      "Missing MaintenanceChanged(false) event");
  }
  return {hash,block:Number(h.number),blockHash:h.hash,time:Number(h.timestamp),gasUsed:Number(r.gasUsed)};
}
async function deploymentReceipts(history){
  const results=await both(async url=>{
    const records=[];
    for(let i=0;i<history.length;i+=3){
      const batch=history.slice(i,i+3);
      const data=await read(url,batch.flatMap(({hash,block})=>[
        ["eth_getTransactionByHash",hash],["eth_getTransactionReceipt",hash],["eth_getBlockByNumber",toQuantity(block),false]]));
      batch.forEach(({hash,block,blockHash,step},j)=>{
        const result=validateReceipt(...data.slice(3*j,3*j+3),hash,step,launcher);
        check(result.block===block&&result.blockHash===blockHash,"Deployment receipt changed");
        records.push(result);
      });
    }
    return records;
  });
  return same(results);
}
export async function currentNonce(){
  const [latest,pending]=same(await both(url=>read(url,["latest","pending"].map(tag=>["eth_getTransactionCount",owner,tag]))));
  check(latest===pending&&Number.isSafeInteger(Number(latest))&&Number(latest)>=0,"Owner nonce changed or pending");
  return Number(latest);
}
async function cost(view){
  const [balance]=same(await both(url=>read(url,[["eth_getBalance",owner,toQuantity(view.head.block)]])));
  const fees=await both(url=>reserve(url,2,async()=>{
    const response=await fetch(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(16000),
      headers:{"Content-Type":"application/json"},body:JSON.stringify([
        {jsonrpc:"2.0",id:1,method:"eth_estimateGas",params:[tx,toQuantity(view.head.block)]},
        {jsonrpc:"2.0",id:2,method:"eth_gasPrice",params:[]}
      ])});
    check(response.ok,"Gas quote HTTP "+response.status);
    const list=await response.json();
    if(JSON.stringify(list).match(/request limit|rate limit|too many requests/i))throw Error("RPC rate limit");
    return [1,2].map(id=>BigInt(list.find(x=>x.id===id)?.result??0));
  }));
  check(fees.every(([gas,price])=>gas>0n&&price>0n&&gas<1000000n),"Invalid gas estimate");
  const [gas,price]=[0,1].map(i=>fees[0][i]>fees[1][i]?fees[0][i]:fees[1][i]);
  check(BigInt(balance)>2n*gas*price,"Insufficient Owner gas balance");
  return {gas:String(gas),fee:formatEther(gas*price)};
}

export function requireQuotes(rows){
  check(rows.length===3&&rows.every(({gem,hkt},i)=>gem===["0.9","4.5","9"][i]&&hkt&&parseEther(hkt)>0n),
    "GEM → HKT 卖出模拟失败或无报价，暂不开矿。");
}
async function preflight(view,d,createdAt){
  const tag=toQuantity(view.head.block);
  const {owner:admin,fees,opening:controller,paused,retired,purchasesPaused,roundId,ownerDeadline,
    adapterReadyAt,upkeep,amounts,autoDue,purchaseStatus}=await readSchedule(view,d);
  check(admin===owner&&fees===dev&&controller===opening&&paused&&!retired&&!purchasesPaused&&roundId===0n&&
    !ownerDeadline&&!adapterReadyAt&&upkeep.slice(1).every(x=>!x)&&Object.values(amounts).every(x=>!x)&&!autoDue[0]&&
    equal(purchaseStatus,[50000000n,30n,0n,5000000n,10n,0n]),"Unexpected owner, mine state or purchase policy");
  await view.code({[opening]:"0x30084fb916c811cd8da0784af57e781d38cbd0fd891297890a222fbde89f392c",
    [verifier]:"0x3e37ecb13992d8b15d7271c80d8c5d3fc72262c74964273583336b9d0727145b"});
  const checks=[
    [mine,"rewardPool","uint256",parseEther("90000")],[mine,"gemReleased","uint256",0n],
    [mine,"minDeployPerTile","uint256",10000n],[mine,"verifier","address",verifier],[mine,"burnPool","address",burn],
    [gem,"creator","address",dev],[burn,"useBurnSink","bool",false],[burn,"startedAt","uint256",BigInt(createdAt)]
  ];
  const values=await view.calls([...checks.map(([a,n,t])=>[a,n+"() view returns("+t+")"]),
    [gem,"balanceOf(address) view returns(uint256)",mine]]);
  checks.forEach(([,name,,v],i)=>check(values[i][0]===v,"Unexpected "+name));
  check(values.at(-1)[0]===parseEther("90000"),"Unexpected GEM reserve");
  const [burnCode,adminCode,keeperCode,simulation]=same(await both(url=>read(url,[
    ["eth_getCode",burn,tag],["eth_getCode",owner,tag],["eth_getCode",keeper,tag],["eth_call",tx,tag]
  ])));
  // Only startedAt varies between the fork and production. Check its value above.
  const code=Buffer.from(burnCode.slice(2),"hex");
  check(code.length===4491&&keccak256(code.fill(0,224,256))==="0x2a13c1abfee9d09b8fc6e818b5271c0a65fcb2a8feda63006ea9c93b9bfc9b80"&&
    adminCode==="0x"&&keeperCode==="0x"&&simulation==="0x","Unexpected BurnPool, operator or opening result");
}
export async function review(){
  const {d,history}=evidence();
  const [records,nonce]=await Promise.all([deploymentReceipts(history),currentNonce()]);
  const view=await openInkReadView({read});
  check(records.every(x=>x.block<view.head.block),"Waiting for funding confirmations");
  const [,fees,quotes]=await Promise.all([preflight(view,d,records[2].time),cost(view),openingQuotes(view,d.market,gem)]);
  requireQuotes(quotes);
  check(nonce===await currentNonce(),"Owner nonce changed");
  await view.confirm();
  return {tx,nonce,head:view.head,quotes,...fees};
}

export async function verify(hash,nonce){
  check(isHexString(hash,32)&&Number.isSafeInteger(nonce)&&nonce>=0,"Invalid opening hash or nonce");
  const step={to:mine,nonce,dataHash:keccak256(tx.data)};
  const result=same(await both(async url=>{
    const [t,r]=await read(url,[["eth_getTransactionByHash",hash],["eth_getTransactionReceipt",hash]]);
    const [h]=await read(url,[["eth_getBlockByNumber",r.blockNumber,false]]);
    return validateReceipt(t,r,h,hash,step,owner);
  }));
  const view=await openInkReadView({read});
  check(view.head.block>=result.block+2,"Waiting for confirmation");
  await view.code({[mine]:expected.hashes.mine});
  const [[paused],[admin],[retired],[window,deadline]]=await view.calls([
    [mine,"paused() view returns(bool)"],[mine,"owner() view returns(address)"],[mine,"retired() view returns(bool)"],
    [mine,"currentWindow() view returns(uint256,uint256,uint256)"]]);
  check(!paused&&!retired&&admin===owner&&window>0n&&deadline>0n,"Unexpected state after opening");
  await view.confirm();
  return {...result,nonce,paused:false,confirmedAt:view.head.block,window:String(window),deadline:String(deadline)};
}
