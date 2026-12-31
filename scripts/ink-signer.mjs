// The separate simulation step uses two public RPCs. Approval and signing have
// no network dependency. No wallet, secret loader, transaction transport or CLI.
import {readFileSync} from "node:fs";
import {Interface,Transaction,ZeroAddress,getAddress,id,isHexString,keccak256,toQuantity} from "ethers";
import {inspectDraft,readWithRetry,rpc} from "./check-ink.mjs";
import {publicDeployment} from "./ink-upkeep.mjs";
import {rehearseKeeper} from "./keeper-rehearsal.mjs";
import {reserveKeeperNonce,bindKeeperHash,reconcileKeeperJournal} from "./keeper-journal.mjs";
import {beaconTime} from "../frontend/quicknet.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const draft=JSON.parse(readFileSync(new URL("../config/gem-draft.json",import.meta.url)));
const abi=new Interface(["function resolve(bytes proof)","function resolveJackpot(bytes proof)","function processSettlement()","function voidRound()",
  "function voidJackpotDraw()","function run(uint256 expected,uint256 limit)"]);
const ensure=(ok,reason)=>{ if (!ok) throw Error(reason); };
const integer=n=>Number.isSafeInteger(n) && n>=0;
const uint=(n,bits=256)=>typeof n==="bigint" && n>=0n && n<(1n<<BigInt(bits));
const positive=(n,bits)=>uint(n,bits) && n>0n;
const fields=(object,names)=>object && Object.keys(object).length===names.length &&
  names.every(k=>Object.hasOwn(object,k));
const caps=["maxFeePerGas","maxPriorityFeePerGas","maxGasLimit","maxExecutionFeeWei"];

function validatePolicy(input) {
  ensure(fields(input,["deployment","owner","feeRecipient",...caps]),"Expected reviewed Keeper policy");
  const d=publicDeployment(input.deployment);
  const owner=getAddress(input.owner),feeRecipient=getAddress(input.feeRecipient);
  // Reuse the project's rejection of known test-only and conflicting roles.
  inspectDraft({...draft,owner,feeRecipient,keeper:d.keeper});
  ensure(new Set([owner,feeRecipient,d.keeper,d.mine,d.autoMiner,d.gem,d.vault,d.adapter,ZeroAddress]).size===9,
    "Distinct governance, fee, Keeper and contract addresses required");
  ensure(positive(input.maxGasLimit,64) && positive(input.maxFeePerGas) &&
    uint(input.maxPriorityFeePerGas) && input.maxPriorityFeePerGas<=input.maxFeePerGas &&
    positive(input.maxExecutionFeeWei),"Invalid Keeper fee limits");
  return {...input,deployment:d,owner,feeRecipient};
}

function allowedCall(n,decision,d,expires,proof) {
  const {action}=decision;
  const [at,round,draw,processing]=n.upkeep;
  ensure(n.retired===false && n.revealTimeout===256n && uint(n.roundId) && uint(n.epoch) &&
    typeof n.refunding==="boolean" && typeof n.settling==="boolean" &&
    !(n.settling && n.refunding) && processing===(n.settling || n.refunding),"Unexpected queue state");
  if (round) ensure(n.roundId>0n && n.windowId===n.roundId && uint(n.closesAt,64) &&
    n.closesAt>=1692803367n && (n.closesAt-1692803367n)/3n+4n===round,"Round beacon mismatch");
  if (draw) ensure(uint(n.drawClosesAt,64) && n.drawClosesAt>=1692803367n &&
    (n.drawClosesAt-1692803367n)/3n+4n===draw,"Draw beacon mismatch");
  if (proof) {
    ensure(["resolve","resolveJackpot"].includes(action) && decision.beacon===proof.beacon &&
      expires<=decision.expiresAt,"Proof not due for this action or too close to timeout");
    return {to:d.mine,method:action,args:[proof.signature]};
  }
  if (action==="processSettlement" && processing) return {to:d.mine,method:action,args:[]};
  if (action==="voidRound" || action==="voidJackpotDraw") {
    const beacon=action==="voidRound"?round:draw;
    ensure(beacon>0n && n.timestamp>beaconTime(beacon)+256 && decision.beacon===Number(beacon),
      "Timeout not reached");
    return {to:d.mine,method:action,args:[]};
  }
  if (action==="autoRun") {
    const [window,deadline]=n.autoDue;
    ensure(!n.paused && !processing && window===n.windowId && deadline===n.closesAt &&
      window===BigInt(decision.id) && decision.limit===3 && deadline>at && BigInt(expires)<=deadline &&
      (!round || (uint(n.endBlock) && n.endBlock>BigInt(n.block))),"Unsafe AutoMiner window");
    return {to:d.autoMiner,method:"run",args:[String(window),"3"]};
  }
  throw Error("Unsupported or unverified Keeper action");
}

