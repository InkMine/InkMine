// No network. To include the compiled fixture, build ReloadMiner.sol and InkMainnetMine.sol
// in the same output folder, then run node test/check-reload-factory.test.mjs --out <folder>.
import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,readFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {AbiCoder,getBytes,hexlify,id,toQuantity,zeroPadValue} from "ethers";
import {checkReceipt,feeBudget,loadFactory,parseArgs,preview,verify} from "../scripts/check-reload-factory.mjs";

const root=fileURLToPath(new URL("../",import.meta.url));
const artifact=(out,name)=>join(out,name+".sol",name==="ReloadMiner"?"ReloadMinerFactory.json":name+".json");
const out=process.argv[2]==="--out"?resolve(process.argv[3]):[join(root,"out-reload"),join(root,"out")].find(dir=>
  ["ReloadMiner","InkMainnetMine"].every(n=>existsSync(artifact(dir,n))));
const compiled={skip:out?false:"Build the two public Forge artifacts to run this fixture"};
const hash=id("factory-transaction-fixture");
const from="0x1e0a08cE4EC49C55113E133830e1A485bD01A711";
const mine="0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38";
const factory="0xcA9e8A93cB7e88421bb7CeB2cE2682020A9CA6A5";
const factoryHash="0xd5489d2aa915716b2ba46f690bcf1bced10e0189857452c29740d11a2ff76b38";
const abi=AbiCoder.defaultAbiCoder();
const encode=v=>abi.encode(["uint256"],[BigInt(v)]);

test("CLI rejects unverified manifests, invalid hashes and unexpected options",()=>{
  for(const args of [["--manifest"],["--tx"],["--out"],["--tx","0x123"],["--override",hash],
    ["--tx",hash,"--out","demo"],["--tx",hash,"--tx",hash],["--tx",hash,"--manifest","--manifest"]]){
    assert.throws(()=>parseArgs(args));
  }
  assert.equal(parseArgs(["--tx",hash,"--manifest"]).manifest,true);
  assert.equal(parseArgs([]).manifest,false);
  assert.throws(()=>checkReceipt(hash,{}, {}, {}, {}));
});

test("fees include the higher two-node figures and L1 and operator costs",async()=>{
  const view={calls:async rows=>{
    assert.equal(rows[0][2],15360);
    assert.equal(rows[1][2],3000000n);
    return [[500n],[12n]];
  }};
  const fee=await feeBudget(view,[[3000000n,8n],[2900000n,9n]],27000511n);
  assert.equal(fee.combinedWei,"27000512");
  assert.equal(fee.coversEstimate,false);
  await assert.rejects(feeBudget(view,[[0n,8n],[2900000n,9n]],1n));
  await assert.rejects(feeBudget({calls:async()=>[[0n],[0n]]},[[1n,1n],[1n,1n]],3n));
});

test("chain or anchor disagreement stops receipt checks before any contract read",async()=>{
  const head={hash:id("head"),number:"0x42",timestamp:"0x64"};
  const now=()=>100;
  await assert.rejects(verify(hash,{now,read:async()=>["0x1",head]}),/Wrong chain/);
  await assert.rejects(verify(hash,{now,read:async url=>["0xdef1",{...head,number:url.includes("ink-rpc.publicnode.com")?"0x10":"0x42"}]}),
    /too far apart/);
});

function runtime(name,value){
  const d=JSON.parse(readFileSync(artifact(out,name),"utf8")).deployedBytecode;
  const bytes=getBytes(d.object);
  for(const {start} of Object.values(d.immutableReferences).flat())bytes.set(getBytes(zeroPadValue(value,32)),start);
  return hexlify(bytes);
}

