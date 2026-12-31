import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash,generateKeyPairSync,sign} from "node:crypto";
import {readFileSync} from "node:fs";
import {AbiCoder,Interface,ZeroAddress,keccak256,toQuantity} from "ethers";
import {createInkPrelaunchProbe,createInkReferenceClient,prelaunchBudgets} from "../scripts/ink-reference.mjs";
import {checkInkReference} from "../scripts/check-ink-reference.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const at=1_810_000_000;
const head={number:"0x1234",hash:"0x"+"ab".repeat(32),timestamp:toQuantity(at)};
const addr=n=>"0x"+String(n).repeat(40);
const gemKey=[addr(3),net.hkt,8388608,60,net.openHook];
const poolId=keccak256(AbiCoder.defaultAbiCoder().encode(["address","address","uint24","int24","address"],gemKey));
const deployment={chainId:57073,mine:addr(1),adapter:addr(2),gem:addr(3),vault:addr(4),autoMiner:addr(5),
  keeper:addr(6),hashes:Object.fromEntries(["mine","adapter","gem","vault","autoMiner"].map(k=>[k,keccak256("0x6001")])),
  market:{launchId:"77",poolId}};

// Disposable reference-message key only. Every transport below is in memory.
const source=generateKeyPairSync("ed25519");
const operator={endpoint:"https://quotes.example.invalid/v1",sourceId:"demo",independenceReviewed:false,
  publicKey:source.publicKey.export({format:"der",type:"spki"}).toString("base64")};
const live={mode:"observed",operator:{...operator,independenceReviewed:true},deployment};
const getters=(names,type)=>names.split(" ").map(n=>n+"() view returns("+type+")");
const abi=new Interface([
  ...getters("poolManager gameToken swapAdapter prizeVault keeper usdc hkt quotron mine gem quote autoMiner owner protocolFeeRecipient opening proposedAdapter pendingOwner parent","address"),
  ...getters("pendingHktUsdc pendingMotherlodeHktUsdc pendingQuotronUsdc pendingBuybackUsdc roundBlocks revealTimeout adapterReadyAt roundId endBlock jackpotFillEpoch drawClosesAt ownerDeadline","uint256"),
  ...getters("paused purchasesPaused retired roundOpen jackpotDrawOpen settling refunding hktAllocationPending","bool"),
  ...getters("upkeep","uint256,uint64,uint64,bool,bool,bool"),...getters("decimals","uint8"),
  ...getters("purchaseStatus","uint256,uint256,uint256,uint256,uint256,uint256"),
  ...getters("due","uint256,uint256"),...getters("currentWindow","uint256,uint256,uint256"),
  "minOutputPerUsdc(address) view returns(uint256)","quoteValidUntil(address) view returns(uint256)",
  "poolKeyOfMarket(uint256,uint256) view returns(address,address,uint24,int24,address)",
  "quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) returns(uint256,uint256)"
].map(f=>"function "+f));