function build(policy,request,now) {
  const names=["observations","journal","gasLimit","maxFeePerGas","maxPriorityFeePerGas","validUntil"];
  const proof=request?.proof;
  if (proof!==undefined) {
    ensure(fields(proof,["beacon","signature"]) && integer(proof.beacon) && proof.beacon>0 &&
      isHexString(proof.signature,48) && BigInt(proof.signature)!==0n,"Invalid Quicknet proof input");
    names.push("proof");
  }
  ensure(fields(request,names),
    "Expected scheduler observations and explicit gas, fees and deadline");
  const {observations,journal,gasLimit,maxFeePerGas,maxPriorityFeePerGas,validUntil}=request;
  const d=policy.deployment;
  const decision=rehearseKeeper(observations,{now,proofReady:proof?[proof.beacon]:[]});
  ensure(decision.action!=="hold" && integer(now),"Inconsistent or stale RPC observations");
  const n=observations[0];
  ensure(n.keeper===d.keeper && n.mine===d.mine && n.autoMiner===d.autoMiner && n.adapter===d.adapter &&
    n.owner===policy.owner && n.fees===policy.feeRecipient,"Wrong Keeper role or deployment");
  const nonce=n.pinnedNonce;
  ensure(integer(nonce) && nonce<Number.MAX_SAFE_INTEGER && nonce===n.latestNonce && nonce===n.pendingNonce &&
    journal?.chainId===57073 && journal.keeper===d.keeper && journal.receiptPending===false && journal.nextNonce===nonce,
    "Keeper journal or nonce mismatch");
  ensure(integer(validUntil) && n.timestamp<=now && validUntil>now+5 && validUntil<=n.timestamp+30,
    "Invalid local approval deadline");
  const {to,method,args}=allowedCall(n,decision,d,validUntil,proof);
  ensure(positive(gasLimit,64) && gasLimit>=21000n && gasLimit<=policy.maxGasLimit &&
    positive(maxFeePerGas) && maxFeePerGas<=policy.maxFeePerGas && uint(maxPriorityFeePerGas) &&
    maxPriorityFeePerGas<=policy.maxPriorityFeePerGas && maxPriorityFeePerGas<=maxFeePerGas &&
    gasLimit*maxFeePerGas<=policy.maxExecutionFeeWei,"Gas or execution fee exceeds policy");
  const data=abi.encodeFunctionData(method,args);
  ensure(gasLimit>=21000n+BigInt(data.length-2)*20n,"Insufficient intrinsic gas allowance");
  const tx=Object.freeze({type:2,chainId:57073,to,nonce,value:0n,data,gasLimit,maxFeePerGas,maxPriorityFeePerGas,
    accessList:Object.freeze([])});
  const transaction=Transaction.from(tx);
  const intent={chainId:57073,keeper:d.keeper,owner:policy.owner,feeRecipient:policy.feeRecipient,
    mine:d.mine,adapter:d.adapter,autoMiner:d.autoMiner,block:n.block,blockHash:n.hash,observedAt:n.timestamp,
    roundId:String(n.roundId),epoch:String(n.epoch),action:decision.action,to,method,args:Object.freeze(args),
    nonce,validUntil,gasLimit:String(gasLimit),maxFeePerGas:String(maxFeePerGas),
    maxPriorityFeePerGas:String(maxPriorityFeePerGas),maxExecutionFeeWei:String(gasLimit*maxFeePerGas),
    valueWei:"0",unsignedHash:transaction.unsignedHash};
  const approvalDigest=id("InkMine/keeper-approval/v1\n"+JSON.stringify(intent));
  return {tx,transaction,review:Object.freeze({...intent,approvalDigest})};
}

