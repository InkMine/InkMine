// Explicit, read-only check. Both public RPCs see the four public account addresses.
// The printed summary omits addresses, balances, allowance amounts and RPC errors.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {Interface, parseEther} from "ethers";
import {inspectDraft, hktReference, rpc, readWithRetry} from "./check-ink.mjs";
import {HKT_POOL, STATE_VIEW} from "../frontend/ledger.mjs";

const read = name => JSON.parse(readFileSync(new URL("../config/"+name+".json",import.meta.url),"utf8"));
const net=read("networks").inkMainnet;
const draft=read("gem-draft");
const fields={deployer:"launcher",owner:"owner",dev:"feeRecipient",keeper:"keeper"};
const urls=[net.rpcUrl,net.rpcUrlSecondary];
const abi=new Interface(["function launchFee() view returns(uint256)",
  "function getSlot0(bytes32) view returns(uint160,int24,uint24,uint24)",
  "function balanceOf(address) view returns(uint256)",
  "function allowance(address,address) view returns(uint256)"]);
const check=(condition,message)=>{ if(!condition) throw Error(message); };

export async function funding(accounts, request=rpc, now=Date.now()) {
  const policy=inspectDraft({...draft,...accounts});
  check(net.enabled===false && net.chainId===57073 && new Set(urls).size===2,"Expected read-only Ink configuration");
  check(Object.values(fields).every(k=>accounts[k]),"Four public addresses required");
  const both=calls=>Promise.all(urls.map(url=>readWithRetry(request,url,calls)));
  const heads=await both([["eth_chainId"],["eth_getBlockByNumber","latest",false]]);
  const recent=b=>b && /^0x[0-9a-f]{64}$/i.test(b.hash) && Math.abs(now/1000-Number(b.timestamp))<90
    && Number.isSafeInteger(Number(b.number)) && Number(b.number)>3;
  check(heads.every(([id,b])=>BigInt(id)===57073n && recent(b)),"Wrong network or stale head");
  const heights=heads.map(([,b])=>Number(b.number));
  check(Math.abs(heights[0]-heights[1])<=12,"RPCs too far apart");
  const block=Math.min(...heights)-2;
  const tag="0x"+block.toString(16);
  const header=["eth_getBlockByNumber",tag,false];
  const agree=rows=>rows.every(([b])=>recent(b) && Number(b.number)===block && b.hash===rows[0][0].hash);
  const pin=await both([header]);
  check(agree(pin),"RPC block mismatch");
  const call=(to,name,...args)=>["eth_call",{to,data:abi.encodeFunctionData(name,args)},tag];
  const calls=[header,call(net.openFactory,"launchFee"),call(STATE_VIEW,"getSlot0",HKT_POOL)];
  for(const field of Object.values(fields)) {
    const account=accounts[field];
    calls.push(["eth_getBalance",account,tag],call(net.hkt,"balanceOf",account),call(net.hkt,"allowance",account,net.openFactory));
  }
  const results=await both(calls);
  check(agree([...pin,...results]) && results.every(r=>r.length===calls.length) &&
    JSON.stringify(results[0].slice(1))===JSON.stringify(results[1].slice(1)),"RPC data mismatch");
  const [b,feeHex,slot,...rows]=results[0];
  const [fee]=abi.decodeFunctionResult("launchFee",feeHex);
  const [sqrt]=abi.decodeFunctionResult("getSlot0",slot);
  const quote=hktReference(sqrt,policy);
  const summary={};
  for(const role of Object.keys(fields)){
    const gas=BigInt(rows.shift());
    const [amount]=abi.decodeFunctionResult("balanceOf",rows.shift());
    const [allowance]=abi.decodeFunctionResult("allowance",rows.shift());
    summary[role]={hasEth:gas>0n,hasHkt:amount>0n,zeroFactoryAllowance:allowance===0n};
    if (role==="deployer" || role==="dev") Object.assign(summary[role],{
      coversLaunchFeeBeforeGas:gas>=fee,coversExampleSeed:amount>=parseEther(quote.illustrativeSeedHkt)
    });
  }
  return {status:"BLOCKED",block,time:new Date(Number(b.timestamp)*1000).toISOString(),blockHash:b.hash,
    launchFeeWei:String(fee),exampleSeedUsdc:quote.illustrativeSeedUsdc,exampleSeedHkt:quote.illustrativeSeedHkt,
    roles:summary,notes:"No gas estimate, control verification or approval. The seed is illustrative."};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    if (process.argv[2]!=="--accounts" || process.argv.length!==3) throw Error();
    const {localRoles}=await import("./ink-accounts.mjs");
    console.log(JSON.stringify(await funding(localRoles()),null,2));
  } catch {
    console.error("Funding check unavailable. Verify --accounts, four public addresses, clock and both RPCs.");
    process.exitCode=1;
  }
}