function fixture({override,split,reorg,signDomain,alter,after,delta=0n}={}) {
  const requests=[],nodes=new Set(),calls=[];
  const read=async(url,items)=>items.map(([method,p,tag])=>{
    nodes.add(url);
    const other=url===net.rpcUrlSecondary;
    if (method==="eth_chainId") return toQuantity(57073);
    if (method==="eth_getBlockByNumber") return other && reorg && requests.length?
      {...head,hash:"0x"+"cd".repeat(32)}:head;
    assert.equal(tag,head.number);
    if (method==="eth_getCode") return "0x6001";
    assert.equal(method,"eth_call");
    const {name,args,fragment}=abi.parseTransaction({data:p.data});
    const encode=(...values)=>abi.encodeFunctionResult(fragment,values);
    if (name==="quoteExactInputSingle") {
      const [[key,forward,input]]=args;
      calls.push({key,forward,input});
      const factor=key[1]===net.quotron?4n:key[0]===ZeroAddress?2n:key[0]===net.usdc?100n:3n;
      const extra=key[0]===net.usdc && input===240000n?delta:0n;
      return encode(input*factor+extra+(other && split?1n:0n),123n);
    }
    const value={
      poolManager:p.to.startsWith("0x0739")?"0x6E4723A612831AfB9f5B2a5aE22723c37aAB9560":"0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
      gameToken:deployment.gem,swapAdapter:deployment.adapter,prizeVault:deployment.vault,keeper:deployment.keeper,
      usdc:net.usdc,hkt:net.hkt,quotron:net.quotron,mine:deployment.mine,gem:deployment.gem,quote:net.hkt,
      autoMiner:deployment.autoMiner,opening:addr(7),owner:addr(8),protocolFeeRecipient:addr(9),parent:deployment.mine,
      proposedAdapter:ZeroAddress,pendingOwner:ZeroAddress,ownerDeadline:0n,adapterReadyAt:0n,
      roundBlocks:60n,revealTimeout:256n,decimals:18n,paused:false,purchasesPaused:false,retired:false,roundOpen:false,
      jackpotDrawOpen:false,settling:false,refunding:false,hktAllocationPending:false,roundId:0n,endBlock:0n,
      jackpotFillEpoch:0n,drawClosesAt:0n,due:[0n,0n],currentWindow:[1n,BigInt(at)+60n,1n],
      upkeep:[BigInt(at),0n,0n,false,true,false],purchaseStatus:[50000000n,30n,1n,5000000n,10n,1n],
      minOutputPerUsdc:0n,quoteValidUntil:0n,pendingHktUsdc:1300000n,pendingMotherlodeHktUsdc:1500000n,
      pendingQuotronUsdc:4000000n,pendingBuybackUsdc:50000000n,poolKeyOfMarket:gemKey,...override
    }[name];
    return Array.isArray(value)?encode(...value):encode(value);
  });
  const fetchImpl=async(url,options)=>{
    assert.equal(options.method,"GET");
    assert.equal(options.redirect,"error");
    const payload=Buffer.from(new URL(url).searchParams.get("request"),"base64url");
    const request=JSON.parse(payload);
    requests.push(request);
    const quote={requestHash:createHash("sha256").update(payload).digest("hex"),observedAt:at,validUntil:at+30,
      outputs:request.orders.map(({name,input})=>({name,out:String(BigInt(input)*(name==="prize"?8n:name==="buyback"?300n:100n))}))};
    alter?.(quote);
    const bytes=Buffer.from((signDomain??request.domain)+"\n"+JSON.stringify(quote));
    const envelope={quote,signature:sign(null,bytes,source.privateKey).toString("base64")};
    after?.(envelope);
    return new Response(JSON.stringify(envelope),{headers:{"content-type":"application/json"}});
  };
  return {requests,calls,nodes,fetchImpl,run:options=>checkInkReference({
    mode:"prelaunch",operator,read,fetchImpl,now:()=>at,...options})};
}

