import test from "node:test";
import assert from "node:assert/strict";
import {serviceAuto,serviceBuys,submissionGate} from "../scripts/keeper.mjs";
import {withReadFallback} from "../scripts/testnet-rpc.mjs";

const token = 10n**18n;
const now = 1700000000;
const rates = {HKT:1000n*token, QUOT:100n*token, GEM:token};
function fixture({hkt=0n, mother=0n, quot=7200000n, gem=0n, disabled=false, fresh=false}={}) {
  const inventory = {QUOT:20n*token, HKT:100n*token, GEM:2n*token};
  const actions = [];
  const mine = {
    swapAdapter:async()=>"adapter",
    pendingHktUsdc:async()=>hkt, pendingMotherlodeHktUsdc:async()=>mother,
    pendingQuotronUsdc:async()=>quot, pendingBuybackUsdc:async()=>gem,
    quoteValidUntil:async()=>BigInt(now+(fresh ? 120 : 10)),
    minOutputPerUsdc:async name=>rates[name],
    setSwapBounds:async(...args)=>actions.push(["quote",...args]),
    executeBuys:async()=>actions.push(["buy"])
  };
  const adapter = {tokensPerUsdc:async name=>rates[name], failSwaps:async()=>disabled};
  const deployment = {mock:true, hkt:"HKT", quotron:"QUOT", gameToken:"GEM"};
  const contract = name => name === "adapter" ? adapter : {balanceOf:async address=>{
    assert.equal(address,"adapter");
    return inventory[name];
  }};
  return {mine,adapter,deployment,contract,now,send:async run=>run(),actions,inventory};
}

test("20 QUOT cannot cover 7.2 USDC at 100 QUOT/USDC; restocking resumes service", async () => {
  const ctx = fixture();
  assert.equal(await serviceBuys(ctx),false);
  assert.deepEqual(ctx.actions,[]);
  ctx.inventory.QUOT = 720n*token;
  assert.equal(await serviceBuys(ctx),true);
  assert.deepEqual(ctx.actions,[["quote","QUOT",rates.QUOT,now+1800],["buy"]]);
});

test("a small Motherlode HKT budget still fits when regular HKT and QUOT do not", async () => {
  const ctx = fixture({hkt:500000n,mother:100000n,gem:2000000n});
  assert.equal(await serviceBuys(ctx),true);
  assert.deepEqual(ctx.actions,[
    ["quote","HKT",rates.HKT,now+1800], ["quote","GEM",rates.GEM,now+1800], ["buy"]
  ]);
});

test("only refresh necessary bounds, and one failed token read does not block another funded output", async () => {
  const ctx = fixture({gem:1n,fresh:true});
  ctx.adapter.tokensPerUsdc = async name => {
    if (name==="QUOT") throw Error("temporary read failure");
    return rates[name];
  };
  assert.equal(await serviceBuys(ctx),true);
  assert.deepEqual(ctx.actions,[["buy"]]);
});

test("disabled mock, missing rate and dust output never cause a quote or buy", async () => {
  for (const rate of [0n,1n]) {
    const ctx = fixture({quot:1n});
    ctx.adapter.tokensPerUsdc = async()=>rate;
    assert.equal(await serviceBuys(ctx),false);
    assert.deepEqual(ctx.actions,[]);
  }
  const ctx = fixture({gem:1000000n,disabled:true});
  assert.equal(await serviceBuys(ctx),false);
  assert.deepEqual(ctx.actions,[]);
});

test("a lower mock rate cannot weaken a still-valid minimum", async () => {
  const ctx = fixture({quot:0n,gem:1000000n,fresh:true});
  ctx.adapter.tokensPerUsdc = async()=>token/2n;
  assert.equal(await serviceBuys(ctx),false);
  assert.deepEqual(ctx.actions,[]);
});

test("paused V5 AutoMiner is idle, but prior allocations do not wait on new swaps", async () => {
  const ctx = fixture();
  assert.equal(await serviceAuto({due:async()=>[0n,0n]},ctx.send),false);
  ctx.mine.swapAdapter=async()=>{throw Error("allocation must not check new inventory");};
  assert.equal(await serviceBuys({...ctx,allocating:true}),true);
  assert.deepEqual(ctx.actions,[["buy"]]);
});

test("unverified quotes and missing timestamps cannot initiate purchases", async () => {
  const ctx = fixture();
  await assert.rejects(serviceBuys({...ctx,now:null}),/timestamp/);
  await assert.rejects(serviceBuys({...ctx,deployment:{...ctx.deployment,mock:false}}),/mock/);
  assert.deepEqual(ctx.actions,[]);
});

