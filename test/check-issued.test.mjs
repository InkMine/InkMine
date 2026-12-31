import test from "node:test";
import assert from "node:assert/strict";
import {AbiCoder,Interface,ZeroAddress,id,keccak256,parseEther,toBeHex} from "ethers";
import {checkIssued} from "../scripts/check-issued.mjs";
import {prepareHkt} from "../scripts/prepare-hkt.mjs";

const abi=AbiCoder.defaultAbiCoder();
const dev=toBeHex(11001,20),deployer=toBeHex(11002,20),gem=toBeHex(11003,20);
const launchTx=id("synthetic tx"),blockHash=id("synthetic block");
const manager="0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32";
const word=v=>toBeHex(v,32);
const encode=(type,v)=>abi.encode([type],[v]);
const rawInput={dev,deployer,launchTx,quoteSeedRaw:"0"};

function mock(seed=0n,edit=()=>{}) {
  const fixture=prepareHkt({devIssuer:true,zeroSeed:!seed});
  const {factory,previewHook:hook,launchOpen:{params,terms},hashes}=fixture;
  const hkt=params.markets[0].quote;
  const p=Object.values({...params,metadataURI:"https://example.org/gem.json",markets:[[hkt,10000]]});
  const reserve=parseEther("90000"),lp=parseEther("10000"),used=seed*3n/4n;
  const t=Object.values({...terms,quoteSeed:seed,allocations:[[deployer,reserve,"0x"]]});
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
    move(hkt,factory,dev,seed-used);
  }
  const receipt={...common,transactionHash:launchTx,status:"0x1",logs};
  const calls={
    creator:word(dev),name:encode("string","Gem"),symbol:encode("string","GEM"),decimals:word(18),
    totalSupply:word(reserve+lp),balanceOf:word(reserve),
    openInfo:abi.encode(Array(4).fill("uint256"),[lp,reserve,t[0],used]),poolKeyOfMarket:encode(type,pool)
  };
  const methods=Object.keys(calls);
  const selectors=methods.map((name,i)=>id(name+"("+(["","","","","","address","uint256","uint256,uint256"][i])+")").slice(0,10));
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
        assert.equal(param.to.toLowerCase(),["openInfo","poolKeyOfMarket"].includes(name)?factory.toLowerCase():gem);
        return d.calls[name];
      }
      assert.ok(Object.hasOwn(d,method));
      return d[method];
    });
  };
}

test("two RPCs agree on launch and seed accounting but never approve publication",async()=>{
  for(const seed of [0n,1000n]) {
    const result=await checkIssued({...rawInput,quoteSeedRaw:String(seed)},mock(seed));
    assert.equal(result.status,"BLOCKED");
    assert.equal(result.evidence.usedHktRaw,String(seed*3n/4n));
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
