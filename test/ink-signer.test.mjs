import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {AbiCoder,Interface,Transaction,Wallet,id,keccak256,toQuantity} from "ethers";
import {initializeKeeperJournal} from "../scripts/keeper-journal.mjs";
import {createInkSigner} from "../scripts/ink-signer.mjs";
import {beaconTime} from "../frontend/quicknet.mjs";

const address=n=>"0x"+String(n).repeat(40);
const beacon=40000000;
const due=beaconTime(beacon);
const proof="0x"+"11".repeat(48);
const coder=AbiCoder.defaultAbiCoder();
const abi=new Interface(["function processSettlement()","function run(uint256,uint256)","function voidRound()",
  "function voidJackpotDraw()","function resolve(bytes)","function resolveJackpot(bytes)"]);

function setup(t,action="processSettlement") {
  // Test-only disposable EOA. Mock RPC never sends a transaction.
  const wallet=Wallet.createRandom();
  const keeper=wallet.address;
  const deployment={chainId:57073,keeper,mine:address(1),adapter:address(2),gem:address(3),vault:address(4),
    autoMiner:address(5),hashes:Object.fromEntries(["mine","adapter","gem","vault","autoMiner"].map(k=>[k,keccak256("0x6000")]))};
  const policy={deployment,owner:address(6),feeRecipient:address(7),maxFeePerGas:4000000n,maxPriorityFeePerGas:1000000n,
    maxGasLimit:5000000n,maxExecutionFeeWei:10000000000000n};
  const expires=action.startsWith("void"),draw=["resolveJackpot","voidJackpotDraw"].includes(action);
  const auto=action==="autoRun",settling=action==="processSettlement";
  const cfg={time:due+(expires?257:0),pending:7,called:0,simulations:0};
  const now=()=>cfg.time;
  const node={chainId:57073,block:100,hash:id("head"),timestamp:now(),mine:deployment.mine,
    keeper,adapter:deployment.adapter,autoMiner:deployment.autoMiner,owner:policy.owner,fees:policy.feeRecipient,
    roundId:41n,epoch:7n,paused:false,retired:false,revealTimeout:256n,windowId:auto?42n:41n,endBlock:102n,
    closesAt:BigInt(due+(auto?20:-9)),drawClosesAt:BigInt(due-9),
    autoDue:auto?[42n,BigInt(due+20)]:[0n,0n],settling,refunding:false,pinnedNonce:7,latestNonce:7,pendingNonce:7,
    receiptPending:false,upkeep:[BigInt(now()),draw||auto?0n:BigInt(beacon),draw?BigInt(beacon):0n,settling,false,false]};
  const journal={chainId:57073,keeper,nextNonce:7,receiptPending:false,last:null};
  const request={observations:[structuredClone(node),structuredClone(node)],journal,gasLimit:1000000n,maxFeePerGas:3000000n,
    maxPriorityFeePerGas:500000n,validUntil:now()+15};
  if(action.startsWith("resolve")) request.proof={beacon,signature:proof};
  const contract={
    keeper,owner:node.owner,protocolFeeRecipient:node.fees,autoMiner:deployment.autoMiner,swapAdapter:deployment.adapter,
    prizeVault:deployment.vault,gameToken:deployment.gem,mine:node.mine,revealTimeout:256n,roundId:node.roundId,
    jackpotFillEpoch:node.epoch,settling,refunding:false,paused:false,retired:false,upkeep:node.upkeep,due:node.autoDue
  };
  const read=async(url,calls)=>calls.map(([method,p,tag])=>{
    const second=url.includes("qnd");
    if(method==="eth_chainId") return toQuantity(57073);
    if(method==="eth_getBlockByNumber") {
      const block=p==="latest"?100:Number(p);
      return {number:toQuantity(block),timestamp:toQuantity(node.timestamp),
        hash:block===90?id("anchor"):second&&cfg.reorg&&cfg.simulations?id("changed"):node.hash};
    }
    if(method==="eth_getTransactionCount") return tag==="pending"?toQuantity(cfg.pending):"0x7";
    if(method==="eth_getCode") return second&&cfg.wrongCode?"0x6001":"0x6000";
    assert.equal(method,"eth_call");
    assert.equal(tag,"0x64");
    if(p.from) {
      cfg.simulations++;
      assert.equal(p.from,keeper);
      assert.equal(p.value,"0x0");
      if(second&&cfg.revert) throw Error("Contract rejected simulation");
      return "0x";
    }
    const name=Object.keys(contract).find(k=>p.data===id(k+"()").slice(0,10));
    const value=name==="owner"&&second&&cfg.wrongOwner?address(8):contract[name];
    if(name==="upkeep") return coder.encode(["uint256","uint64","uint64","bool","bool","bool"],value);
    if(name==="due") return coder.encode(["uint256","uint256"],value);
    return coder.encode([typeof value==="bigint"?"uint256":typeof value==="string"?"address":"bool"],[value]);
  });
  const base=mkdtempSync(join(tmpdir(),"ink-signer-test-"));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const directory=join(base,"journal");
  const init=()=>initializeKeeperJournal({directory,keeper,read,now,
    baseline:{chainId:57073,keeper,nextNonce:7,reviewed:true,block:90,hash:id("anchor")}});
  const state=()=>JSON.parse(readFileSync(join(directory,"keeper-state.json"),"utf8")).state;
  const options={directory,read,now,signTransaction:async tx=>{
    cfg.called++;
    assert.ok(Object.isFrozen(tx));
    return wallet.signTransaction(tx);
  }};
  return {cfg,policy,request,wallet,options,init,state};
}

