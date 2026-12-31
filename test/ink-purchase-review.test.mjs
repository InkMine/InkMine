import test from "node:test";
import assert from "node:assert/strict";
import {createHash,generateKeyPairSync,sign} from "node:crypto";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {AbiCoder,Interface,ZeroAddress,keccak256,toBeHex,toQuantity} from "ethers";
import {initializeKeeperJournal,reserveKeeperNonce} from "../scripts/keeper-journal.mjs";
import {createInkPurchaseReview} from "../scripts/ink-purchase-review.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const address=n=>"0x"+String(n).repeat(40);
const at=1800000000;
const poolKey=[address(3),net.hkt,8388608,60,net.openHook];
const market={launchId:"42",poolId:keccak256(AbiCoder.defaultAbiCoder().encode(
  ["address","address","uint24","int24","address"],poolKey))};
const deployment={chainId:57073,mine:address(1),adapter:address(2),gem:address(3),vault:address(4),
  keeper:address(5),autoMiner:address(6),market,hashes:Object.fromEntries(["mine","adapter","gem","vault","autoMiner"]
    .map(name=>[name,keccak256("0x6001")]))};
const request={gasLimit:3000000n,maxFeePerGas:1000n,maxPriorityFeePerGas:5n,validUntil:at+15};
const getters=(type,names)=>names.split(" ").map(n=>n+"() view returns("+type+")");
const abi=new Interface([
  ...getters("address","mine usdc quotron hkt prizeVault swapAdapter autoMiner gameToken gem quote owner keeper protocolFeeRecipient opening parent poolManager proposedAdapter pendingOwner"),
  ...getters("uint256","pendingHktUsdc pendingMotherlodeHktUsdc pendingQuotronUsdc pendingBuybackUsdc roundBlocks revealTimeout roundId endBlock jackpotFillEpoch drawClosesAt ownerDeadline adapterReadyAt"),
  ...getters("bool","paused retired purchasesPaused roundOpen jackpotDrawOpen settling refunding hktAllocationPending"),
  "upkeep() view returns(uint256,uint64,uint64,bool,bool,bool)","currentWindow() view returns(uint256,uint256,uint256)",
  "minOutputPerUsdc(address) view returns(uint256)","quoteValidUntil(address) view returns(uint256)",
  "purchaseStatus() view returns(uint256,uint256,uint256,uint256,uint256,uint256)",
  "due() view returns(uint256,uint256)","decimals() view returns(uint8)",
  "poolKeyOfMarket(uint256,uint256) view returns(address,address,uint24,int24,address)",
  "quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) returns(uint256,uint256)",
  "setSwapBounds(address,uint256,uint256)","executeBuys()"
].map(s=>"function "+s));

async function setup(t,change={}) {
  const base=mkdtempSync(join(tmpdir(),"ink-review-"));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const directory=join(base,"checkpoint");
  const s={height:5000,clock:at,input:1000000n,out:100000000n,reference:100000000n,
    rate:0n,until:0n,...change};
  const calls=[],challenges=[];
  const now=()=>s.clock;
  const read=async(url,batch)=>batch.map(([method,arg])=>{
    const secondary=url===net.rpcUrlSecondary;
    if (method==="eth_chainId") return "0xdef1";
    if (method==="eth_getBlockByNumber") {
      const h=arg==="latest"?s.height:Number(arg);
      return {number:toQuantity(h),timestamp:toQuantity(at+h-5000),hash:toBeHex(h,32)};
    }
    if (method==="eth_getTransactionCount") return toQuantity(s.nonce??7);
    if (method==="eth_getBalance") return toQuantity(s.balance??10n**17n);
    if (method==="eth_getCode") return s.badCode?"0x60ff":"0x6001";
    assert.equal(method,"eth_call");
    const {name,args,fragment}=abi.parseTransaction({data:arg.data});
    if (arg.from) {
      assert.equal(arg.from,deployment.keeper);
      assert.equal(arg.to,deployment.mine);
      assert.equal(arg.value,"0x0");
      assert.ok(["setSwapBounds","executeBuys"].includes(name));
      calls.push({name,args:[...args],url});
      return secondary && s.badSimulation?"0x01":"0x";
    }
    const values={mine:deployment.mine,autoMiner:deployment.autoMiner,opening:address(9),pendingOwner:ZeroAddress,proposedAdapter:ZeroAddress,ownerDeadline:0n,adapterReadyAt:0n,parent:deployment.mine,
      gem:deployment.gem,gameToken:deployment.gem,prizeVault:deployment.vault,swapAdapter:deployment.adapter,
      usdc:net.usdc,quotron:net.quotron,hkt:net.hkt,quote:net.hkt,owner:s.owner??address(7),keeper:deployment.keeper,
      protocolFeeRecipient:address(8),roundBlocks:60n,revealTimeout:256n,decimals:18n,roundId:1n,
      endBlock:5001n,jackpotFillEpoch:1n,drawClosesAt:0n,paused:!!s.paused,purchasesPaused:!!s.purchasesPaused,
      retired:false,roundOpen:false,jackpotDrawOpen:false,settling:false,refunding:false,hktAllocationPending:false,
      due:[0n,0n],currentWindow:[2n,BigInt(at+50),1n],upkeep:[BigInt(at+s.height-5000),0n,0n,false,true,false],
      pendingHktUsdc:s.input,pendingMotherlodeHktUsdc:0n,pendingQuotronUsdc:0n,pendingBuybackUsdc:s.gem??0n,
      purchaseStatus:[50000000n,30n,s.gemRounds??0n,5000000n,10n,0n],minOutputPerUsdc:s.rate,quoteValidUntil:s.until,
      poolManager:"0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",poolKeyOfMarket:poolKey,
      quoteExactInputSingle:[s.out,12345n]};
    const v=values[name];
    return abi.encodeFunctionResult(fragment,Array.isArray(v)?v:[v]);
  });
  // Ephemeral price-source fixture. It signs synthetic response messages only.
  const source=generateKeyPairSync("ed25519");
  const referencePolicy={sourceId:"test",independenceReviewed:true,endpoint:"https://prices.example.invalid/v1",
    publicKey:source.publicKey.export({type:"spki",format:"der"}).toString("base64")};
  const fetchImpl=async url=>{
    if (s.offline) throw Error("no fixture");
    const payload=Buffer.from(new URL(url).searchParams.get("request"),"base64url");
    const order=JSON.parse(payload);
    challenges.push(order.challenge);
    const quote={requestHash:createHash("sha256").update(payload).digest("hex"),observedAt:s.clock,
      validUntil:s.clock+(s.ttl??30),outputs:order.orders.map(o=>({name:o.name,out:String(s.reference)}))};
    const msg=Buffer.from("InkMine/net-output/v1\n"+JSON.stringify(quote));
    const signature=sign(null,msg,source.privateKey).toString("base64");
    if (s.badSignature) quote.outputs[0].out="100000001";
    return new Response(JSON.stringify({quote,signature}),{headers:{"content-type":"application/json"}});
  };
  await initializeKeeperJournal({directory,keeper:deployment.keeper,read,now,
    baseline:{chainId:57073,keeper:deployment.keeper,nextNonce:7,block:4999,hash:toBeHex(4999,32),reviewed:true}});
  const policy={deployment,referencePolicy,owner:address(7),feeRecipient:address(8),
    maxGasLimit:5000000n,maxFeePerGas:1200n,maxPriorityFeePerGas:20n,maxExecutionFeeWei:5000000000n,
    maxBatchUsdc:100000000n};
  const client=createInkPurchaseReview(policy,{directory,now,read,fetchImpl});
  return {client,s,calls,challenges,directory};
}

