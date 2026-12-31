import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {AbiCoder,Interface,ZeroAddress,id,keccak256,parseEther,toBeHex} from "ethers";
import {checkIssued} from "../scripts/check-issued.mjs";
import {prepareHkt} from "../scripts/prepare-hkt.mjs";
import * as gemOpen from "../scripts/gem-open.mjs";

const abi=AbiCoder.defaultAbiCoder();
const dev=toBeHex(11001,20),deployer=toBeHex(11002,20),gem=toBeHex(11003,20);
const launchTx=id("synthetic tx"),blockHash=id("synthetic block");
const manager="0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32";
const word=v=>toBeHex(v,32);
const encode=(type,v)=>abi.encode([type],[v]);
const rawInput={dev,deployer,launchTx,quoteSeedRaw:"0"};

function mock(seed=0n,edit=()=>{},{minimum=0n,used=seed*3n/4n,metadataURI="https://example.org/gem.json"}={}) {
  const fixture=prepareHkt({devIssuer:true,zeroSeed:!seed});
  const {factory,previewHook:hook,launchOpen:{params,terms},hashes}=fixture;
  if(metadataURI===gemOpen.metadataURI){
    params.hookId=12;params.hookConfig=gemOpen.hookConfig;hashes.configHash=gemOpen.configHash;
  }
  const hkt=params.markets[0].quote;
  const p=Object.values({...params,metadataURI,markets:[[hkt,10000]]});
  const reserve=parseEther("90000"),lp=parseEther("10000");
  const t=Object.values({...terms,quoteSeed:seed,minQuoteSeed:minimum,allocations:[[deployer,reserve,"0x"]]});
  const input=new Interface(["function "+hashes.signature]).encodeFunctionData("launchOpen",[p,t]);
  const common={from:dev,to:factory,blockHash,blockNumber:"0x2",transactionIndex:"0x0"};
  const tx={...common,hash:launchTx,input,value:toBeHex(fixture.snapshot.launchFeeWei),chainId:toBeHex(57073)};
  const block={hash:blockHash,number:"0x2",transactions:[launchTx]};
  const pool=[gem,hkt,0,60,hook],type="(address,address,uint24,int24,address)";
  const poolId=keccak256(encode(type,pool));
  const logs=[];
  const event=(address,topics,data)=>logs.push({...common,transactionHash:launchTx,removed:false,address,topics,data});
  const move=(token,a,b,v)=>event(token,[id("Transfer(address,address,uint256)"),word(a),word(b)],word(v));
  move(gem,ZeroAddress,factory,reserve+lp);
  move(gem,factory,manager,lp);
  move(gem,factory,deployer,reserve);
  event(manager,[id("Initialize(bytes32,address,address,uint24,int24,address,uint160,int24)"),poolId,word(gem),word(hkt)],
    abi.encode(["uint24","int24","address","uint160","int24"],[0,60,hook,1n<<96n,0]));
  event(factory,["0x26633ab9dab6121f715c8424a6748db67d0f0ef6454f2efac0cdf2571e4f3693",word(8),word(gem),word(dev)],
    abi.encode(["bytes32","address","uint256","uint256","bytes32"],[poolId,hook,12,1,hashes.configHash]));
  if(seed) {
    move(hkt,dev,factory,seed);
    move(hkt,factory,manager,used);
    if(seed>used) move(hkt,factory,dev,seed-used);
  }
  const receipt={...common,transactionHash:launchTx,status:"0x1",logs};
  const calls={
    creator:word(dev),name:encode("string","Gem"),symbol:encode("string","GEM"),decimals:word(18),
    totalSupply:word(reserve+lp),balanceOf:word(reserve),
    openInfo:abi.encode(Array(4).fill("uint256"),[lp,reserve,t[0],used]),poolKeyOfMarket:encode(type,pool),
    metadataURI:encode("string",metadataURI),openLockOf:abi.encode(["uint64","bool"],[0,false])
  };
  const methods=Object.keys(calls);
  const selectors=methods.map((name,i)=>id(name+"("+(["","","","","","address","uint256","uint256,uint256","","uint256"][i])+")").slice(0,10));
  const data={eth_chainId:toBeHex(57073),eth_getTransactionByHash:tx,eth_getTransactionReceipt:receipt,
    eth_getCode:"0x6001",block,finalized:{number:"0x4"},calls};
  const hosts=new Map();
  return async (url,batch)=>{
    if(!hosts.has(url)) {
      const copy=structuredClone(data);
      edit(copy,hosts.size);
      hosts.set(url,copy);
    }
    const d=hosts.get(url);
    return batch.map(([method,param,tag])=>{
      if(method==="eth_getBlockByNumber") return param==="finalized"?d.finalized:d.block;
      if(method==="eth_call") {
        assert.equal(tag,"0x2");
        const name=methods[selectors.indexOf(param.data.slice(0,10))];
        assert.equal(param.to.toLowerCase(),["openInfo","poolKeyOfMarket","openLockOf"].includes(name)?factory.toLowerCase():gem);
        return d.calls[name];
      }
      assert.ok(Object.hasOwn(d,method));
      return d[method];
    });
  };
}