// Both nodes must observe the contract code, roles, queues and nonces. An
// eth_call of resolve/resolveJackpot invokes the deployed Quicknet verifier.
async function simulateAtBlock(read,policy,n,tx) {
  const d=policy.deployment;
  const tag=toQuantity(n.block);
  const checks=[
    [d.mine,"keeper","address",d.keeper],[d.mine,"owner","address",policy.owner],
    [d.mine,"protocolFeeRecipient","address",policy.feeRecipient],[d.mine,"autoMiner","address",d.autoMiner],
    [d.mine,"swapAdapter","address",d.adapter],[d.mine,"prizeVault","address",d.vault],
    [d.mine,"gameToken","address",d.gem],[d.autoMiner,"mine","address",d.mine],
    [d.mine,"upkeep","uint256,uint64,uint64,bool,bool,bool",...n.upkeep],
    [d.mine,"revealTimeout","uint256",n.revealTimeout],[d.mine,"roundId","uint256",n.roundId],
    [d.mine,"jackpotFillEpoch","uint256",n.epoch],[d.mine,"settling","bool",n.settling],
    [d.mine,"refunding","bool",n.refunding],[d.mine,"paused","bool",n.paused],[d.mine,"retired","bool",n.retired]
  ];
  if (tx.to===d.autoMiner) checks.push([d.autoMiner,"due","uint256,uint256",...n.autoDue]);
  const views=checks.map(([to,name,type,...values])=>{
    const i=new Interface(["function "+name+"() view returns("+type+")"]);
    return {read:["eth_call",{to,data:i.encodeFunctionData(name)},tag],expected:i.encodeFunctionResult(name,values)};
  });
  const code=["mine","adapter","autoMiner","vault","gem"];
  const call={from:d.keeper,to:tx.to,data:tx.data,value:"0x0",gas:toQuantity(tx.gasLimit),
    maxFeePerGas:toQuantity(tx.maxFeePerGas),maxPriorityFeePerGas:toQuantity(tx.maxPriorityFeePerGas)};
  const header=["eth_getBlockByNumber",tag,false];
  const checkBlock=b=>ensure(b.hash===n.hash && Number(b.number)===n.block && Number(b.timestamp)===n.timestamp,
    "Simulation block mismatch");
  const urls=[net.rpcUrl,net.rpcUrlSecondary];
  ensure(new Set(urls.map(url=>new URL(url).hostname)).size===2,"Two RPC hosts required");
  await Promise.all(urls.map(async url=>{
    const query=calls=>readWithRetry(read,url,calls);
    const [chain,block,...results]=await query([["eth_chainId"],header,
      ...code.map(name=>["eth_getCode",d[name],tag]),...views.map(v=>v.read)]);
    ensure(BigInt(chain)===57073n,"Wrong simulation chain");
    checkBlock(block);
    ensure(code.every((k,i)=>results[i]!=="0x" && keccak256(results[i])===d.hashes[k]) &&
      views.every((v,i)=>results[code.length+i]===v.expected),"Simulation bindings or upkeep mismatch");
    const [result]=await query([["eth_call",call,tag]]);
    ensure(result==="0x","Keeper simulation failed");
    const [again,...nonces]=await query([header,...[tag,"latest","pending"].map(t=>["eth_getTransactionCount",d.keeper,t])]);
    checkBlock(again);
    ensure(nonces.length===3 && nonces.every(v=>v===toQuantity(tx.nonce)),"Nonce changed during simulation");
  }));
}

export function createInkSigner(config,{now=()=>Math.floor(Date.now()/1000),read=rpc,directory,signTransaction}={}) {
  const policy=validatePolicy(structuredClone(config));
  const keeper=policy.deployment.keeper;
  let simulated=null;
  const preview=request=>{
    ensure(request?.proof===undefined,"Quicknet requires simulation");
    return build(policy,structuredClone(request),now()).review;
  };

  async function simulate(input) {
    simulated=null;
    const request=structuredClone(input);
    const {tx,review}=build(policy,request,now());
    if (directory!==undefined) {
      const journal=await reconcileKeeperJournal({directory,keeper,read,now});
      ensure(journal.receiptPending===false && journal.nextNonce===tx.nonce,"Keeper checkpoint unresolved");
    }
    await simulateAtBlock(read,policy,request.observations[0],tx);
    ensure(build(policy,request,now()).review.approvalDigest===review.approvalDigest,"Expired simulation");
    simulated=review.approvalDigest;
    return review;
  }

  async function sign(input,approvedDigest) {
    ensure(typeof signTransaction==="function" && typeof directory==="string" && directory.length>0,
      "External adapter and journal required");
    const request=structuredClone(input);
    const {tx,transaction,review}=build(policy,request,now());
    ensure(isHexString(approvedDigest,32) && approvedDigest===review.approvalDigest && approvedDigest===simulated,
      "Matching simulation and explicit approval required");
    simulated=null;
    const reservation={directory,keeper,nonce:tx.nonce,to:tx.to};
    reserveKeeperNonce(reservation);
    // On any ambiguous result, leave the journal occupied. Never retry an adapter.
    let raw,txHash;
    try {
      raw=await signTransaction(tx,review);
      ensure(typeof raw==="string" && raw.length<=2048 && isHexString(raw,true),"Malformed result");
      const signed=Transaction.from(raw);
      ensure(signed.isSigned() && signed.from===keeper && signed.serialized===raw.toLowerCase() &&
        signed.unsignedSerialized===transaction.unsignedSerialized && signed.hash===keccak256(raw),
        "Incorrect signer or transaction");
      txHash=signed.hash;
    } catch {
      throw Error("Unverified signer result. Keeper nonce remains reserved");
    }
    bindKeeperHash({...reservation,txHash});
    const current=()=>{
      const at=now();
      ensure(integer(at) && at>=review.observedAt && at-review.observedAt<=20 && at+5<review.validUntil,
        "Local handoff expired. Check journal");
    };
    current();
    return Object.freeze({broadcast:false,txHash,review,takeSignedTransaction(){
      current();
      ensure(raw!==undefined,"Already handed off");
      const value=raw;
      raw=undefined;
      return value;
    }});
  }
  return Object.freeze({preview,simulate,sign});
}
