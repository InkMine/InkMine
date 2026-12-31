// Read-only. The simulation prints estimates and hashes. Only a confirmed creation
// can produce a Keeper manifest. No wallet, signer, HTTP listener or file writes.
// forge build src/reload/ReloadMiner.sol --out out-reload --cache-path cache-reload
// node scripts/check-reload-factory.mjs [--out <forge-output>]
// node scripts/check-reload-factory.mjs --tx <hash> [--manifest]
import {lstatSync,readFileSync} from "node:fs";
import {setDefaultResultOrder} from "node:dns";
import {join,resolve} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {isDeepStrictEqual as equal} from "node:util";
import {concat,formatEther,getAddress,getBytes,getCreateAddress,isHexString,keccak256,toQuantity,zeroPadValue} from "ethers";
import {productionRead} from "../ops/keeper/production/transport.mjs";
import {openInkReadView} from "./ink-quotes.mjs";

const root=fileURLToPath(new URL("../",import.meta.url));
const source="src/reload/ReloadMiner.sol";
const urls=["https://rpc-gel.inkonchain.com","https://rpc-qnd.inkonchain.com"];
const oracle="0x420000000000000000000000000000000000000F";
const nonce=10; // Deployer used 3–9 for the seven mine deployment steps.
const chainId=57073;
const deployer="0x1e0a08cE4EC49C55113E133830e1A485bD01A711";
const mine="0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38";
const factory=getCreateAddress({from:deployer,nonce});
const mineHash="0x931ddd8dcd94981b0fe797d1bc3a738db694f5b7fafde0f880b8f2fbcd202786";
const sourceHash="0x731057b7da155ea266ec6dd11b0789d1a3e528e7c9ed359ea57c3a888c379031";
const creationHash="0xc9d4e4421f875b5c6a3f31fca7fed80cdd4107d3d60a259d85df443031eebc60";
const dataHash="0xbc0614cb2f837bada89bf7b6dbb4c5df1d7763c18605a533a669dc8c95743e5a";
const factoryHash="0xd5489d2aa915716b2ba46f690bcf1bced10e0189857452c29740d11a2ff76b38";
const report={readOnly:true,executable:false,chainId,deployer,nonce,mine,sourceHash,creationHash,dataHash,factoryHash};
const bindings={
  gameToken:"0x950001ef0f9CaCD550BE41016f6cD65b26b7C8C8",usdc:"0x2D270e6886d130D724215A266106e6832161EAEd",
  hkt:"0xcf010BA185Fd6ee6027b141e2C32614D673f8258",quotron:"0xfe858a0Dd13DB45Cc11E89902B44e139865e2012",
  owner:"0xc91c538cbB71C6E1C63361F816F9Ccdb4fD5dD9c",keeper:"0xD7F59904C285779A272C10d4557ED3ed74F8599b",
  protocolFeeRecipient:"0x4B390e80e8863A14b44EAB4B365588f1e4A1d2D4"
};
const check=(ok,message)=>{if(!ok)throw Error(message)};
const quantity=v=>{
  check(typeof v==="string"&&/^0x(0|[1-9a-f][0-9a-f]{0,63})$/i.test(v),"Malformed RPC quantity");
  return BigInt(v);
};
async function agree(fn){
  const [a,b]=await Promise.all(urls.map(fn));
  check(equal(a,b),"Ink RPC disagreement");
  return a;
}
function deployed(code){
  check(isHexString(code,14889)&&keccak256(code)===factoryHash,"Factory runtime mismatch");
}
export function loadFactory(out=join(root,"out-reload")){
  const path=join(out,"ReloadMiner.sol","ReloadMinerFactory.json");
  const stat=lstatSync(path);
  check(stat.isFile()&&stat.size<=256*1024,"Expected a bounded Forge artifact");
  const a=JSON.parse(readFileSync(path,"utf8"));
  const m=a.metadata,s=m?.settings;
  check(keccak256(readFileSync(join(root,source)))===sourceHash&&m?.sources?.[source]?.keccak256===sourceHash&&
    m.compiler.version==="0.8.28+commit.7893614a"&&s.viaIR===true&&s.optimizer.enabled===true&&
    s.optimizer.runs===1&&s.evmVersion==="prague"&&s.compilationTarget[source]==="ReloadMinerFactory",
    "Unreviewed compiler or source");
  const bytecode=a.bytecode.object;
  check(isHexString(bytecode,15045)&&keccak256(bytecode)===creationHash,"Creation code mismatch");
  const word=zeroPadValue(mine,32),data=concat([bytecode,word]);
  check(keccak256(data)===dataHash,"Constructor mismatch");
  const runtime=getBytes(a.deployedBytecode.object);
  const groups=Object.values(a.deployedBytecode.immutableReferences);
  check(equal(groups,[[{start:256,length:32},{start:1092,length:32}]]),"Unexpected mine references");
  for(const {start} of groups[0])runtime.set(getBytes(word),start);
  deployed(concat([runtime]));
  return data;
}

