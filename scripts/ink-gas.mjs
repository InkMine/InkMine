// Scenario only. Default CLI is offline. --accounts explicitly enables public reads.
// Never print account addresses, balances, file paths, or provider error messages.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {Interface,formatEther,getAddress,isHexString,toQuantity,ZeroHash} from "ethers";
import {inspectDraft,readWithRetry,rpc} from "./check-ink.mjs";

const json=file=>JSON.parse(readFileSync(new URL("../config/"+file+".json",import.meta.url),"utf8"));
const net=json("networks").inkMainnet,draft=json("gem-draft");
const fields={dev:"feeRecipient",deployer:"launcher",owner:"owner",keeper:"keeper"};
const oracle="0x420000000000000000000000000000000000000F";
const abi=new Interface(["function launchFee() view returns(uint256)",
  "function getL1FeeUpperBound(uint256 unsignedTxSize) view returns(uint256)",
  "function getOperatorFee(uint256 gasUsed) view returns(uint256)"]);
const expectedFee=500000000000000n;
const tip=1000000n;
const keeperAlertWei=1000000000000000n;
const names=Object.keys(fields);
// [role, operation, count, budgeted gas per operation, unsigned bytes per operation].
// Covers one Dev zero-seed launch and the seven-step plan-ink deployment.
const scenarios=[
  ["dev","launchOpen",1,3500000,3072],
  ["deployer","CREATE PrizeVault",1,1500000,6144],
  ["deployer","CREATE InkV4Adapter",1,2500000,16640],
  ["deployer","CREATE InkMainnetMine",1,15000000,49408],
  ["deployer","bind",1,200000,256],
  ["deployer","setMine",1,350000,256],
  ["deployer","transfer",1,200000,256],
  ["deployer","syncRewards",1,200000,256],
  ["owner","open / pause / resume",3,250000,256],
  ["keeper","sample upkeep action",20,3000000,384]
];
const unique=column=>[...new Set(scenarios.map(row=>row[column]))];
const quantities=unique(3),sizes=unique(4);
class GasCheckError extends Error {}
const check=(ok,reason)=>{if(!ok) throw new GasCheckError(reason);};
const quantity=value=>{
  check(typeof value==="string" && /^0x(0|[1-9a-f][0-9a-f]{0,63})$/i.test(value),"Malformed RPC quantity");
  return BigInt(value);
};

function summarize({baseFee,launchFee,l1,operator,balances,anchor}) {
  const gasPrice=2n*baseFee+tip;
  const roles={};
  for(const role of names) {
    const actions=scenarios.filter(([r])=>r===role).map(([,operation,count,gas,unsignedBytes])=>
      ({operation,count,gas,unsignedBytes,l1UpperWei:String(l1.get(unsignedBytes)),operatorWei:String(operator.get(gas))}));
    const sum=calc=>actions.reduce((acc,a)=>acc+BigInt(a.count)*calc(a),0n);
    const l2=sum(a=>BigInt(a.gas)*gasPrice);
    const data=sum(a=>BigInt(a.l1UpperWei));
    const op=sum(a=>BigInt(a.operatorWei));
    const fee=role==="dev"?launchFee:0n;
    const total=l2+data+op+fee;
    const balance=balances?.[role];
    const coverage=amount=>balances ? balance>=amount : null;
    const row=roles[role]={actions,l2ExecutionWei:String(l2),l1DataWei:String(data),operatorWei:String(op),
      launchFeeWei:String(fee),scenarioWei:String(total),scenarioEth:formatEther(total),
      hasEth:balances?balance>0n:null,coversScenario:coverage(total)};
    if(role==="dev") row.coversFactoryFeeAlone=coverage(fee);
    if(role==="owner") row.coversOpeningAlone=coverage(total/3n);
    if(role==="keeper") {
      const one=total/BigInt(actions[0].count);
      row.perActionWei=String(one);
      row.coversOneAction=coverage(one);
      row.sampleWholeActions=balances?String(balance/one):null;
      row.meetsDefaultAlertFloor=coverage(keeperAlertWei);
    }
  }
  return {status:"BLOCKED",readOnly:true,executable:false,chainId:57073,
    mode:anchor?"dual-rpc-scenario":"offline-illustration",snapshot:anchor??null,
    assumptions:{issuer:"dev",hktSeed:"0",baseFeePerGasWei:String(baseFee),priorityFeePerGasWei:String(tip),
      budgetPerGasWei:String(gasPrice),feeMatchesDraft:launchFee===expectedFee,
      l1:anchor?"GasPriceOracle.getL1FeeUpperBound at the common block":"Synthetic 100000000 wei per unsigned byte",
      operator:anchor?"GasPriceOracle.getOperatorFee at the common block":"Synthetic zero",
      keeperAlertFloorWei:String(keeperAlertWei)},
    allHaveEth:balances?names.every(k=>roles[k].hasEth):null,
    allCoverScenario:balances?names.every(k=>roles[k].coversScenario):null,roles,
    notes:["Scenario only. Excludes transfers into wallets, bridges, nonzero HKT seeds and retries.",
      "Recheck exact calldata, current fees, balances and pending transactions before each action."]};
}

