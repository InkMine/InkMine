// No arguments containing credentials. Only --service reads the dedicated systemd credential.
import {lstatSync,readFileSync,writeFileSync,renameSync} from "node:fs";
import {setDefaultResultOrder} from "node:dns";
import {setTimeout as wait} from "node:timers/promises";
import {Transaction,computeAddress,SigningKey,id,isHexString,keccak256} from "ethers";
import {initializeKeeperJournal,reconcileKeeperJournal} from "../../../scripts/keeper-journal.mjs";
import {createInkPurchaseReview} from "../../../scripts/ink-purchase-review.mjs";
import {createInkSigner} from "../../../scripts/ink-signer.mjs";
import {baselineFor,policyFor,tick} from "./engine.mjs";
import {createPurchaseRunner} from "./purchases.mjs";
import {poolPrices} from "./pool-prices.mjs";
import {productionRead as read} from "./transport.mjs";

const config="/etc/inkmine-settlement",state="/var/lib/inkmine-settlement";
const directory=state+"/journal";
const runtime="/run/credentials/inkmine-settlement.service";
const seconds=()=>Math.floor(Date.now()/1000);
const check=test=>{if(!test)throw Error("Local check failed");};
const publicFile=name=>{
 const path=config+"/"+name;
 const st=lstatSync(path);
 check(st.isFile()&&st.size<8192&&st.uid===0&&!(st.mode&0o022));
 return JSON.parse(readFileSync(path,"utf8"));
};
// Debian 12 systemd can grant the unit UID read access via a POSIX ACL on a root-owned file.
// The ACL mask then appears as a group-read bit. The fallback is a unit-owned 0400 file.
function credentialPermissions(st,uid){
 const mode=st.mode&0o7777;
 return st.isFile()&&st.size>=64&&st.size<=80&&
  (st.uid===uid&&mode===0o400||st.uid===0&&st.gid===0&&mode===0o440);
}
function serviceSigner(keeper){
 check(process.env.CREDENTIALS_DIRECTORY===runtime);
 const path=runtime+"/keeper.key",st=lstatSync(path);
 check(credentialPermissions(st,process.getuid()));
 const secret=readFileSync(path);
 try{
  const key=secret.toString("ascii").trim();
  check(/^(0x)?[0-9a-fA-F]{64}$/.test(key)&&!secret.some(x=>x>127));
  const signer=new SigningKey(key.startsWith("0x")?key:"0x"+key);
  check(computeAddress(signer.publicKey)===keeper);
  return tx=>{
   const request=Transaction.from(tx);
   check(!request.isSigned()&&request.chainId===57073n&&request.type===2&&request.value===0n);
   request.signature=signer.sign(request.unsignedHash);
   return request.serialized;
  };
 }finally{secret.fill(0);}
}

async function sendOnce(raw,txHash){
 check(isHexString(txHash,32)&&keccak256(raw)===txHash);
 const res=await fetch("https://rpc-gel.inkonchain.com",{
  method:"POST",headers:{"content-type":"application/json"},redirect:"error",signal:AbortSignal.timeout(3500),
  body:JSON.stringify({jsonrpc:"2.0",id:1,method:"eth_sendRawTransaction",params:[raw]})});
 check(res.ok);
 const msg=await res.json();
 check(msg.id===1&&msg.jsonrpc==="2.0"&&msg.result===txHash&&!msg.error);
 return txHash;
}