test("all allowed methods are constrained, simulated on two RPCs and bound in the journal",async t=>{
  for(const action of ["processSettlement","voidRound","voidJackpotDraw","autoRun","resolve","resolveJackpot"]) {
    const f=setup(t,action);
    await f.init();
    const signer=createInkSigner(f.policy,f.options);
    const approved=await signer.simulate(f.request);
    assert.equal(f.cfg.simulations,2);
    assert.equal(f.cfg.called,0);
    assert.equal(approved.action,action);
    const signed=await signer.sign(f.request,approved.approvalDigest);
    assert.equal(f.cfg.called,1);
    assert.equal(signed.broadcast,false);
    assert.equal(f.state().pending.txHash,signed.txHash);
    const raw=signed.takeSignedTransaction();
    assert.ok(!JSON.stringify(signed).includes(raw));
    assert.throws(()=>signed.takeSignedTransaction(),/Already/);
    const decoded=Transaction.from(raw);
    assert.equal(decoded.from,f.wallet.address);
    assert.equal(decoded.hash,signed.txHash);
    assert.equal(decoded.type,2);
    assert.equal(decoded.chainId,57073n);
    assert.equal(decoded.nonce,7);
    assert.equal(decoded.value,0n);
    assert.equal(decoded.to,action==="autoRun"?address(5):address(1));
    assert.equal(decoded.data,action==="autoRun"?abi.encodeFunctionData("run",[42,3]):
      abi.encodeFunctionData(action,action.startsWith("resolve")?[proof]:[]));
    await assert.rejects(signer.sign(f.request,approved.approvalDigest),/simulation/);
    await assert.rejects(signer.simulate(f.request),/checkpoint/);
  }
});

test("preview cannot sign, accept arbitrary calls or broaden operator limits",async t=>{
  const f=setup(t);
  const signer=createInkSigner(f.policy,{read:f.options.read,now:f.options.now});
  const preview=signer.preview(f.request);
  assert.equal(preview.method,"processSettlement");
  assert.equal(preview.valueWei,"0");
  await assert.rejects(signer.sign(f.request,preview.approvalDigest),/External adapter/);
  for(const patch of [{data:"0x"},{to:address(1)},{action:"executeBuys"},{value:1n},{gasLimit:21000n},
    {gasLimit:5000001n},{gasLimit:4000000n},{maxPriorityFeePerGas:1000001n},{maxFeePerGas:4000001n},
    {maxPriorityFeePerGas:5n,maxFeePerGas:1n},{maxFeePerGas:0n},{maxFeePerGas:1},
    {validUntil:f.cfg.time+5},{validUntil:f.cfg.time+31},{journal:{...f.request.journal,receiptPending:true}}]) {
    assert.throws(()=>signer.preview({...f.request,...patch}));
  }
  for(const patch of [{chainId:1},{owner:address(8)},{fees:address(6)},{keeper:address(9)},{mine:address(8)},
    {autoMiner:address(9)},{pinnedNonce:8},{latestNonce:9},{receiptPending:true},{retired:true},
    {windowId:42n},{revealTimeout:120n},{settling:false}]) {
    const observations=f.request.observations.map(o=>({...o,...patch}));
    assert.throws(()=>signer.preview({...f.request,observations}));
  }
  for(const patch of [{owner:f.wallet.address},{maxGasLimit:-1n},{maxFeePerGas:1n},{maxExecutionFeeWei:0n},
    {deployment:{...f.policy.deployment,chainId:1}}]) assert.throws(()=>createInkSigner({...f.policy,...patch}));
  const idle=f.request.observations.map(o=>({...o,upkeep:[BigInt(due),0n,0n,false,false,true],settling:false,autoDue:[0n,0n]}));
  assert.throws(()=>signer.preview({...f.request,observations:idle}),/Unsupported/);
  const auto=setup(t,"autoRun");
  assert.throws(()=>createInkSigner(auto.policy,auto.options).preview({...auto.request,
    validUntil:auto.cfg.time+22}),/window/);
});

