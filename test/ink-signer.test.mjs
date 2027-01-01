import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {AbiCoder,Interface,Transaction,Wallet,id,keccak256,toQuantity} from "ethers";
import {initializeKeeperJournal} from "../scripts/keeper-journal.mjs";
import {createInkSigner} from "../scripts/ink-signer.mjs";
import {createInkExecution} from "../scripts/ink-execution.mjs";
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
    const second=url.includes("ink-rpc.publicnode.com");
    if(method==="eth_chainId") return toQuantity(57073);
    if(method==="eth_getTransactionByHash" || method==="eth_getTransactionReceipt") {
      if(!cfg.included || p!==cfg.included) return null;
      const common={from:keeper,to:deployment.mine,blockNumber:"0x65",transactionIndex:"0x0",blockHash:id("confirmed")};
      return method==="eth_getTransactionByHash" ?
        {...common,hash:p,chainId:toQuantity(57073),value:"0x0",nonce:"0x7"} :
        {...common,transactionHash:p,status:cfg.failed?"0x0":"0x1"};
    }
    if(method==="eth_getBlockByNumber") {
      const block=p==="latest"?(cfg.height??100):Number(p);
      const baseFeePerGas=cfg.fee?cfg.fee({second,tag:p,block}):toQuantity(2000000n);
      if(block===101 && cfg.included) return {number:p,hash:id("confirmed"),transactions:[cfg.included]};
      if(block>100) return {baseFeePerGas,number:toQuantity(block),timestamp:toQuantity(node.timestamp+block-100),hash:id("head-"+block)};
      return {baseFeePerGas,number:toQuantity(block),timestamp:toQuantity(node.timestamp),
        hash:block===90?id("anchor"):second&&cfg.reorg&&cfg.simulations?id("changed"):node.hash};
    }
    if(method==="eth_getTransactionCount") return tag==="pending"?toQuantity(cfg.pending):
      cfg.included && (tag==="latest" || Number(tag)>=101)?"0x8":"0x7";
    if(method==="eth_getCode") return second&&cfg.wrongCode?"0x6001":"0x6000";
    assert.equal(method,"eth_call");
    assert.ok(tag==="0x64" || (cfg.height && tag===toQuantity(cfg.height)));
    if(p.from) {
      cfg.simulations++;
      assert.equal(p.from,keeper);
      assert.equal(p.value,"0x0");
      if(second&&cfg.revert) throw Error("Contract rejected simulation");
      return "0x";
    }
    const name=Object.keys(contract).find(k=>p.data===id(k+"()").slice(0,10));
    if(Number(tag)>100 && name==="upkeep") {
      const latest=[...node.upkeep];
      latest[0]+=BigInt(Number(tag)-100);
      if(cfg.queueChanged) latest[3]=false;
      return coder.encode(["uint256","uint64","uint64","bool","bool","bool"],latest);
    }
    const value=name==="owner"&&second&&cfg.wrongOwner?address(8):contract[name];
    if(name==="upkeep") return coder.encode(["uint256","uint64","uint64","bool","bool","bool"],value);
    if(name==="due") return coder.encode(["uint256","uint256"],value);
    return coder.encode([typeof value==="bigint"?"uint256":typeof value==="string"?"address":"bool"],[value]);
  });
  const base=mkdtempSync(join(tmpdir(),"ink-signer-test-"));
  t.after(()=>rmSync(base,{recursive:true,force:true,maxRetries:4,retryDelay:100}));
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

test("both pinned and latest base fees must fit the transaction cap including the full tip",async t=>{
  const f=setup(t,"resolve");
  await f.init();
  const before=f.state();
  let submitted=0;
  const host=createInkExecution(f.policy,{...f.options,approve:r=>r.approvalDigest,submit:()=>{submitted++;}});
  const limit=f.request.maxFeePerGas-f.request.maxPriorityFeePerGas;
  for(const which of [true,false])for(const p of ["latest","0x64"]) {
    f.cfg.fee=({second,tag})=>toQuantity(limit+(second===which&&tag===p?1n:0n));
    assert.deepEqual(await host.execute(f.request),{status:"hold",reason:"FEE_CAP"});
  }
  for(const bad of [undefined,null,"","0x00","0x","123","0x-1","0x1",1]) {
    f.cfg.fee=({second})=>second?bad:toQuantity(limit);
    assert.equal((await host.execute(f.request)).reason,"FEE_DATA");
  }
  assert.equal(f.cfg.simulations+f.cfg.called+submitted,0);
  assert.deepEqual(f.state(),before);
  f.cfg.fee=()=>toQuantity(limit);
  assert.equal((await createInkExecution(f.policy,f.options).execute(f.request)).status,"simulated");
});