async function mineState(view){
  const names=Object.keys(bindings);
  await view.code({[mine]:mineHash});
  const result=await view.calls([...names.map(n=>[mine,n+"() view returns(address)"]),
    [mine,"minDeployPerTile() view returns(uint256)"],[mine,"retired() view returns(bool)"],
    [mine,"paused() view returns(bool)"]]);
  check(names.every((n,i)=>result[i][0]===bindings[n])&&result.at(-3)[0]===10000n&&
    result.at(-2)[0]===false,"Unexpected mainnet mine state");
  return {paused:result.at(-1)[0]};
}
async function checkNonce(view){
  const values=await Promise.all(view.nodes.map(n=>n.nonces(deployer)));
  check(values.length===2&&values.every(row=>row.length===3&&row.every(v=>quantity(v)===BigInt(nonce))),
    "Deployer nonce changed or pending. Check existing transactions before proceeding.");
}

// The shared public transport deliberately excludes gas estimation. This one
// request has fixed methods, endpoints, sender, value and reviewed init code.
async function estimate(url,tx,tag){
  const r=await fetch(url,{method:"POST",redirect:"error",headers:{"content-type":"application/json"},
    signal:AbortSignal.timeout(16000),body:JSON.stringify([
      {jsonrpc:"2.0",id:1,method:"eth_estimateGas",params:[tx,tag]},
      {jsonrpc:"2.0",id:2,method:"eth_gasPrice",params:[]}
    ])});
  check(r.ok,"Ink estimate unavailable");
  const rows=await r.json();
  check(Array.isArray(rows)&&rows.length===2,"Invalid fee response");
  return [1,2].map(id=>quantity(rows.find(x=>x.id===id)?.result));
}
export async function feeBudget(view,rows,balance){
  check(rows.length===2&&rows.every(([gas,price])=>gas>0n&&gas<=8000000n&&price>0n),"Invalid fee estimate");
  const high=i=>rows[0][i]>rows[1][i]?rows[0][i]:rows[1][i];
  const gas=high(0),price=high(1);
  // The 15,077-byte init code plus a padded allowance for the unsigned envelope.
  const unsignedSize=15360;
  const [[l1],[operator]]=await view.calls([
    [oracle,"getL1FeeUpperBound(uint256) view returns(uint256)",unsignedSize],
    [oracle,"getOperatorFee(uint256) view returns(uint256)",gas]
  ]);
  check(l1>0n&&operator>=0n,"Invalid L1 or operator fee");
  const total=gas*price+l1+operator;
  return {gas:String(gas),gasPriceWei:String(price),executionWei:String(gas*price),
    unsignedSize,l1UpperWei:String(l1),operatorWei:String(operator),combinedWei:String(total),
    combinedEth:formatEther(total),coversEstimate:balance>=total};
}

export async function preview({out,read=productionRead,now,gasQuote=estimate}={}){
  const data=loadFactory(out);
  const view=await openInkReadView({read,now});
  const tag=toQuantity(view.head.block);
  const state=await mineState(view);
  await checkNonce(view);
  const tx={from:deployer,value:"0x0",data};
  const balance=await agree(async url=>{
    const [fromCode,targetCode,targetNonce,funds,simulated]=await read(url,[
      ["eth_getCode",deployer,tag],["eth_getCode",factory,tag],["eth_getTransactionCount",factory,tag],
      ["eth_getBalance",deployer,tag],["eth_call",tx,tag]]);
    check(fromCode==="0x"&&targetCode==="0x"&&quantity(targetNonce)===0n,"Unexpected deployer or occupied factory address");
    deployed(simulated);
    return quantity(funds);
  });
  const fees=await feeBudget(view,await Promise.all(urls.map(url=>gasQuote(url,tx,tag))),balance);
  await checkNonce(view);
  await view.confirm();
  return {...report,mode:"simulation",predictedFactory:factory,head:view.head,...state,fees};
}