test("selected launch has exact links, 600s linear extra fee on buys, one allocation and a permanent lock",async()=>{
  const {metadataURI,packed}=gemOpen;
  const meta=JSON.parse(Buffer.from(metadataURI.split(",")[1],"base64"));
  assert.equal(meta.twitter,"https://x.com/MineOnInk");
  assert.equal(meta.website,"https://inkmine.ink/");
  assert.equal(meta.github,"https://github.com/InkMine/InkMine");
  assert.equal(meta.description,"Gamified mining protocol on Ink. Stake & Burn $GEM to earn USDC from player deployments.");
  assert.equal(packed&1n,1n);
  assert.equal((packed>>23n)&65535n,600n);
  assert.equal((packed>>95n)&65535n,1500n);
  assert.equal((packed>>7n)&65535n,400n);
  const startFdvQuoteRaw=gemOpen.plan.launchOpen.terms.startFdvQuote;
  const expected={...rawInput,metadataURI,startFdvQuoteRaw};
  const selected=edit=>mock(0n,edit,{metadataURI});
  const ok=await checkIssued(expected,selected());
  assert.equal(ok.evidence.callHash,keccak256(gemOpen.unsigned(dev,deployer,BigInt(startFdvQuoteRaw)).data));
  await assert.rejects(checkIssued(expected,selected(d=>d.calls.openLockOf=abi.encode(["uint64","bool"],[600,false]))),/LP lock/);
  await assert.rejects(checkIssued(expected,selected(d=>d.calls.metadataURI=encode("string","data:application/json;base64,e30="))),/metadata/);
  await assert.rejects(checkIssued(expected,mock()),/hook or config/);
});

test("two RPCs agree on launch and seed accounting but never approve publication",async()=>{
  for(const seed of [0n,1000n]) {
    const result=await checkIssued({...rawInput,quoteSeedRaw:String(seed)},mock(seed));
    assert.equal(result.status,"BLOCKED");
    assert.equal(result.evidence.usedHktRaw,String(seed*3n/4n));
    assert.equal(result.evidence.minQuoteSeedRaw,"0");
    assert.equal(result.evidence.refundHktRaw,String(seed/4n));
    assert.equal(result.evidence.blockHash,blockHash);
    const {candidate:c}=result;
    assert.deepEqual(Object.keys(c),["chainId","gem","pool","launchTx","blockNumber","reviewedAt","reviewed","miningOpen"]);
    assert.deepEqual(Object.keys(c.pool),["currency0","currency1","fee","tickSpacing","hooks","id"]);
    assert.equal(c.gem.toLowerCase(),gem);
    assert.equal(c.blockNumber,2);
    assert.equal(c.miningOpen,false);
    assert.equal(c.reviewed,false);
    assert.equal(c.reviewedAt,new Date(c.reviewedAt).toISOString());
  }
});

test("minimum must match exact calldata and realized HKT, including full use and zero seed",async()=>{
  const expected={...rawInput,quoteSeedRaw:"1000",minQuoteSeedRaw:"750"};
  const read=(minimum,used)=>mock(1000n,undefined,{minimum,used});
  const result=await checkIssued(expected,read(750n,750n));
  assert.equal(result.status,"BLOCKED");
  assert.equal(result.evidence.minQuoteSeedRaw,"750");
  assert.equal(result.evidence.usedHktRaw,"750");
  assert.equal(result.evidence.refundHktRaw,"250");
  const full=await checkIssued({...expected,minQuoteSeedRaw:"1000"},read(1000n,1000n));
  assert.equal(full.evidence.refundHktRaw,"0");
  await checkIssued({...rawInput,minQuoteSeedRaw:"0"},mock());
  for(const minimum of [0n,749n,751n]) await assert.rejects(checkIssued(expected,read(minimum,800n)),/Minimum quote seed/);
  await assert.rejects(checkIssued({...rawInput,quoteSeedRaw:"1000"},read(1n,750n)),/Minimum quote seed/);
  await assert.rejects(checkIssued(expected,read(750n,749n)),/openInfo/);
  await assert.rejects(checkIssued(expected,read(750n,1001n)),/openInfo/);
  await assert.rejects(checkIssued({...rawInput,quoteSeedRaw:"1000"},read(0n,0n)),/openInfo/);
});

test("HKT transfer order, recipient and exact refund remain independently checked",async()=>{
  const expected={...rawInput,quoteSeedRaw:"1000",minQuoteSeedRaw:"720"};
  for(const edit of [
    logs=>logs.pop(),
    logs=>logs.push(logs.at(-1)),
    logs=>logs.at(-1).data=word(249),
    logs=>logs.at(-1).topics[2]=word(deployer),
    logs=>logs.at(-2).data=word(751),
    logs=>logs.splice(-3,3,...logs.slice(-3).reverse())
  ]) {
    const read=mock(1000n,(data,index)=>{if(index===1) edit(data.eth_getTransactionReceipt.logs);},{minimum:720n});
    await assert.rejects(checkIssued(expected,read),/transfer count|Transfer mismatch/);
  }
});