test("prelaunch uses live route definitions with two fixed HKT sizes and a separate native ETH prize leg",async()=>{
  const f=fixture();
  const paths=await f.run({mode:"paths",operator:undefined});
  assert.equal(paths.status,"paths-only");
  assert.equal(f.requests.length,0);
  assert.equal(f.nodes.size,2);
  assert.equal(f.calls.length,8);
  assert.ok(f.calls.some(c=>c.key[0]===ZeroAddress && !c.forward && c.input===5000000n));
  assert.ok(f.calls.some(c=>c.key[1]===net.quotron && c.forward && c.input===10000000n));
  const report=await f.run();
  assert.equal(report.status,"matched");
  assert.equal(report.productionApproved,false);
  assert.equal(report.executable,false);
  const [r]=f.requests;
  assert.equal(r.domain,"InkMine/net-output/prelaunch/v1");
  assert.doesNotMatch(JSON.stringify(r),/deployment|keeper|buyback|localOut|out"/);
  assert.deepEqual(r.orders.map(({name,input})=>[name,input]),[["miner","240000"],["motherlode","120000"],["prize","5000000"]]);
  assert.deepEqual(r.orders[2].path,[net.usdc,ZeroAddress,net.quotron]);
  assert.equal(report.orders[2].referenceOutRaw,"40000000");
  assert.doesNotMatch(JSON.stringify(report),/challenge|signature|authenticated|independent|endpoint/);
});

test("prelaunch accepts only its own policy, domain and amounts, with no production reference output",async()=>{
  const f=fixture();
  assert.throws(()=>createInkReferenceClient(operator));
  assert.throws(()=>createInkPrelaunchProbe(live.operator));
  const probe=createInkPrelaunchProbe(operator,{now:()=>at,fetchImpl:f.fetchImpl});
  const s={mode:"prelaunch",chainId:57073,block:4660,hash:head.hash,timestamp:at,
    amounts:prelaunchBudgets,tokens:{HKT:net.hkt,GEM:null,QUOTRON:net.quotron},
    legs:Object.fromEntries(Object.entries(prelaunchBudgets).map(([k,input])=>[k,{input}]))};
  await assert.rejects(probe({...s,mode:"observed"}));
  await assert.rejects(probe({...s,amounts:{...s.amounts,buyback:1n}}));
  await assert.rejects(probe({...s,amounts:{...s.amounts,prize:1n}}));
  assert.equal(f.requests.length,0);
  const result=await probe(s);
  assert.equal(result.miner,undefined);
  assert.equal(typeof result.outputs.miner,"string");
  assert.equal((await fixture({signDomain:"InkMine/net-output/v1"}).run()).code,"SIGNATURE_INVALID");
  assert.equal((await fixture({signDomain:"InkMine/net-output/prelaunch/v1"}).run(live)).code,"SIGNATURE_INVALID");
});

test("invalid input, malformed signatures, stale replies, partial batches and provider failure never pass",async()=>{
  const f=fixture();
  assert.equal((await f.run({deployment})).code,"INVALID_MODE");
  assert.equal((await f.run({operator:{...operator,extra:true}})).code,"INVALID_CONFIGURATION");
  assert.equal((await f.run({mode:"observed",deployment})).code,"INVALID_CONFIGURATION");
  assert.equal(f.nodes.size,0);
  for (const [opts,code] of [
    [{after:e=>e.quote.outputs[1].out="1"},"SIGNATURE_INVALID"],
    [{alter:q=>q.requestHash="0".repeat(64)},"REQUEST_MISMATCH"],
    [{alter:q=>q.validUntil=at+5},"STALE"],
    [{alter:q=>q.outputs.pop()},"OUTPUTS_INVALID"],
    [{alter:q=>q.outputs[1].out="0042"},"OUTPUTS_INVALID"],
    [{alter:q=>q.outputs.reverse()},"OUTPUTS_INVALID"],
    [{reorg:true},"BLOCK_CHANGED_OR_STALE"]
  ]) assert.equal((await fixture(opts).run()).code,code);
  const error=await f.run({fetchImpl:async()=>{throw Error("do not log this");}});
  assert.equal(error.code,"SOURCE_UNAVAILABLE_OR_INVALID");
  assert.doesNotMatch(JSON.stringify(error),/do not log this/);
  const split=fixture({split:true});
  assert.equal((await split.run()).code,"LOCAL_QUOTE_UNAVAILABLE");
  assert.equal(split.requests.length,0);
});

test("2% is inclusive on either side, one raw unit beyond fails without rounding",async()=>{
  for(const direction of [1n,-1n]) {
    const edge=await fixture({delta:direction*480000n}).run();
    assert.equal(edge.status,"matched");
    assert.equal(edge.orders[0].deviationBpsCeil,"200");
    const over=await fixture({delta:direction*480001n}).run();
    assert.equal(over.code,"DEVIATION");
    assert.equal(over.orders[0].deviationBpsCeil,"201");
    assert.equal(over.orders[0].withinTolerance,false);
  }
});

test("reviewed, observed mode checks exact chain sizes, eligible market and live bounds",async()=>{
  const f=fixture();
  const report=await f.run(live);
  assert.equal(report.status,"matched",JSON.stringify(report));
  assert.deepEqual(report.orders.map(o=>[o.name,o.inputUsdcRaw]),[
    ["miner","1300000"],["motherlode","1500000"],["buyback","50000000"]]);
  const [r]=f.requests;
  assert.equal(r.domain,"InkMine/net-output/v1");
  assert.equal(r.deployment.market.poolId,poolId);
  assert.deepEqual(r.orders[2].path,[net.usdc,net.hkt,deployment.gem]);
  assert.equal((await fixture({override:{minOutputPerUsdc:9999999999999n,quoteValidUntil:BigInt(at+30)}}).run(live)).code,"BOUNDS_INCOMPATIBLE");
  const paused=fixture({override:{purchasesPaused:true}});
  assert.equal((await paused.run(live)).status,"idle");
  assert.equal(paused.requests.length,0);
  const noMarket=fixture();
  assert.equal((await noMarket.run({...live,deployment:{...deployment,market:undefined}})).code,"LOCAL_QUOTE_UNAVAILABLE");
  assert.equal(noMarket.requests.length,0);
});
