// Local recovery checkpoint for a single Keeper. All network methods are reads.
import {closeSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,renameSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {isDeepStrictEqual as same} from "node:util";
import {getAddress,id,isHexString,toQuantity,ZeroAddress,ZeroHash} from "ethers";
import {readWithRetry,rpc} from "./check-ink.mjs";
import {openInkReadView} from "./ink-quotes.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const ensure=(ok,reason)=>{ if(!ok) throw Error(reason); };
const integer=n=>Number.isSafeInteger(n) && n>=0;
const hash=h=>isHexString(h,32) && h!==ZeroHash;
const addr=a=>{const v=getAddress(a);ensure(v!==ZeroAddress,"Zero address");return v;};
const numeric=n=>{
  ensure(typeof n==="string" && /^0x(0|[1-9a-f][0-9a-f]*)$/i.test(n) && integer(Number(n)),"Bad RPC quantity");
  return Number(n);
};
const file=dir=>join(dir,"keeper-state.json");
const stage=dir=>join(dir,"keeper-next.json");
const checkDir=dir=>ensure(lstatSync(dir).isDirectory(),"Expected a local keeper directory");
const unlocked=dir=>ensure(!lstatSync(stage(dir),{throwIfNoEntry:false}),"Incomplete checkpoint write");
const digest=state=>id(JSON.stringify(state));
const validate=(s,keeper)=>{
  ensure(s?.version===1 && s.chainId===57073 && s.keeper===addr(keeper) && integer(s.nextNonce) &&
    integer(s.block) && s.block>0 && hash(s.hash),"Invalid keeper checkpoint");
  ensure(s.pending===null || (s.pending?.to===addr(s.pending.to) &&
    (s.pending.txHash===null || hash(s.pending.txHash))),"Invalid pending checkpoint");
  return s;
};

function load(directory,keeper) {
  checkDir(directory);
  unlocked(directory);
  const meta=lstatSync(file(directory));
  ensure(meta.isFile() && meta.size<=4096,"Unexpected checkpoint file");
  const {state,checksum}=JSON.parse(readFileSync(file(directory),"utf8"));
  ensure(checksum===digest(state),"Checkpoint checksum mismatch");
  return validate(state,keeper);
}

// Single writer. An interrupted write leaves a visible marker and blocks restart.
// Never discard an uncertain previous write or overwrite a concurrent reservation.
function save(directory,before,state) {
  validate(state,state.keeper);
  checkDir(directory);
  const fd=openSync(stage(directory),"wx",0o600);
  try {
    const current=before ? JSON.parse(readFileSync(file(directory),"utf8")) : null;
    ensure(before ? current.checksum===digest(before) && same(current.state,before) :
      !lstatSync(file(directory),{throwIfNoEntry:false}),"Concurrent checkpoint change");
    writeFileSync(fd,JSON.stringify({state,checksum:digest(state)})+"\n");
    fsyncSync(fd);
  } finally { closeSync(fd); }
  renameSync(stage(directory),file(directory));
  if (process.platform!=="win32") {
    const folder=openSync(directory,"r");
    try {fsyncSync(folder);} finally {closeSync(folder);}
  }
}

async function onBoth(read,calls,normalize) {
  const [a,b]=await Promise.all([net.rpcUrl,net.rpcUrlSecondary].map(async url=>
    normalize(await readWithRetry(read,url,calls))));
  ensure(same(a,b),"RPC disagreement");
  return a;
}

async function checkpoint(view,read,s) {
  ensure(s.block<=view.head.block,"Future checkpoint");
  const tag=toQuantity(s.block);
  await onBoth(read,[["eth_getBlockByNumber",tag,false],["eth_getTransactionCount",s.keeper,tag]],([block,n])=>{
    ensure(numeric(block.number)===s.block && block.hash===s.hash && numeric(n)===s.nextNonce,
      "Checkpoint block or nonce changed");
    return true;
  });
}
async function verifyNonces(view,s) {
  const counts=await Promise.all(view.nodes.map(node=>node.nonces(s.keeper)));
  ensure(counts.every(row=>row.length===3 && row.every(v=>numeric(v)===s.nextNonce)),"Unreconciled keeper nonce");
  await view.confirm();
}

// The operator supplies an independently reviewed baseline, never learned from a pending count.
export async function initializeKeeperJournal({directory,keeper,baseline,read=rpc,now}) {
  ensure(baseline?.chainId===57073 && baseline.keeper===addr(keeper) && baseline.reviewed===true,
    "Explicitly reviewed baseline required");
  const state=validate({version:1,chainId:57073,keeper:baseline.keeper,nextNonce:baseline.nextNonce,
    block:baseline.block,hash:baseline.hash,pending:null,last:null},keeper);
  const view=await openInkReadView({read,now});
  await checkpoint(view,read,state);
  await verifyNonces(view,state);
  mkdirSync(directory,{mode:0o700});
  save(directory,null,state);
}

// Reserve before any external signer is used. Persist the exact public hash before any submission.
export function reserveKeeperNonce({directory,keeper,nonce,to}) {
  const s=load(directory,keeper);
  ensure(!s.pending && nonce===s.nextNonce && addr(to)!==s.keeper,"Keeper busy or wrong nonce");
  save(directory,s,{...s,pending:{to:addr(to),txHash:null}});
}

export function bindKeeperHash({directory,keeper,nonce,txHash}) {
  const s=load(directory,keeper);
  ensure(s.pending?.txHash===null && s.nextNonce===nonce && hash(txHash),"No matching unbound reservation");
  save(directory,s,{...s,pending:{...s.pending,txHash}});
}

async function receipt(view,read,s) {
  const {txHash,to}=s.pending;
  ensure(txHash,"Unbound keeper reservation");
  const record=await onBoth(read,[["eth_getTransactionByHash",txHash],["eth_getTransactionReceipt",txHash]],([tx,r])=>{
    ensure(tx && r && tx.hash===txHash && r.transactionHash===txHash && numeric(tx.chainId)===57073 &&
      numeric(tx.nonce)===s.nextNonce && numeric(tx.value)===0 && addr(tx.from)===s.keeper &&
      addr(r.from)===s.keeper && addr(tx.to)===to && addr(r.to)===to,"Wrong transaction or receipt");
    ensure(hash(tx.blockHash) && tx.blockHash===r.blockHash && tx.blockNumber===r.blockNumber &&
      tx.transactionIndex===r.transactionIndex && ["0x0","0x1"].includes(r.status),"Invalid inclusion");
    return {block:numeric(r.blockNumber),hash:r.blockHash,index:numeric(r.transactionIndex),status:numeric(r.status)};
  });
  ensure(record.block>s.block && view.head.block-record.block>=2,"Insufficient inclusion depth");
  await onBoth(read,[["eth_getBlockByNumber",toQuantity(record.block),false]],([block])=>{
    ensure(numeric(block.number)===record.block && block.hash===record.hash &&
      block.transactions?.[record.index]===txHash,"Receipt missing from canonical block");
    return true;
  });
  return record;
}

export async function reconcileKeeperJournal({directory,keeper,read=rpc,now,reviewedFailure}) {
  try {
    const s=load(directory,keeper);
    const view=await openInkReadView({read,now});
    await checkpoint(view,read,s);
    let next=s;
    if (s.pending) {
      const r=await receipt(view,read,s);
      if (!r.status && !(reviewedFailure?.txHash===s.pending.txHash && reviewedFailure.blockHash===r.hash))
        return {receiptPending:true,reason:"Failed receipt requires operator review",txHash:s.pending.txHash,blockHash:r.hash};
      next={...s,block:r.block,hash:r.hash,nextNonce:s.nextNonce+1,pending:null,
        last:{...s.pending,nonce:s.nextNonce,status:r.status}};
      await checkpoint(view,read,next);
    }
    await verifyNonces(view,next);
    if (next!==s) save(directory,s,next);
    ensure(same(load(directory,keeper),next),"Checkpoint changed during reconciliation");
    return {chainId:57073,keeper:next.keeper,nextNonce:next.nextNonce,receiptPending:false,last:next.last};
  } catch {
    // No timeout-based reset. Never infer a successful receipt from the nonce alone.
    return {receiptPending:true,reason:"Verify the local checkpoint, both RPCs, nonce and receipt before resuming"};
  }
}
