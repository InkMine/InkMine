import test from "node:test";
import {withReadFallback} from "../scripts/testnet-rpc.mjs";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {AbiCoder,ZeroAddress} from "ethers";
import {inspectDraft,hookPreviewConfig,sizes,rpc} from "../scripts/check-ink.mjs";

const draft=JSON.parse(readFileSync(new URL("../config/gem-draft.json",import.meta.url)));
test("unconfirmed allocation and production identities remain explicit blockers",()=>{
  const report=inspectDraft(draft);
  assert.equal(report.missing.length,6);
  assert.equal(report.steadyFeePercent,4);
  assert.deepEqual(report.hookPercent,{autoBurn:"0.5001",deepenLps:"1.5000",hookToCreator:"0.9999"});
  assert.throws(()=>inspectDraft(draft,1001),/pool limit/);
  assert.throws(()=>inspectDraft({...draft,miningReserve:"900001"}),/pool limit/);
  assert.throws(()=>inspectDraft({...draft,hookTaxBps:301}),/Fee policy/);
  assert.throws(()=>inspectDraft({...draft,splitBps:{...draft.splitBps,autoBurn:1666}}),/Fee policy/);
});

test("release roles cannot reuse test credentials or the keeper",()=>{
  for (const field of ["launcher","owner","feeRecipient","keeper"]) {
    for (const addr of [ZeroAddress,"0x3FDD1b1592C50d998a19d881195efe795c631ecb"]) {
      assert.throws(()=>inspectDraft({...draft,[field]:addr}),/forbidden/);
    }
  }
  const addr="0x"+"1".repeat(40);
  assert.throws(()=>inspectDraft({...draft,keeper:addr,owner:addr}),/separate keeper/);
});

test("preview uses exactly the three selected Hookit destinations and no plugins",()=>{
  const [config]=AbiCoder.defaultAbiCoder().decode(["tuple(uint16,uint256,uint256,tuple(uint32,uint16,bytes)[])"],hookPreviewConfig(draft));
  const [version,modules,vest,plugins]=config;
  assert.equal(version,1n);
  assert.equal(vest,0n);
  assert.equal(plugins.length,0);
  let remaining=modules;
  for (const [offset,expected] of [[7n,300n],[55n,3333n],[113n,1667n],[129n,5000n]]) {
    assert.equal((modules>>offset)&65535n,expected);
    remaining &= ~(65535n<<offset);
  }
  assert.equal(remaining,(1n<<4n)|(1n<<111n)|(1n<<112n));
});

test("deployment byte limits include constructor arguments",()=>{
  const artifact=(a,b)=>({deployedBytecode:{object:"0x"+"00".repeat(a)},bytecode:{object:"0x"+"00".repeat(b)}});
  assert.equal(sizes(artifact(24552,35230)).runtimeRemaining,24);
  assert.throws(()=>sizes(artifact(24577,35000)),/limits/);
  assert.throws(()=>sizes(artifact(24000,49152-352+1)),/limits/);
});

test("preflight refuses non-read RPC methods before opening a connection",async()=>{
  await assert.rejects(rpc("https://example.invalid",[["eth_sendRawTransaction","0x"]]),/Read-only/);
  await assert.rejects(rpc("https://example.invalid",[["eth_sign"]]),/Read-only/);
});

test("Sepolia failover is bounded to chain-checked public reads",async()=>{
  const primary=async()=>{throw Error("offline")};
  const read={method:"eth_call",id:4};
  const backup=async batch=>batch.map(c=>({id:c.id,result:c.id===-1?"0x"+(763373).toString(16):"0x1234"})).reverse();
  assert.deepEqual(await withReadFallback(read,primary,backup),[{id:4,result:"0x1234"}]);
  await assert.rejects(withReadFallback(read,primary,async()=>[{id:-1,result:"0xdef1"}]),/fallback chain/);
  for(const method of ["eth_chainId","eth_sendRawTransaction","eth_estimateGas","eth_getTransactionCount"]){
    await assert.rejects(withReadFallback([read,{id:5,method}],primary,backup),/offline/);
  }
  const reverted=[{id:4,error:{code:3,message:"reverted"}}];
  assert.equal(await withReadFallback(read,async()=>reverted,backup),reverted);
});