test("a latest fee spike after both simulations leaves no reservation, signature or handoff",async t=>{
  const f=setup(t,"resolve");
  await f.init();
  const before=f.state();
  let submitted=0;
  f.cfg.fee=({tag,second})=>toQuantity(second&&tag==="latest"&&f.cfg.simulations>=4?2500001n:2000000n);
  const host=createInkExecution(f.policy,{...f.options,approve:r=>r.approvalDigest,submit:()=>{submitted++;}});
  assert.deepEqual(await host.execute(f.request),{status:"hold",reason:"FEE_CAP"});
  assert.equal(f.cfg.simulations,4);
  assert.equal(f.cfg.called+submitted,0);
  assert.deepEqual(f.state(),before);
});

test("a fee spike observed after signing cannot discard a signed checkpoint",async t=>{
  const f=setup(t);
  await f.init();
  let submitted=0;
  f.cfg.fee=()=>toQuantity(f.cfg.called?2500001n:2000000n);
  const host=createInkExecution(f.policy,{...f.options,approve:r=>r.approvalDigest,submit:()=>{submitted++;}});
  assert.equal((await host.execute(f.request)).reason,"HANDOFF_BLOCKED");
  assert.equal(submitted,0);
  assert.equal(f.cfg.called,1);
  const checkpoint=f.state();
  assert.ok(checkpoint.pending.txHash);
  assert.equal((await host.execute(f.request)).reason,"JOURNAL_UNRESOLVED");
  assert.deepEqual(f.state(),checkpoint);
});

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

test("execution defaults to simulation and accepts neither untrusted journal data nor purchase intents",async t=>{
  const f=setup(t);
  const executor=createInkExecution(f.policy,f.options);
  assert.equal((await executor.execute(f.request)).reason,"JOURNAL_UNRESOLVED");
  await f.init();
  const result=await executor.execute(f.request);
  assert.equal(result.status,"simulated");
  assert.equal(result.review.action,"processSettlement");
  const noJournal=structuredClone(f.request);
  delete noJournal.journal;
  assert.equal((await executor.execute(noJournal)).status,"simulated");
  let adapterCalls=0;
  const disabled=createInkExecution(f.policy,{...f.options,approve:()=>{adapterCalls++;}});
  assert.equal((await disabled.execute(f.request)).status,"simulated");
  const buy=f.request.observations.map(o=>({...o,upkeep:[BigInt(due),0n,0n,false,false,true],settling:false}));
  for(const patch of [{journal:{...f.request.journal,nextNonce:42}},{observations:buy},
    {action:"executeBuys"},{action:"setSwapBounds"},{data:"0x"},{to:address(8)},{approvalDigest:id("override")}])
    assert.equal((await executor.execute({...f.request,...patch})).status,"hold");
  assert.equal(f.cfg.called+adapterCalls,0);
  assert.equal(f.state().pending,null);
});

test("independent approval must exactly match a fresh dual simulation and the live nonce",async t=>{
  const f=setup(t);
  await f.init();
  let handoffs=0;
  const run=approve=>createInkExecution(f.policy,{...f.options,approve,submit:()=>{handoffs++;}}).execute(f.request);
  for (const returned of [false,true,null,id("other"),{approvalDigest:id("other")}])
    assert.equal((await run(()=>returned)).status,"declined");
  assert.equal((await run(()=>{throw Error("private diagnostic");})).reason,"APPROVAL_UNAVAILABLE");
  for (const key of ["wrongOwner","wrongCode","reorg","revert","pending"]) {
    const outcome=await run(review=>{
      f.cfg[key]=key==="pending"?8:true;
      return review.approvalDigest;
    });
    assert.equal(outcome.reason,"RECHECK_REJECTED");
    f.cfg[key]=key==="pending"?7:false;
  }
  const tooLate=await run(review=>{f.cfg.time+=11;return review.approvalDigest;});
  assert.equal(tooLate.status,"hold");
  assert.equal(f.cfg.called+handoffs,0);
  assert.equal(f.state().pending,null);
});

test("six maintenance methods hand off once only after reservation, exact review and post-sign checks",async t=>{
  for(const action of ["processSettlement","voidRound","voidJackpotDraw","autoRun","resolve","resolveJackpot"]) {
    const f=setup(t,action);
    await f.init();
    let approved,count=0;
    const adapter=createInkExecution(f.policy,{...f.options,
      approve:async review=>{
        assert.equal(f.cfg.simulations,2);
        assert.equal(review.action,action);
        assert.ok(Object.isFrozen(review) && Object.isFrozen(review.args));
        assert.equal((await adapter.execute(f.request)).reason,"BUSY");
        assert.equal((await adapter.reconcile()).receiptPending,true);
        approved=review;
        return review.approvalDigest;
      },
      submit:async(raw,{txHash,review})=>{
        count++;
        const tx=Transaction.from(raw);
        assert.equal(f.cfg.simulations,6);
        assert.equal(tx.hash,txHash);
        assert.equal(tx.unsignedHash,approved.unsignedHash);
        assert.deepEqual(review,approved);
        assert.deepEqual(f.state().pending,{to:tx.to,txHash});
        assert.ok(!JSON.stringify(f.state()).includes(raw));
        return txHash;
      }});
    const result=await adapter.execute(f.request);
    assert.deepEqual(result,{status:"pending",txHash:f.state().pending.txHash});
    assert.equal((await adapter.execute(f.request)).reason,"JOURNAL_UNRESOLVED");
    assert.equal(f.cfg.called,1);
    assert.equal(count,1);
  }
});

