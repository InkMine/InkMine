import {setDefaultResultOrder} from "node:dns";
import {Interface,formatEther,getAddress,keccak256,toQuantity} from "ethers";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
import {localRoles} from "./ink-accounts.mjs";
import {STATE_VIEW,HKT_POOL} from "../frontend/ledger.mjs";
import {rpc,readWithRetry,inspectDraft} from "./check-ink.mjs";
import {approvedFee,extraBps,hookConfig,hookId,info,packed,plan,unsigned,decodeResult} from "./gem-open.mjs";
setDefaultResultOrder("ipv4first");
const readConfig=name=>JSON.parse(readFileSync(new URL("../config/"+name+".json",import.meta.url)));
export const net=readConfig("networks").inkMainnet;
const urls=[net.rpcUrl,net.rpcUrlSecondary],factory=plan.factory,hook=plan.previewHook;
const view=new Interface(["function launchFee() view returns(uint256)","function MIN_POOL_BPS() view returns(uint256)",
 "function defaultHookId() view returns(uint32)","function hookRegistry() view returns(address)",
 "function activeHook(uint32) view returns(address)","function poolManager() view returns(address)",
 "function isQuoteAllowed(address) view returns(bool)","function launchCount() view returns(uint256)",
 "function decimals() view returns(uint8)","function getSlot0(bytes32) view returns(uint160,int24,uint24,uint24)",
 "function previewLaunch(bytes,bool,uint8) view returns((uint24,bool,uint256,uint256,uint16))"]);
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
export function roles(){
 const a=localRoles();
 inspectDraft({...readConfig("gem-draft"),...a});
 const dev=getAddress(a.feeRecipient),deployer=getAddress(a.launcher);
 check(dev!=="0x0000000000000000000000000000000000000000"&&dev!==deployer,"Check local public roles");
 return {dev,deployer};
}
export async function sameBlock(calls){
 const [a,b]=await Promise.all(urls.map(u=>readWithRetry(rpc,u,calls)));
 check(JSON.stringify(a)===JSON.stringify(b),"Ink RPC disagreement");
 return a;
}
async function singleGasRead(url,method,params){
 if(!["eth_estimateGas","eth_gasPrice"].includes(method))throw Error("Invalid fee check");
 const r=await fetch(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(16000),
   headers:{"content-type":"application/json"},body:JSON.stringify({id:1,jsonrpc:"2.0",method,params})});
 const d=await r.json();
 if(!r.ok||!d.result)throw Error(method+" unavailable "+String(d.error?.message||"").slice(0,100));
 return BigInt(d.result);
}
const gasRead=(url,...opts)=>readWithRetry(()=>singleGasRead(url,...opts),url,[]);
export async function quote(){
 const {dev,deployer}=roles();
 const heads=await Promise.all(urls.map(u=>readWithRetry(rpc,u,[["eth_chainId"],["eth_getBlockByNumber","latest",false]])));
 check(heads.every(([c,b])=>BigInt(c)===57073n&&Math.abs(Date.now()/1000-Number(b.timestamp))<65),"Wrong chain or stale head");
 const heights=heads.map(r=>Number(r[1].number));
 check(Math.abs(heights[0]-heights[1])<15,"Nodes out of sync");
 const block=Math.min(...heights)-2,tag=toQuantity(block);
 const call=(to,key,...args)=>["eth_call",{to,data:view.encodeFunctionData(key,args)},tag];
 const val=(key,v)=>view.decodeFunctionResult(key,v)[0];
 const [header,other]=await Promise.all(urls.map(u=>readWithRetry(rpc,u,[["eth_getBlockByNumber",tag,false]])));
 const pinned=header[0];check(Number(pinned.number)===block&&Number(other[0].number)===block&&pinned.hash===other[0].hash,"Block mismatch");
 const calls=[call(factory,"launchFee"),call(factory,"MIN_POOL_BPS"),call(factory,"defaultHookId"),
  call(factory,"hookRegistry"),call(factory,"poolManager"),call(factory,"isQuoteAllowed",net.hkt),call(factory,"launchCount"),
  call(net.hkt,"decimals"),call(net.usdc,"decimals"),call(STATE_VIEW,"getSlot0",HKT_POOL),call(hook,"previewLaunch",hookConfig,false,1),
  ["eth_getBalance",dev,tag],["eth_getTransactionCount",dev,tag],["eth_getCode",dev,tag],["eth_getCode",deployer,tag]];
 const [fee,bps,hid,reg,mgr,ok,n,hdec,udec,slot,raw,bal,nonce,devCode,depCode]=await sameBlock(calls);
 const registry=val("hookRegistry",reg);
 const [hookNow,fcode,hcode]=await sameBlock([call(registry,"activeHook",hookId),["eth_getCode",factory,tag],["eth_getCode",hook,tag]]);
 const factoryHash=keccak256(fcode),hookHash=keccak256(hcode);
 check(factoryHash==="0x8c6120a575deeb8d338a72602fffdc3a05b83481771ca505a838ca29f81b1496"&&
 hookHash==="0xe1893cf0d177615d0f707d1c3d9ec4894db88d69b88ccaf625b8fdb1628be2db","Factory / hook code changed");
 check(BigInt(nonce)===0n,"Dev nonce changed. Check previous issuance first.");
 check(val("activeHook",hookNow)===getAddress(hook)&&val("defaultHookId",hid)===12n&&
  val("poolManager",mgr).toLowerCase()==="0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32".toLowerCase()&&
  val("launchFee",fee)===approvedFee&&val("MIN_POOL_BPS",bps)===1000n&&val("isQuoteAllowed",ok),"Factory terms changed "+[val("activeHook",hookNow),val("defaultHookId",hid),val("poolManager",mgr),val("launchFee",fee),val("MIN_POOL_BPS",bps),val("isQuoteAllowed",ok)].join(","));
 check(val("decimals",hdec)===18n&&val("decimals",udec)===6n&&devCode==="0x"&&depCode==="0x","Token or signer type mismatch");
 // Confirm the steady rate independently of the temporary anti-snipe component.
 const [poolFee,tracked,mask,vest,peak]=val("previewLaunch",raw);
 check(poolFee===0n&&!tracked&&mask===packed&&vest===0n&&peak===500n,"Hook preview unexpected: "+[poolFee,tracked,mask,vest,peak].join(","));
 const sqrt=val("getSlot0",slot);
 const fdv=400000000000n*sqrt**2n/(1n<<192n);
 // Cross-check the spot price against a second price observation by quoting a 1 USDC input.
 const quoter="0x8928074CA1b241D8Ec02815881c1Af11E8bC5219";
 const qa=new Interface(["function quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) returns(uint256,uint256)"]);
 const [qr]=await sameBlock([["eth_call",{to:quoter,data:qa.encodeFunctionData("quoteExactInputSingle",[[[net.usdc,net.hkt,21000,210,"0x0000000000000000000000000000000000000000"],true,1000000n,"0x"]])},tag]]);
 const out=qa.decodeFunctionResult("quoteExactInputSingle",qr)[0];
 check(out*400000n*100n>=fdv*95n && out*400000n*100n<=fdv*101n,"Price impact check failed");
 const tx=unsigned(dev,deployer,fdv);
 const [[sim],icon]=await Promise.all([
   sameBlock([["eth_call",tx,tag]]),
   readWithRetry(async()=>{const r=await fetch(info.image,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(17500)});return {ok:r.ok,headers:r.headers,body:await r.arrayBuffer()}},info.image,[])
 ]);
 const sha256=v=>createHash("sha256").update(v).digest("hex");
 check(icon.ok&&icon.headers.get("content-type")?.split(";")[0]==="image/png"&&
  sha256(new Uint8Array(icon.body))==="0eb7d221ec1ac84d5fc42d3d9082ea968f5646c52da9c992ba18c05a48896eaa","Official GEM icon unavailable or changed");
 const predicted=decodeResult(sim);
 check(BigInt(predicted.id)===val("launchCount",n)+1n,"Launch sequence mismatch");
 const fees=await Promise.all(urls.map(u=>gasRead(u,"eth_estimateGas",[tx,tag])));
 const tip=await Promise.all(urls.map(u=>gasRead(u,"eth_gasPrice",[])));
 const gas=fees.reduce((a,b)=>a>b?a:b),gasPrice=tip.reduce((a,b)=>a>b?a:b);
 const estimatedGasCostWei=gas*gasPrice;
 check(gas>0n&&gas<16000000n&&gasPrice>0n&&BigInt(bal)>approvedFee+estimatedGasCostWei*2n,"Check Dev balance or gas");
 const last=await Promise.all(urls.map(u=>readWithRetry(rpc,u,[["eth_getBlockByNumber",tag,false],["eth_getTransactionCount",dev,"pending"]])));
 check(last.every(([b,m])=>b.hash===pinned.hash&&m===nonce)&&Date.now()/1000-Number(pinned.timestamp)<90,"Reorg, pending Dev tx or stale quote");
 return {chainId:57073,block,hash:pinned.hash,timestamp:Number(pinned.timestamp),dev,deployer,nonce,tx,
   gas:String(gas),estimatedGasETH:formatEther(estimatedGasCostWei),feeETH:formatEther(approvedFee),hktPerGem:formatEther(fdv/100000n),
   startFdvQuoteRaw:String(fdv),previewBps:Number(peak),openingBuyBps:Number(peak)+extraBps,factoryHash,hookHash,callHash:keccak256(tx.data),simulatedOnly:predicted};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{const q=await quote();delete q.tx;console.log(JSON.stringify(q,null,2))}
 catch(e){console.error(e.message.slice(0,350));process.exitCode=1}
}