export function checkReceipt(hash,t,r,h,head){
  check(isHexString(hash,32)&&t.hash===hash&&r.transactionHash===hash&&quantity(t.chainId)===BigInt(chainId)&&
    getAddress(t.from)===deployer&&getAddress(r.from)===deployer&&t.to===null&&r.to===null&&
    quantity(t.nonce)===BigInt(nonce)&&quantity(t.value)===0n&&isHexString(t.input,15077)&&
    keccak256(t.input)===dataHash&&getAddress(r.contractAddress)===factory&&r.status==="0x1",
    "Unrecognized or failed factory transaction");
  const block=Number(quantity(r.blockNumber)),index=Number(quantity(r.transactionIndex));
  check(Number.isSafeInteger(block)&&block>65246250&&head.block>=block+2&&Number.isSafeInteger(index)&&
    isHexString(h.hash,32)&&t.blockHash===h.hash&&r.blockHash===h.hash&&r.blockNumber===h.number&&
    t.blockNumber===h.number&&t.transactionIndex===r.transactionIndex&&h.transactions[index]===hash,
    "Factory receipt is not confirmed in the canonical block");
  return {hash,block,blockHash:h.hash,gasUsed:String(quantity(r.gasUsed))};
}

export async function verify(hash,{read=productionRead,now}={}){
  check(isHexString(hash,32),"Expected an Ink transaction hash");
  hash=hash.toLowerCase();
  const view=await openInkReadView({read,now});
  const receipt=await agree(async url=>{
    const [t,r]=await read(url,[["eth_getTransactionByHash",hash],["eth_getTransactionReceipt",hash]]);
    const block=toQuantity(quantity(r.blockNumber));
    const [header,code]=await read(url,[["eth_getBlockByNumber",block,false],["eth_getCode",factory,block]]);
    const confirmed=checkReceipt(hash,t,r,header,view.head);
    deployed(code);
    return confirmed;
  });
  const state=await mineState(view);
  await view.code({[factory]:factoryHash});
  const [[parent],[version],[active]]=await view.calls([
    [factory,"mine() view returns(address)"],[factory,"VERSION() view returns(uint256)"],
    [factory,"activeCount() view returns(uint256)"]]);
  check(parent===mine&&version===1n,"Factory binding or version mismatch");
  await view.confirm();
  return {...report,mode:"verified",head:view.head,...state,receipt,activeCount:String(active),
    manifest:{chainId,mine,factory,factoryHash,reviewed:true}};
}

export function parseArgs(args){
  let out,hash,manifest=false;
  for(let i=0;i<args.length;i++){
    if(args[i]==="--out"&&!out&&args[i+1]&&!args[i+1].startsWith("--"))out=resolve(args[++i]);
    else if(args[i]==="--tx"&&!hash&&isHexString(args[i+1],32))hash=args[++i];
    else if(args[i]==="--manifest"&&!manifest)manifest=true;
    else throw Error("Expected [--out <forge-output>] or --tx <hash> [--manifest]");
  }
  check(!manifest||hash,"Only a verified transaction may produce a manifest");
  check(!out||!hash,"Use --out only for local creation simulation");
  return {hash,out,manifest};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    setDefaultResultOrder("ipv4first");
    const {hash,out,manifest}=parseArgs(process.argv.slice(2));
    const result=hash?await verify(hash):await preview({out});
    console.log(JSON.stringify(manifest?result.manifest:result,null,2));
    if(result.fees&&!result.fees.coversEstimate)process.exitCode=2;
  }catch(error){
    console.error("Reload check stopped. "+String(error.message).slice(0,200));
    process.exitCode=1;
  }
}