test("failures before and during handoff freeze the durable reservation without leaking adapter output",async t=>{
  for(const failure of ["adapter","nonce","reorg","throw","timeout","wrong","absent"]) {
    const f=setup(t);
    await f.init();
    let count=0;
    const options={...f.options,approve:r=>r.approvalDigest,
      signTransaction:async(tx,review)=>{
        if(failure==="adapter") throw Error("private diagnostic");
        const bytes=await f.options.signTransaction(tx,review);
        if(failure==="nonce") f.cfg.pending=8;
        if(failure==="reorg") f.cfg.reorg=true;
        return bytes;
      },
      submit:(raw,meta)=>{
        count++;
        if(failure==="throw") throw Error(raw);
        if(failure==="timeout") {f.cfg.time+=20;return meta.txHash;}
        if(failure==="wrong") return id("wrong transaction");
      }};
    const result=await createInkExecution(f.policy,options).execute(f.request);
    assert.equal(result.status,"hold",failure);
    const {pending}=f.state();
    assert.ok(pending);
    assert.equal(pending.txHash===null,failure==="adapter");
    assert.deepEqual(Object.keys(pending).sort(),["to","txHash"]);
    assert.doesNotMatch(JSON.stringify([result,f.state()]),/private diagnostic|0x[0-9a-f]{130}/);
    const restarted=createInkExecution(f.policy,options);
    assert.equal((await restarted.reconcile()).receiptPending,true);
    assert.equal((await restarted.execute(f.request)).reason,"JOURNAL_UNRESOLVED");
    assert.equal(count,["adapter","nonce","reorg"].includes(failure)?0:1);
    assert.equal(f.cfg.called,failure==="adapter"?0:1);
  }
});

test("restart reconciles inclusion and sufficient depth, retaining a failed receipt for independent review",async t=>{
  for(const failed of [false,true]) {
    const f=setup(t);
    await f.init();
    const execution=createInkExecution(f.policy,{...f.options,approve:r=>r.approvalDigest,
      submit:raw=>keccak256(raw)});
    const submitted=await execution.execute(f.request);
    assert.equal(submitted.status,"pending");
    const restarted=createInkExecution(f.policy,f.options);
    assert.equal((await restarted.reconcile()).receiptPending,true);
    Object.assign(f.cfg,{included:submitted.txHash,failed,pending:8,height:102});
    assert.equal((await restarted.reconcile()).receiptPending,true);
    f.cfg.height=103;
    const final=await restarted.reconcile();
    assert.equal(final.receiptPending,failed);
    if(failed) {
      assert.equal(final.txHash,submitted.txHash);
      assert.equal(f.state().nextNonce,7);
      assert.equal(f.state().pending.txHash,submitted.txHash);
    } else {
      assert.equal(final.nextNonce,8);
      assert.equal(final.last.txHash,submitted.txHash);
      assert.equal(f.state().pending,null);
    }
    assert.equal(f.cfg.called,1);
  }
});

test("a newer common head vetoes changed work and cannot replace the originally approved transaction",async t=>{
  for(const changed of [false,true]) {
    const f=setup(t);
    await f.init();
    let approved,count=0;
    const execution=createInkExecution(f.policy,{...f.options,approve:r=>{
      approved=r;
      return r.approvalDigest;
    },signTransaction:async(tx,review)=>{
      const bytes=await f.options.signTransaction(tx,review);
      f.cfg.height=101;
      f.cfg.time++;
      f.cfg.queueChanged=changed;
      return bytes;
    },submit:(raw,{review})=>{
      count++;
      assert.equal(review.block,100);
      assert.equal(review.approvalDigest,approved.approvalDigest);
      assert.equal(Transaction.from(raw).unsignedHash,approved.unsignedHash);
      return keccak256(raw);
    }});
    const result=await execution.execute(f.request);
    assert.equal(result.status,changed?"hold":"pending");
    if(changed) assert.equal(result.reason,"HANDOFF_BLOCKED");
    assert.equal(count,changed?0:1);
    assert.equal(f.cfg.called,1);
    assert.ok(f.state().pending.txHash);
  }
});
