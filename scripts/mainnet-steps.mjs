import {readFileSync,writeFileSync,mkdirSync,existsSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {getAddress,Interface,keccak256,concat,ZeroAddress,toQuantity,parseEther,formatEther,id,zeroPadValue} from "ethers";
import {localRoles,home} from "./ink-accounts.mjs";
import {net,sameBlock} from "./gem-preflight.mjs";
import {rpc,readWithRetry} from "./check-ink.mjs";
import {loadArtifacts,deploymentPlan} from "./plan-ink.mjs";
import {publicDeployment} from "./ink-upkeep.mjs";
export const dest=fileURLToPath(new URL("../../../outputs/InkMine-Mainnet/",import.meta.url));
mkdirSync(dest,{recursive:true});
export const check=(v,s)=>{if(!v)throw Error(s)};
export const get=p=>JSON.parse(readFileSync(p,"utf8"));
export const save=(path,v)=>writeFileSync(path,JSON.stringify(v,null,2)+"\n",{flag:"wx"});
const e=get(join(home,"gem-open-verified.json")).evidence;
const roles=localRoles();
const gem=e.gem;
const inputs={chainId:57073,blockNumber:e.blockNumber,blockHash:e.blockHash,...roles,latestNonce:3,pendingNonce:3,
 gem,gemDecimals:18,launcherGemBalanceRaw:e.deployerBalanceRaw,minimumPerTileUsdc:"0.01",pool:e.pool,
 creationHashes:{PrizeVault:"0x4b43455cefe4f5dbc05797fc3eac3fbaeb79449bd0eff59be265ac6e329cb52e",InkV4Adapter:"0xbdab15712d207a31cb755fdcf5d43ee4a3f821a73a717cc28c37836839acec04",InkMainnetMine:"0x768444a1e76872a15342c3f65f7ebd660b3d8a527b0639d60ff38d509248fd5e"}};
export const artifacts=loadArtifacts(),plan=deploymentPlan(inputs,artifacts);
const {launcher,keeper,feeRecipient,owner}=roles,{vault,adapter,mine}=plan.contracts;
const a={vault,adapter,mine,gem,keeper,feeRecipient,owner,launcher};
export const addresses=Object.freeze(a);
check(gem==="0x950001ef0f9CaCD550BE41016f6cD65b26b7C8C8"&&e.launchTx==="0x5f6e9c4e99c26d49d5577751495b3f41aa1a0fcab49506265fc6c4c036164c4b"&&e.launchId==="8"&&e.pool.id==="0xd083fabc5374a84d4cbb7f9711c160e4e7f3a6d7e6416111944ef97d8d30bc10"&&
 launcher===e.deployer&&feeRecipient===e.dev&&owner==="0xc91c538cbB71C6E1C63361F816F9Ccdb4fD5dD9c"&&
 keeper==="0xD7F59904C285779A272C10d4557ED3ed74F8599b"&&mine==="0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38","Incorrect accounts, deployment nonces or GEM");
const urls=[net.rpcUrl,net.rpcUrlSecondary],amount=parseEther("90000");
const read=(u,c)=>readWithRetry(rpc,u,c);
const dual=f=>Promise.all(urls.map(f));
const same=(arr,what)=>{check(arr.length===2&&arr[0]===arr[1],"RPC mismatch: "+what);return arr[0]};
const kinds=["PrizeVault","InkV4Adapter","InkMainnetMine"];
export function prepare(i){
 const s=plan.steps[i];
 const x=i<3?artifacts[kinds[i]]:null;
 const data=x?concat([x.bytecode.object,new Interface(x.abi).encodeDeploy(s.args)]):
 new Interface(["function "+s.method]).encodeFunctionData(s.method,s.args);
 check(keccak256(data)===s.dataHash&&s.nonce===i+3&&s.valueWei==="0","Deployment payload mismatch");
 return {from:launcher,...(s.to?{to:s.to}:{}),data,value:"0x0"};
}
const sig={paused:"bool",retired:"bool",rewardPool:"uint256",gemReleased:"uint256",minDeployPerTile:"uint256",
  roundBlocks:"uint256",revealTimeout:"uint256",useBurnSink:"bool",balanceOf:"uint256",totalSupply:"uint256"};
function spec([to,k,...args]){
 const abi=new Interface(["function "+k+"("+(args.length?"address":"")+") view returns("+ (sig[k]||"address")+")"]);
 return {to,k,abi,query:{to,data:abi.encodeFunctionData(k,args)}};
}
async function values(rows,tag){
 const items=rows.map(spec),out=[];
 for(let i=0;i<items.length;i+=12){
  const group=items.slice(i,i+12);
  const res=await sameBlock(group.map(r=>["eth_call",r.query,tag]));
  out.push(...res.map((v,n)=>group[n].abi.decodeFunctionResult(group[n].k,v)[0]));
 }
 return out;
}
export async function snapshot(){
 const rows=await dual(u=>read(u,[["eth_chainId"],["eth_getBlockByNumber","latest",false]]));
 const nums=rows.map(([id,h])=>{check(BigInt(id)===57073n&&Math.abs(Date.now()/1000-Number(h.timestamp))<60,"Wrong chain or stale head");return Number(h.number)});
 check(Math.abs(nums[0]-nums[1])<15,"Nodes not synchronized");
 const block=Math.min(...nums)-1,tag=toQuantity(block);
 const heads=await dual(u=>read(u,[["eth_getBlockByNumber",tag,false]]));
 const hash=same(heads.map(([h])=>h.hash),"block");
 return {tag,block,hash,time:Number(heads[0][0].timestamp)};
}
export function matchCode(code,d,name){
 const obj=d.deployedBytecode;
 check(code?.length>4&&code.length===obj.object.length,"Code length "+name);
 const masked=Buffer.from(code.slice(2),"hex");
 for(const group of Object.values(obj.immutableReferences??{}))for(const {start,length} of group)masked.fill(0,start,start+length);
 check(keccak256(masked)===keccak256(obj.object),"Runtime mismatch "+name);
}
export async function state(i,head){
 const {tag}=head;
 const parts=[vault,adapter,mine];
 const [g,sender,controller,kcode,...codes]=await sameBlock([gem,launcher,owner,keeper,...parts].map(x=>["eth_getCode",x,tag]));
 check(keccak256(g)===e.gemCodeHash&&[sender,controller,kcode].every(x=>x==="0x"),"GEM or signer code changed");
 for(let j=0;j<3;j++){
  if(i>j)matchCode(codes[j],artifacts[kinds[j]],kinds[j]);
  else check(codes[j]==="0x","Contract already deployed, check previous transaction");
 }
 const rows=[[gem,"creator",feeRecipient],[gem,"balanceOf",i<6?amount:0n,launcher],[gem,"balanceOf",i<6?0n:amount,mine]];
 if(i>=1)rows.push([vault,"quotron",net.quotron],[vault,"deployer",launcher],[vault,"mine",i>=5?mine:ZeroAddress]);
 if(i>=2)rows.push([adapter,"gem",gem],[adapter,"quote",net.hkt],[adapter,"mine",i>=4?mine:ZeroAddress]);
 if(i>=3)for(const [k,v] of Object.entries({gameToken:gem,prizeVault:vault,swapAdapter:adapter,usdc:net.usdc,hkt:net.hkt,
  quotron:net.quotron,owner,protocolFeeRecipient:feeRecipient,keeper,minDeployPerTile:10000n,paused:true,retired:false,
  roundBlocks:60n,revealTimeout:256n,rewardPool:i>=7?amount:0n,gemReleased:0n}))rows.push([mine,k,v]);
 const fields=i>=3?["autoMiner","burnPool","verifier","opening"]:[];
 const out=await values([...rows.map(([x,k,_,...args])=>[x,k,...args]),...fields.map(k=>[mine,k])],tag);
 rows.forEach(([,k,expect],j)=>check(out[j]===(typeof expect==="string"?getAddress(expect):expect),"Unexpected on-chain "+k+" for "+rows[j][0]));
 if(i<3)return {};
 const kids=Object.fromEntries(fields.map((k,j)=>[k,out[rows.length+j]]));
 const kidCodes=await sameBlock(Object.values(kids).map(x=>["eth_getCode",x,tag]));
 ["AutoMiner","BurnPool","QuicknetVerifier","InkOpeningCheck"].forEach((name,n)=>{
  const dir=name==="InkOpeningCheck"?"InkMainnetMine":name;
  matchCode(kidCodes[n],get(new URL("../out/"+dir+".sol/"+name+".json",import.meta.url)),name)
 });
 const {autoMiner,burnPool,opening}=kids;
 const childChecks=[[autoMiner,"mine",mine],[autoMiner,"usdc",net.usdc],[burnPool,"mine",mine],[burnPool,"gameToken",gem],
  [burnPool,"usdc",net.usdc],[burnPool,"useBurnSink",false],[opening,"parent",mine]];
 const childData=await values(childChecks.map(([x,k])=>[x,k]),tag);
 childChecks.forEach(([,k,v],n)=>check(childData[n]===(typeof v==="string"?getAddress(v):v),"Child wiring "+k));
 const hashes={gem:keccak256(g),vault:keccak256(codes[0]),adapter:keccak256(codes[1]),mine:keccak256(codes[2]),autoMiner:keccak256(kidCodes[0])};
 const deployment={chainId:57073,keeper,mine,autoMiner,adapter,vault,gem,hashes,market:{launchId:e.launchId,poolId:e.pool.id}};
 publicDeployment(deployment);
 return {kids,deployment};
}
export async function assertNonce(i){
 const numbers=await dual(u=>read(u,[["eth_getTransactionCount",launcher,"latest"],["eth_getTransactionCount",launcher,"pending"]]));
 check(numbers.flat().every(n=>Number(n)===i+3),"Deployer nonce changed or pending. Check last transaction.");
}
export async function estimate(tx,tag){
 const data=await dual(u=>readWithRetry(async()=>{
  const res=await fetch(u,{method:"POST",headers:{"content-type":"application/json"},redirect:"error",signal:AbortSignal.timeout(22000),
    body:JSON.stringify([{jsonrpc:"2.0",id:1,method:"eth_estimateGas",params:[tx,tag]},{jsonrpc:"2.0",id:2,method:"eth_gasPrice",params:[]}])});
  const list=await res.json(), get=id=>{const v=list.find(r=>r.id===id);check(!!v?.result,"Gas estimate unavailable "+String(v?.error?.message||"").slice(0,125));return BigInt(v.result)};
  return [get(1),get(2)];
 },u,[]));
 const [gas,price]=[0,1].map(i=>data[0][i]>data[1][i]?data[0][i]:data[1][i]);
 check(gas>0n&&gas<15700000n&&price>0n,"Gas out of range");
 const [bal]=await sameBlock([["eth_getBalance",tx.from,tag]]);
 check(BigInt(bal)>gas*price*2n,"Insufficient gas budget");
 return {gas:String(gas),fee:formatEther(gas*price)};
}
export async function preview(i){
 check(Number.isInteger(i)&&i>=0&&i<7,"Invalid step");
 const head=await snapshot(),tx=prepare(i),s=plan.steps[i];
 await assertNonce(i);await state(i,head);
 const [sim]=await sameBlock([["eth_call",tx,head.tag]]);
 if(i<3)matchCode(sim,artifacts[kinds[i]],kinds[i]);
 else check(i===5?BigInt(sim)===1n:sim==="0x","Unexpected simulation result");
 const cost=await estimate(tx,head.tag);
 await assertNonce(i);
 check(Date.now()/1000-head.time<110,"Refresh preflight");
 return {head,tx,...cost,hash:s.dataHash,nonce:s.nonce,index:i};
}
export async function verify(i,hash){
 check(Number.isInteger(i)&&i>=0&&i<7&&/^0x[0-9a-f]{64}$/.test(hash),"Invalid transaction");
 const s=plan.steps[i],tx=prepare(i);
 const records=await dual(u=>read(u,[["eth_getTransactionByHash",hash],["eth_getTransactionReceipt",hash]]));
 const confirmed=same(records.map(([t,r])=>{
  check(t.hash===hash&&r.transactionHash===hash&&t.blockHash===r.blockHash&&t.blockNumber===r.blockNumber&&Number(t.chainId)===57073&&
   t.from.toLowerCase()===launcher.toLowerCase()&&Number(t.nonce)===s.nonce&&BigInt(t.value)===0n&&t.input===tx.data&&r.status==="0x1"&&
   (s.to?getAddress(t.to)===s.to:t.to===null&&getAddress(r.contractAddress)===s.predicted),"Receipt does not match approved step");
  if(i===5){
   const moves=r.logs.filter(l=>getAddress(l.address)===gem&&l.topics[0]===id("Transfer(address,address,uint256)"));
   check(moves.length===1&&moves[0].topics[1]===zeroPadValue(launcher,32).toLowerCase()&&moves[0].topics[2]===zeroPadValue(mine,32).toLowerCase()&&BigInt(moves[0].data)===amount,"Funding logs");
  }
  return r.blockHash;
 }),"receipt");
 const r=records[0][1];
 const head=await snapshot();
 check(head.block>=Number(r.blockNumber)+1,"Waiting for confirmation");
 const headers=await dual(u=>read(u,[["eth_getBlockByNumber",r.blockNumber,false]]));
 check(headers.every(([b])=>b.hash===confirmed&&b.transactions[Number(r.transactionIndex)]===hash),"Reorg");
 const observed=await state(i+1,head);
 await assertNonce(i+1);
 return {hash,block:Number(r.blockNumber),blockHash:confirmed,gasUsed:Number(r.gasUsed),index:i,method:s.method,...observed};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const q=await preview(0);console.log(plan.contracts,q.gas,q.fee);
 for(let i=0;i<7;i++)console.log(prepare(i).data.length);
}
