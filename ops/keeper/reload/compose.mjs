// Extend the reviewed runner in memory. A changed service entry requires an explicit integration review.
import {createHash} from "node:crypto";
const serviceSha="90d5806e5809f24999e80c2c20b2929c6684958ba356b72cb51fdfdf9fcb3e2a";
export function wrapService(original,spec){
 let source=original.replaceAll("\r\n","\n");
 if(createHash("sha256").update(source).digest("hex")!==serviceSha)throw Error("Unexpected production service revision");
 function replace(before,after){
  if(source.split(before).length!==2)throw Error("Unexpected service integration point");
  source=source.replace(before,()=>after);
 }
 replace("initializeKeeperJournal,reconcileKeeperJournal","reconcileKeeperJournal");
 replace("import {baselineFor,policyFor,tick}", "import {policyFor,tick}");
 replace("const config=",`import {createBridge,verifyFactory,verifyCheckpoint} from "../reload/bridge.mjs";
const reloadPin=${JSON.stringify(spec)};
const config=`);
 replace("async function run(policy) {",`async function run(policy) {
 const integratedTick=createBridge({policy,spec:reloadPin,authorized:()=>{
  if(lstatSync(config+"/disable-reload",{throwIfNoEntry:false}))return null;
  return publicFile("reload-authorized.json");
 }});`);
 replace("info=await tick({policy,read,directory,signTransaction","info=await integratedTick({policy,read,directory,signTransaction");
 replace("info.lowBalance,info.purchasesWaiting,purchasesEnabled","info.lowBalance,info.purchasesWaiting,purchasesEnabled,info.reloadEnabled,info.reloadWarning");
 const start=source.indexOf('  case "--prepare":'),stop=source.indexOf('  case "--check":');
 if(start<0||stop<=start)throw Error("Unexpected bootstrap commands");
 replace(source.slice(start,stop),`  case "--verify-factory":{
   console.log(JSON.stringify(await verifyFactory(policy,reloadPin,{read})));
   return;
  }
  case "--preflight-rollback":
  case "--preflight-upgrade":{
   console.log(JSON.stringify(await verifyCheckpoint(policy,reloadPin,{directory,read,rollback:mode==="--preflight-rollback"})));
   return;
  }
`);
 replace('check(process.platform==="linux"', 'check(reloadPin!==null);\n check(process.platform==="linux"');
 replace('console.log("self-test OK");','check(typeof createBridge==="function"&&typeof verifyCheckpoint==="function");\n  console.log("reload self-test OK");');
 if(source.includes("initializeKeeperJournal")||source.includes("approved-baseline.json"))throw Error("Unexpected journal initializer");
 return source;
}