test("only a derived floor is simulated, then fresh signed orders and two new calls are required",async t=>{
  const {client,s,calls,challenges}=await setup(t);
  const plan=await client.simulate(request);
  assert.equal(plan.method,"setSwapBounds");
  assert.deepEqual(plan.args,[net.hkt,"99500000",String(at+15)]);
  assert.equal(plan.executable,false);
  assert.equal(plan.fillsVerified,false);
  assert.equal(new Set(calls.map(c=>c.url)).size,2);
  s.height++;s.clock++;
  const result=await client.recheck(plan.approvalDigest);
  assert.equal(result.rechecked,true);
  assert.equal(result.simulationBlock,5001);
  assert.equal(calls.length,4);
  assert.equal(new Set(challenges).size,2);
  await assert.rejects(client.recheck(plan.approvalDigest));
});

test("executeBuys requires current floors and a freshly verified market",async t=>{
  const {client,s,calls}=await setup(t,{rate:99500000n,until:BigInt(at+22)});
  const plan=await client.simulate(request);
  assert.equal(plan.method,"executeBuys");
  assert.deepEqual(plan.args,[]);
  assert.ok(calls.every(c=>c.name==="executeBuys"));
  s.until=BigInt(at);
  await assert.rejects(client.recheck(plan.approvalDigest));
  const expired=await client.simulate(request);
  assert.equal(expired.method,"setSwapBounds");
});

test("waiting GEM is excluded, then uses its own eligible price after the 30th settlement",async t=>{
  const {client,s}=await setup(t,{input:0n,gem:500000n,gemRounds:29n});
  await assert.rejects(client.simulate(request));
  s.gemRounds=30n;
  const plan=await client.simulate(request);
  assert.equal(plan.args[0],deployment.gem);
  assert.equal(plan.eligibleUsdcRaw,"500000");
});

test("caller data, target, method, quote or nonce cannot replace the reviewed inputs",async t=>{
  const {client,calls}=await setup(t);
  for (const change of [{method:"executeBuys"},{data:"0x"},{to:address(4)},{nonce:7},{review:{}},
    {references:{}},{gasLimit:9999999n},{maxFeePerGas:3000n},{validUntil:at+4}])
    await assert.rejects(client.simulate({...request,...change}));
  assert.equal(calls.length,0);
});

test("price drift, nonce changes, paused contracts and expired confirmations discard old intent",async t=>{
  const {client,s}=await setup(t);
  for (const change of [{out:100000001n},{reference:100000001n},{input:999999n},{nonce:8},{clock:at+11},
    {paused:true},{purchasesPaused:true},{owner:address(6)},{badCode:true},{rate:99n}]) {
    const before=structuredClone(s);
    const plan=await client.simulate(request);
    Object.assign(s,change);
    await assert.rejects(client.recheck(plan.approvalDigest));
    await assert.rejects(client.recheck(plan.approvalDigest));
    for (const key of Object.keys(change)) delete s[key];
    Object.assign(s,before);
  }
});

test("invalid signed response, stale market, one-node failure or unresolved journal cannot pass",async t=>{
  const {client,s,directory}=await setup(t);
  for (const change of [{badSignature:true},{offline:true},{ttl:6},{badSimulation:true},{balance:5n},
    {input:100000001n},{reference:150000000n},{rate:100000001n,until:BigInt(at+20)}]) {
    const before=structuredClone(s);
    Object.assign(s,change);
    await assert.rejects(client.simulate(request));
    for (const key of Object.keys(change)) delete s[key];
    Object.assign(s,before);
  }
  reserveKeeperNonce({directory,keeper:deployment.keeper,nonce:7,to:deployment.mine});
  await assert.rejects(client.simulate(request),/journal/);
});