test("proof actions require exact due beacon and matching dual-node simulations",async t=>{
  const f=setup(t,"resolve");
  await f.init();
  const signer=createInkSigner(f.policy,f.options);
  assert.throws(()=>signer.preview(f.request),/simulation/);
  for(const bad of [{beacon:beacon+1,signature:proof},{beacon,signature:"0x01"},
    {beacon,signature:"0x"+"00".repeat(48)},{beacon,signature:proof,data:"0x"}]) {
    await assert.rejects(signer.simulate({...f.request,proof:bad}));
  }
  for(const field of ["wrongOwner","wrongCode","reorg","revert"]) {
    f.cfg[field]=true;
    await assert.rejects(signer.simulate(f.request));
    f.cfg[field]=false;
  }
  f.cfg.pending=8;
  await assert.rejects(signer.simulate(f.request),/checkpoint/);
  assert.equal(f.cfg.called,0);
  assert.equal(f.state().pending,null);
});

test("approval is specific to one successful simulation, tx and local deadline",async t=>{
  const f=setup(t);
  await f.init();
  const signer=createInkSigner(f.policy,f.options);
  const preview=signer.preview(f.request);
  await assert.rejects(signer.sign(f.request,preview.approvalDigest),/simulation/);
  await signer.simulate(f.request);
  await assert.rejects(signer.sign(f.request,id("other")),/approval/);
  await assert.rejects(signer.sign({...f.request,gasLimit:900000n},preview.approvalDigest),/approval/);
  f.cfg.time+=10;
  await assert.rejects(signer.sign(f.request,preview.approvalDigest),/deadline/);
  assert.equal(f.cfg.called,0);
  assert.equal(f.state().pending,null);
});

test("wrong signer, noncanonical results, changed fields or adapter failure leave an unbound reservation",async t=>{
  for(const patch of ["wrongSigner","malformed","error",{chainId:1},{to:address(8)},{nonce:8},{value:1n},
    {gasLimit:2000000n},{maxFeePerGas:4000000n},{maxPriorityFeePerGas:600000n},
    {data:abi.encodeFunctionData("voidRound")},{accessList:[{address:address(1),storageKeys:[]}]}]) {
    const f=setup(t);
    await f.init();
    const signer=createInkSigner(f.policy,{...f.options,signTransaction:async tx=>{
      assert.deepEqual(f.state().pending,{to:address(1),txHash:null});
      if(patch==="wrongSigner") return Wallet.createRandom().signTransaction(tx);
      if(patch==="malformed") return "0x01020304";
      if(patch==="error") throw Error("adapter detail");
      return f.wallet.signTransaction({...tx,...patch});
    }});
    const preview=await signer.simulate(f.request);
    await assert.rejects(signer.sign(f.request,preview.approvalDigest),/Unverified signer result/);
    assert.deepEqual(f.state().pending,{to:address(1),txHash:null});
    await assert.rejects(signer.simulate(f.request),/checkpoint/);
  }
});

test("late signatures stay bound and signed bytes cannot be handed off after local expiry",async t=>{
  for(const delay of [false,true]) {
    const f=setup(t);
    await f.init();
    const signer=createInkSigner(f.policy,{...f.options,signTransaction:async tx=>{
      if(delay) f.cfg.time+=15;
      return f.wallet.signTransaction(tx);
    }});
    const preview=await signer.simulate(f.request);
    const result=signer.sign(f.request,preview.approvalDigest);
    if(delay) await assert.rejects(result,/expired/);
    else {
      const approved=await result;
      f.cfg.time+=15;
      assert.throws(()=>approved.takeSignedTransaction(),/expired/);
    }
    assert.match(f.state().pending.txHash,/^0x[0-9a-f]{64}$/);
  }
});