function fixture({after=false,override=()=>undefined}={}){
  const input=loadFactory(out);
  const mineCode=runtime("InkMainnetMine","0x098Ae78d2a4D8791ABAf737443bfF341c73AE9E9");
  const factoryCode=runtime("ReloadMiner",mine);
  const now=()=>1800000000;
  const head={timestamp:toQuantity(now()),number:toQuantity(65250005),hash:id("head")};
  const block={timestamp:toQuantity(now()-5),number:toQuantity(65250000),hash:id("block"),transactions:[hash]};
  const base={blockHash:block.hash,blockNumber:block.number,transactionIndex:"0x0",from,to:null};
  const t={...base,hash,input,value:"0x0",chainId:"0xdef1",nonce:"0xa"};
  const r={...base,transactionHash:hash,status:"0x1",contractAddress:factory,gasUsed:"0x320000"};
  const calls=new Map();
  for(const [name,val] of Object.entries({
    "owner()":"0xc91c538cbB71C6E1C63361F816F9Ccdb4fD5dD9c","keeper()":"0xD7F59904C285779A272C10d4557ED3ed74F8599b",
    "protocolFeeRecipient()":"0x4B390e80e8863A14b44EAB4B365588f1e4A1d2D4",
    "gameToken()":"0x950001ef0f9CaCD550BE41016f6cD65b26b7C8C8","usdc()":"0x2D270e6886d130D724215A266106e6832161EAEd",
    "hkt()":"0xcf010BA185Fd6ee6027b141e2C32614D673f8258","quotron()":"0xfe858a0Dd13DB45Cc11E89902B44e139865e2012",
    "minDeployPerTile()":10000,"retired()":0,"paused()":1,"mine()":mine,"VERSION()":1,"activeCount()":0,
    "getL1FeeUpperBound(uint256)":500,"getOperatorFee(uint256)":0
  }))calls.set(id(name).slice(0,10),encode(val));
  const requests=new Set();
  const read=async(url,items)=>{
    requests.add(url);
    return items.map(([method,a,b])=>{
      const patched=override(url,method,a,b);
      if(patched!==undefined)return patched;
      switch(method){
        case "eth_chainId":return "0xdef1";
        case "eth_getBlockByNumber":return a===block.number?block:head;
        case "eth_getTransactionCount":return a===from?"0xa":"0x0";
        case "eth_getTransactionByHash":return t;
        case "eth_getTransactionReceipt":return r;
        case "eth_getBalance":return "0x1000000000000";
        case "eth_getCode":return a===mine?mineCode:after&&a===factory?factoryCode:"0x";
        case "eth_call":
          if(!a.to){assert.deepEqual(a,{from,value:"0x0",data:input});return factoryCode}
          return calls.get(a.data.slice(0,10));
        default:throw Error("Unexpected method "+method);
      }
    });
  };
  const gasQuote=async(url,tx,tag)=>{
    assert.equal(tag,head.number);
    assert.deepEqual(tx,{from,value:"0x0",data:input});
    return [3300000n,1000000n];
  };
  return {options:{read,now,out,gasQuote},requests,t,r,block,head};
}

test("both creation simulations must match the independently compiled runtime",compiled,async()=>{
  const {options,requests}=fixture();
  const result=await preview(options);
  assert.equal(result.predictedFactory,factory);
  assert.equal(result.nonce,10);
  assert.equal(result.factoryHash,factoryHash);
  assert.equal(result.fees.coversEstimate,true);
  assert.equal(result.manifest,undefined);
  assert.equal(requests.size,2);
  await assert.rejects(preview(fixture({override:(u,m,a)=>u.includes("ink-rpc.publicnode.com")&&m==="eth_call"&&!a.to?"0x":undefined}).options),
    /runtime mismatch/);
  await assert.rejects(preview(fixture({override:(u,m,a,b)=>m==="eth_getTransactionCount"&&b==="pending"?"0xb":undefined}).options),
    /nonce changed/);
  await assert.rejects(preview(fixture({after:true}).options),/occupied/);
});

test("only a canonical creation with the pinned constructor, runtime and version can issue the manifest",compiled,async()=>{
  const {options,t,r,block,head,requests}=fixture({after:true});
  const result=await verify(hash,options);
  assert.deepEqual(result.manifest,{chainId:57073,mine,factory,factoryHash,reviewed:true});
  assert.equal(requests.size,2);
  const validate=(tPatch={},rPatch={},hPatch={},anchor=65250005)=>
    checkReceipt(hash,{...t,...tPatch},{...r,...rPatch},{...block,...hPatch},{block:anchor});
  for(const patch of [{from:mine},{to:factory},{nonce:"0xb"},{chainId:"0x1"},{value:"0x1"},
    {input:t.input.slice(0,-64)+"0".repeat(64)}])assert.throws(()=>validate(patch));
  assert.throws(()=>validate({},{status:"0x0"}));
  assert.throws(()=>validate({},{contractAddress:mine}));
  assert.throws(()=>validate({},{},{transactions:[]}));
  assert.throws(()=>validate({},{},{},Number(head.number)-4));
  await assert.rejects(verify(hash,fixture({after:true,override:(u,m,a)=>u.includes("ink-rpc.publicnode.com")&&m==="eth_getCode"&&a===factory?
    "0x":undefined}).options),/runtime mismatch/);
  await assert.rejects(verify(hash,fixture({after:true,override:(u,m,a)=>m==="eth_call"&&a.data===id("VERSION()").slice(0,10)?
    encode(2):undefined}).options),/version mismatch/);
});