export function offlineInkGas() {
  return summarize({baseFee:1500000n,launchFee:expectedFee,
    l1:new Map(sizes.map(n=>[n,BigInt(n)*100000000n])),operator:new Map(quantities.map(n=>[n,0n]))});
}

async function collect(accounts,read,now) {
  const urls=[net.rpcUrl,net.rpcUrlSecondary];
  check(net.chainId===57073 && net.enabled===false && urls[0]==="https://rpc-gel.inkonchain.com" &&
    urls[1]==="https://ink-rpc.publicnode.com","Expected two pinned public Ink RPCs");
  check(accounts && Object.keys(accounts).length===4 && names.every(k=>isHexString(accounts[fields[k]],20)),
    "Expected four public addresses");
  inspectDraft({...draft,...accounts});
  const addresses=names.map(role=>getAddress(accounts[fields[role]]));
  const both=calls=>Promise.all(urls.map(url=>readWithRetry(read,url,calls)));
  const parseBlock=b=>{
    const block=Number(quantity(b.number)),timestamp=Number(quantity(b.timestamp));
    const ms=typeof now==="function"?now():now;
    check(Number.isSafeInteger(block) && block>3 && Number.isSafeInteger(timestamp) && timestamp>0 &&
      Number.isSafeInteger(ms) && ms/1000-timestamp<90 && timestamp<=ms/1000+3 &&
      isHexString(b.hash,32) && b.hash!==ZeroHash,"Invalid or stale Ink block");
    return {block,hash:b.hash,timestamp,baseFee:quantity(b.baseFeePerGas)};
  };
  const heads=(await both([["eth_chainId"],["eth_getBlockByNumber","latest",false]])).map(([chain,b])=>{
    check(quantity(chain)===57073n,"Wrong chain");
    return parseBlock(b).block;
  });
  check(Math.abs(heads[0]-heads[1])<=12,"RPC heads too far apart");
  const height=Math.min(...heads)-2;
  const tag=toQuantity(height),header=["eth_getBlockByNumber",tag,false];
  const [pinA,pinB]=await both([header]);
  const pinned=parseBlock(pinA[0]);
  const confirm=b=>{
    const result=parseBlock(b);
    check(result.block===height && result.hash===pinned.hash && result.timestamp===pinned.timestamp &&
      result.baseFee===pinned.baseFee,"RPC block mismatch");
  };
  confirm(pinA[0]);
  confirm(pinB[0]);
  const call=(to,name,...args)=>["eth_call",{to,data:abi.encodeFunctionData(name,args)},tag];
  const calls=[call(net.openFactory,"launchFee"),...addresses.map(a=>["eth_getBalance",a,tag]),
    ...sizes.map(n=>call(oracle,"getL1FeeUpperBound",n)),...quantities.map(n=>call(oracle,"getOperatorFee",n))];
  const [a,b]=await both(calls);
  check(a.length===calls.length && b.length===a.length && a.every((v,i)=>v===b[i]),"RPC fee or balance disagreement");
  const [endA,endB]=await both([header]);
  confirm(endA[0]);
  confirm(endB[0]);
  const result=[...a];
  const fee=()=>{
    const value=result.shift();
    check(isHexString(value,32),"Incomplete fee data");
    return BigInt(value);
  };
  const launchFee=fee();
  const balances=Object.fromEntries(names.map(k=>[k,quantity(result.shift())]));
  const l1=new Map(sizes.map(n=>[n,fee()]));
  const operator=new Map(quantities.map(n=>[n,fee()]));
  check(pinned.baseFee>0n && launchFee>0n && [...l1.values()].every(v=>v>0n),"Missing launch, L2 or L1 pricing");
  return summarize({baseFee:pinned.baseFee,launchFee,l1,operator,balances,
    anchor:{block:height,blockHash:pinned.hash,time:new Date(pinned.timestamp*1000).toISOString()}});
}

export async function checkInkGas(accounts,read=rpc,now=Date.now) {
  try { return await collect(accounts,read,now); }
  catch(error) {
    // RPC failures and address validation errors may include sensitive arguments.
    if (error instanceof GasCheckError) throw error;
    throw new GasCheckError("Unavailable account or RPC evidence. Check the four roles, both nodes and fee oracle.");
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    const args=process.argv.slice(2);
    check(!args.length || (args.length===1 && args[0]==="--accounts"),"Use no flags or --accounts");
    const report=args.length ? await checkInkGas((await import("./ink-accounts.mjs")).localRoles()) : offlineInkGas();
    console.log(JSON.stringify(report,null,2));
  } catch(error) {
    console.error(JSON.stringify({status:"BLOCKED",error:error instanceof GasCheckError
      ?error.message:"No gas report. Verify public account configuration."}));
    process.exitCode=1;
  }
}