async function run(policy) {
 const signTransaction=serviceSigner(policy.deployment.keeper);
 const purchases=createPurchaseRunner({quote:poolPrices});
 let stopping=false,prev="",logged=0;
 for(const signal of ["SIGTERM","SIGINT"])process.on(signal,()=>{stopping=true;});
 const health=state+"/health.json";
 while(!stopping){
  let info,purchasesEnabled=false;
  try{
   purchasesEnabled=!lstatSync(config+"/settle-only",{throwIfNoEntry:false});
   info=await tick({policy,read,directory,signTransaction,submit:sendOnce,purchases:purchasesEnabled?purchases:undefined});
  }catch{info={status:"hold",reason:"DUAL_READ_OR_POLICY"};}
  const at=seconds(),line=JSON.stringify({at,...info,purchasesEnabled});
  writeFileSync(health+".next",line+"\n",{mode:0o600,flag:"w"});
  renameSync(health+".next",health);
  const key=JSON.stringify([info.status,info.action,info.reason,info.round,info.txHash,info.lowBalance,info.purchasesWaiting,purchasesEnabled]);
  if(key!==prev||at-logged>=60){console.log(line);logged=at;prev=key;}
  if(!stopping)await wait(info.paused&&info.action==="idle"?15000:info.status==="pending"?3500:4000);
 }
}

async function main(){
 setDefaultResultOrder("ipv4first");
 const [mode,...args]=process.argv.slice(2);
 check(args.length===(mode==="--acknowledge-revert"?2:0));
 if(mode==="--self-test"){
  check(typeof SigningKey==="function"&&typeof Transaction==="function"&&typeof computeAddress==="function"&&typeof fetch==="function"&&
    isHexString(id("InkMine"),32)&&typeof structuredClone==="function");
  const file={isFile:()=>true,size:67,mode:0o440,uid:0,gid:0};
  check(credentialPermissions(file,1024)&&credentialPermissions({...file,uid:1024,mode:0o400},1024)&&
    !credentialPermissions({...file,uid:1024,mode:0o444},1024));
  console.log("self-test OK");
  return;
 }
 check(process.platform==="linux"&&process.getuid()>0);
 const policy=policyFor(publicFile("manifest.json")),keeper=policy.deployment.keeper;
 createInkSigner(policy); // Validate the role and limits even during preflight.
 switch(mode){
  case "--prepare":{
   console.log(JSON.stringify(await baselineFor(policy.deployment,{read})));
   return;
  }
  case "--initialize":{
   const baseline=publicFile("approved-baseline.json");
   await initializeKeeperJournal({read,directory,keeper,baseline:{...baseline,reviewed:true}});
   console.log("Initialized reviewed checkpoint");
   return;
  }
  case "--check":{
   const report=await tick({policy,read,directory});
   console.log(JSON.stringify(report));
   check(report.status==="idle"&&report.paused&&report.action==="idle");
   return;
  }
  case "--acknowledge-revert":{
   const [txHash,blockHash]=args;
   check(isHexString(txHash,32)&&isHexString(blockHash,32));
   const head=await reconcileKeeperJournal({read,directory,keeper});
   check(head.receiptPending&&head.txHash===txHash&&head.blockHash===blockHash);
   const result=await reconcileKeeperJournal({read,directory,keeper,reviewedFailure:{txHash,blockHash}});
   check(result.receiptPending===false&&result.last?.txHash===txHash&&result.last.status===0);
   console.log("Reviewed failed receipt recorded");
   return;
  }
  case "--review":{
   const referencePolicy=publicFile("reference.json");
   const review=createInkPurchaseReview({...policy,referencePolicy,maxBatchUsdc:250000000n},{directory,read});
   const draft=await review.simulate({gasLimit:3000000n,maxFeePerGas:policy.maxFeePerGas,
     maxPriorityFeePerGas:policy.maxPriorityFeePerGas,validUntil:seconds()+24});
   console.log(JSON.stringify(await review.recheck(draft.approvalDigest)));
   return;
  }
  case "--service":
   return run(policy);
  default: throw Error("Unsupported operating mode");
 }
}

process.on("unhandledRejection",()=>{console.error("Stopped after unhandled service error");process.exit(1);});
process.on("uncaughtException",()=>{console.error("Stopped after uncaught service error");process.exit(1);});
main().catch(()=>{
 console.error("Keeper stopped. Check the selected mode, permissions, public manifest, RPCs, checkpoint and Keeper address.");
 process.exitCode=1;
});