function fakeGate() {
  const state = {time:0, latest:7, pending:7, resets:0, receipt:null, transaction:null};
  const wallet = {
    getNonce:async()=>7, reset:()=>state.resets++,
    signer:{getNonce:async tag=>state[tag]}
  };
  const provider = {
    getTransactionReceipt:async()=>state.receipt, getTransaction:async()=>state.transaction
  };
  return {...submissionGate(wallet,provider,()=>state.time), state};
}

test("a timeout after broadcast cannot trigger a second submission while the first is pending", async () => {
  const gate = fakeGate();
  let sent = 0;
  const submit = async()=>{
    sent++;
    return {hash:"fake",nonce:7,wait:async(confirmations, timeout)=>{
      assert.deepEqual([confirmations,timeout],[1,30000]);
      throw Error("timed out");
    }};
  };
  await assert.rejects(gate.send(submit),/timed out/);
  await assert.rejects(gate.send(submit),/Awaiting/);
  assert.equal(await gate.ready(),false);
  gate.state.time = 125000;
  gate.state.transaction = {hash:"fake"};
  assert.equal(await gate.ready(),false);
  gate.state.receipt = {status:1};
  assert.equal(await gate.ready(),true);
  assert.equal(gate.state.resets,1);
  assert.equal(sent,1);
});

test("a consumed nonce or dropped broadcast resumes only from fresh pending state", async () => {
  const gate = fakeGate();
  await assert.rejects(gate.send(async()=>{throw Error("nonce already used");}),/nonce/);
  gate.state.latest = 8;
  assert.equal(await gate.ready(),true);
  assert.equal(gate.state.resets,1);
  const lost = fakeGate();
  await assert.rejects(lost.send(async()=>{throw Object.assign(Error("offline"),{code:"TIMEOUT"});}));
  assert.equal(await lost.ready(),false);
  lost.state.time=120001;
  lost.state.pending=8;
  assert.equal(await lost.ready(),false);
  lost.state.pending=7;
  assert.equal(await lost.ready(),true);
  assert.equal(lost.state.resets,1);
});

test("failed estimates release the queue, but a concurrent submission cannot start", async () => {
  const gate=fakeGate();
  const estimate=Object.assign(Error("request timed out"),{code:"TIMEOUT",action:"estimateGas"});
  await assert.rejects(gate.send(async()=>{throw estimate;}),/timed out/);
  assert.equal(await gate.ready(),true);
  let release;
  const pause = new Promise(resolve=>{release=resolve;});
  const first=gate.send(async()=>{await pause; return {nonce:7,hash:"fake",wait:async()=>({status:1})};});
  assert.equal(await gate.ready(),false);
  await assert.rejects(gate.send(async()=>assert.fail("concurrent submission")),/Awaiting/);
  release();
  await first;
  assert.equal(await gate.ready(),true);
});

test("only transient public reads receive one chain-checked retry", async () => {
  const block = {method:"eth_getBlockByNumber",id:1,params:["latest",false]};
  const receipt = {method:"eth_getTransactionReceipt",id:2};
  const backup = async calls=>{
    assert.deepEqual(calls.map(c=>c.method),["eth_getBlockByNumber","eth_chainId"]);
    return [{id:-1,result:"0x"+(763373).toString(16)},{id:1,result:{timestamp:"0x10"}}];
  };
  for (const response of [{result:null},{result:{timestamp:null}},{error:{code:-32005,message:"rate limit"}}]) {
    const reply=await withReadFallback(block,async()=>[{...response,id:1}],backup);
    assert.equal(reply[0].result.timestamp,"0x10");
  }
  const untouched = async()=>{throw Error("unexpected backup call");};
  assert.deepEqual(await withReadFallback(receipt,async()=>[{id:2,result:null}],untouched),[{id:2,result:null}]);
  await assert.rejects(withReadFallback(block,async()=>{throw Error("execution reverted");},untouched),/execution reverted/);
  await assert.rejects(withReadFallback(block,async()=>[],async()=>[
    {id:-1,result:"0x"+(763373).toString(16)},{id:1,result:null}
  ]),/Incomplete/);
  for (const method of ["eth_estimateGas","eth_getTransactionCount","eth_sendRawTransaction","eth_chainId"]) {
    const batch=[block,{method,id:3}];
    await assert.rejects(withReadFallback(batch,async()=>{throw Error("offline");},untouched),/offline/);
  }
});
