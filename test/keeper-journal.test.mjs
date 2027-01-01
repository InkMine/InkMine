import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {toQuantity} from "ethers";
import {initializeKeeperJournal,reserveKeeperNonce,bindKeeperHash,reconcileKeeperJournal} from "../scripts/keeper-journal.mjs";

const keeper="0x"+"11".repeat(20),to="0x"+"22".repeat(20);
const txHash="0x"+"ab".repeat(32),blockHash="0x"+"cd".repeat(32),anchor="0x"+"ef".repeat(32);
const baseline={chainId:57073,keeper,reviewed:true,nextNonce:7,block:90,hash:anchor};
const time=1800000000;
function fixture(t) {
  const base=mkdtempSync(join(tmpdir(),"inkmine-journal-"));
  t.after(()=>rmSync(base,{recursive:true,force:true,maxRetries:4,retryDelay:100}));
  const directory=join(base,"recovery");
  const cfg={nonce:7,pending:7,head:100,status:"0x1",anchor};
  const read=async(url,calls)=>calls.map(([method,p,tag])=>{
    if (cfg.offline) throw Error("offline");
    if (method==="eth_chainId") return "0xdef1";
    if (method==="eth_getBlockByNumber") {
      const height=p==="latest"?cfg.head:Number(p);
      return {number:toQuantity(height),timestamp:toQuantity(time),hash:height===90?cfg.anchor:
        height===98?blockHash:"0x"+"45".repeat(32),transactions:cfg.missing?[]:[txHash]};
    }
    if (method==="eth_getTransactionCount") {
      assert.equal(p,keeper);
      if (cfg.disagree && url.includes("ink-rpc.publicnode.com")) return "0x5";
      return toQuantity(Number(tag)===90?7:tag==="pending"?cfg.pending:cfg.nonce);
    }
    assert.equal(p,txHash);
    const common={from:keeper,to,blockNumber:"0x62",transactionIndex:"0x0",blockHash};
    if (method==="eth_getTransactionByHash") return {...common,hash:txHash,nonce:"0x7",value:"0x0",
      chainId:"0xdef1",...cfg.tx};
    if (method==="eth_getTransactionReceipt") return cfg.noReceipt?null:
      {...common,status:cfg.status,transactionHash:txHash,...cfg.receipt};
    throw Error("Unexpected RPC method");
  });
  const options={directory,keeper,read,now:()=>time};
  return {cfg,options,directory,init:(b=baseline)=>initializeKeeperJournal({...options,baseline:b}),
    reserve:()=>reserveKeeperNonce({...options,nonce:7,to}),
    bind:()=>bindKeeperHash({...options,nonce:7,txHash}),
    review:reviewedFailure=>reconcileKeeperJournal({...options,reviewedFailure})};
}

test("no automatic initialization, overwrite, unreviewed baseline or silent nonce adoption",async t=>{
  const f=fixture(t);
  assert.equal((await f.review()).receiptPending,true);
  for (const patch of [{reviewed:false},{nextNonce:8},{keeper:to},{hash:blockHash},{chainId:1}])
    await assert.rejects(f.init({...baseline,...patch}));
  f.cfg.pending=8;
  await assert.rejects(f.init());
  f.cfg.pending=7;
  await f.init();
  await assert.rejects(f.init());
  assert.equal((await f.review()).nextNonce,7);
  f.cfg.nonce=f.cfg.pending=8;
  assert.equal((await f.review()).receiptPending,true);
});

test("restart keeps unbound, queued or uncertain submissions held until both receipts agree",async t=>{
  const f=fixture(t);
  await f.init();
  f.reserve();
  assert.throws(f.reserve);
  const restarted=await import("../scripts/keeper-journal.mjs?restart");
  assert.equal((await restarted.reconcileKeeperJournal(f.options)).receiptPending,true);
  f.bind();
  assert.throws(f.bind);
  f.cfg.pending=8;
  f.cfg.noReceipt=true;
  assert.equal((await f.review()).receiptPending,true);
  f.cfg.nonce=8;
  assert.equal((await f.review()).receiptPending,true);
  f.cfg.noReceipt=false;
  const journal=await restarted.reconcileKeeperJournal(f.options);
  assert.deepEqual(journal,{chainId:57073,keeper,nextNonce:8,receiptPending:false,last:{to,txHash,nonce:7,status:1}});
  assert.deepEqual(await f.review(),journal);
  assert.throws(f.reserve);
  reserveKeeperNonce({...f.options,nonce:8,to});
  assert.equal((await f.review()).receiptPending,true);
});

test("failed receipt consumes a nonce only after hash-specific manual reconciliation",async t=>{
  const f=fixture(t);
  await f.init();f.reserve();f.bind();
  Object.assign(f.cfg,{nonce:8,pending:8,status:"0x0"});
  const failure=await f.review();
  assert.equal(failure.receiptPending,true);
  assert.match(failure.reason,/Failed receipt/);
  assert.equal((await f.review({txHash,blockHash:anchor})).receiptPending,true);
  const reviewed=await f.review({txHash,blockHash});
  assert.equal(reviewed.last.status,0);
  assert.equal(reviewed.nextNonce,8);
  assert.equal(reviewed.receiptPending,false);
});

test("offline, reorg, mismatched transaction, missing inclusion, shallow block or nonce drift preserve reservation",async t=>{
  const f=fixture(t);
  await f.init();f.reserve();f.bind();
  const path=join(f.directory,"keeper-state.json");
  const initial=readFileSync(path,"utf8");
  const confirmed={...f.cfg,nonce:8,pending:8};
  for (const change of [{offline:true},{anchor:blockHash},{disagree:true},{missing:true},{head:99},
    {tx:{from:to}},{tx:{to:keeper}},{tx:{nonce:"0x9"}},{tx:{value:"0x1"}},{tx:{chainId:"0x1"}},
    {receipt:{blockHash:anchor}},{receipt:{transactionIndex:"0x1"}},{status:"0x2"},{pending:9}]) {
    Object.assign(f.cfg,confirmed,change);
    assert.equal((await f.review()).receiptPending,true,JSON.stringify(change));
    assert.equal(readFileSync(path,"utf8"),initial);
    for(const k of Object.keys(change)) delete f.cfg[k];
  }
  Object.assign(f.cfg,confirmed);
  assert.equal((await f.review()).receiptPending,false);
});

test("interrupted or corrupted local checkpoint fails closed",async t=>{
  for(const file of ["keeper-next.json","keeper-state.json"]) {
    const f=fixture(t);
    await f.init();
    writeFileSync(join(f.directory,file),"{");
    assert.equal((await f.review()).receiptPending,true);
    assert.throws(f.reserve);
  }
});