test("URI and opening FDV can be pinned independently before comparing the launch",async()=>{
  const startFdvQuoteRaw=prepareHkt().launchOpen.terms.startFdvQuote;
  const metadataURI="https://example.org/gem.json";
  const expected={...rawInput,startFdvQuoteRaw,metadataURI};
  await checkIssued(expected,mock());
  await assert.rejects(checkIssued({...expected,startFdvQuoteRaw:String(BigInt(startFdvQuoteRaw)+1n)},mock()),/FDV/);
  await assert.rejects(checkIssued({...expected,metadataURI:metadataURI.toUpperCase()},mock()),/metadata/);
  await assert.rejects(checkIssued(rawInput,mock(0n,undefined,{metadataURI:"https://example.invalid/fork-only.json"})),/metadata/);
  await checkIssued({...rawInput,metadataURI:"ipfs://bafyabc/Gem.json"},
    mock(0n,undefined,{metadataURI:"ipfs://bafyabc/Gem.json"}));
});

test("malformed expectations, rehearsal addresses and self-declared approval fail before RPC",async()=>{
  let called=0;
  const never=async()=>{called++;throw Error("unexpected RPC");};
  const actors=prepareHkt({devIssuer:true}).roles;
  const malformed=[null,true,0,1n,"","00"," 1","1 ","0x1","+1","-1","1.0","1e2",String(1n<<256n)];
  for(const patch of [
    ...malformed.flatMap(value=>[{minQuoteSeedRaw:value},{startFdvQuoteRaw:value},{quoteSeedRaw:value}]),
    {minQuoteSeedRaw:"1"},{quoteSeedRaw:"1",minQuoteSeedRaw:"2"},{startFdvQuoteRaw:"0"},
    {metadataURI:null},{metadataURI:"https://example.invalid./x"},{metadataURI:"file:///tmp/no"},
    {dev:actors.gameFeeRecipient},{deployer:actors.deployer},{dev:"0x"+"1".repeat(40)},
    {reviewed:true},{status:"OK"},{minQuoteSeed:"0"},{evidence:{usedHktRaw:"1"}}
  ]) await assert.rejects(checkIssued({...rawInput,...patch},never));
  assert.equal(called,0);
});

test("CLI flags cannot silently omit a requested seed, FDV or URI pin",()=>{
  const tool=fileURLToPath(new URL("../scripts/check-issued.mjs",import.meta.url));
  for(const flag of ["--min-quote-seed-raw","--metadata-uri","--start-fdv-quote-raw"]) {
    // Deliberately no addresses or transaction. These tests cannot reach RPC.
    const run=spawnSync(process.execPath,[tool,"--zero-seed",flag],{encoding:"utf8"});
    assert.equal(run.status,1);
    assert.equal(run.stdout,"");
    assert.match(run.stderr,/Missing flag value/);
  }
});

test("either RPC can stop the check on missing or inconsistent evidence",async()=>{
  for(const [edit,pattern] of [
    [d=>d.eth_chainId="0x1",/chain/],
    [d=>d.eth_getTransactionReceipt.status="0x0",/receipt/],
    [d=>d.eth_getTransactionByHash.from=deployer,/Dev/],
    [d=>d.eth_getTransactionReceipt.logs[2].topics[2]=word(dev),/Transfer/],
    [d=>d.eth_getTransactionReceipt.logs[0].data=word(1),/Transfer/],
    [d=>d.eth_getTransactionReceipt.logs[4].topics[3]=word(deployer),/creator/],
    [d=>d.eth_getTransactionReceipt.logs[3].topics[1]=id("other"),/initialization/],
    [d=>d.eth_getTransactionReceipt.logs[3].data=word(1)+d.eth_getTransactionReceipt.logs[3].data.slice(66),/pool key/],
    [d=>d.calls.balanceOf=word(1),/balance/],
    [d=>d.calls.creator=word(deployer),/identity/],
    [d=>d.calls.openInfo=d.calls.openInfo.slice(0,-1)+"1",/openInfo/],
    [d=>d.block.hash=id("reorg"),/Block/],
    [d=>d.finalized.number="0x1",/finality/],
    [d=>d.eth_getCode="0x6002",/disagrees/]
  ]) {
    await assert.rejects(checkIssued(rawInput,mock(0n,(d,i)=>{if(i===1) edit(d);})),pattern);
  }
  await assert.rejects(checkIssued(rawInput,mock(1000n)),/seed/);
  await assert.rejects(checkIssued({...rawInput,dev:deployer},mock()),/Distinct/);
  await assert.rejects(checkIssued(rawInput,async()=>{throw Error("offline");}),/offline/);
});
