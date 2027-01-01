// Independent dry-run by default. A future --release requires a pinned, deployed and reverified factory.
import {readFileSync,mkdirSync,writeFileSync,lstatSync} from "node:fs";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {join,relative,resolve} from "node:path";
import {spawnSync} from "node:child_process";
import {build} from "esbuild";
import {setDefaultResultOrder} from "node:dns";
import {policyFor} from "../production/engine.mjs";
import {productionRead} from "../production/transport.mjs";
import {wrapService} from "./compose.mjs";
import {pinnedSpec,verifyFactory} from "./bridge.mjs";
import {createInkSigner} from "../../../scripts/ink-signer.mjs";
const root=fileURLToPath(new URL("../../../",import.meta.url));
const output=resolve(root,"../../outputs/InkMine-Mainnet");
const sources=new Set(["ops/keeper/reload/bridge.mjs","ops/keeper/reload/scheduler.mjs",
 "ops/keeper/reload/candidate.mjs","ops/keeper/reload/queue.mjs","settle:slim-ethers","frontend/ledger.mjs","frontend/quicknet.mjs","ops/keeper/runtime.mjs",
 "ops/keeper/production/service.mjs","ops/keeper/production/engine.mjs",
 "ops/keeper/production/transport.mjs","ops/keeper/production/purchases.mjs","ops/keeper/production/pool-prices.mjs",
 ...["check-ink","ink-quotes","ink-upkeep","ink-reference","check-ink-reference","ink-alerts","ink-telegram",
 "purchase-window","keeper-rehearsal","ink-signer","ink-execution","keeper-journal","ink-purchase-review"].map(x=>"scripts/"+x+".mjs")]);
const check=(v,m="Unexpected package input")=>{if(!v)throw Error(m);};
const sha=s=>createHash("sha256").update(s).digest("hex");
function json(name){
 check(["networks","gem-draft","buy-policy"].includes(name));
 const value=JSON.parse(readFileSync(join(root,"config",name+".json"),"utf8"));
 if(name==="networks"){
  const {chainId,rpcUrl,rpcUrlSecondary,hkt,usdc,quotron,openFactory,openHook}=value.inkMainnet;
  check(chainId===57073&&rpcUrl==="https://rpc-gel.inkonchain.com"&&rpcUrlSecondary==="https://ink-rpc.publicnode.com");
  return JSON.stringify({inkMainnet:{chainId,rpcUrl,rpcUrlSecondary,hkt,usdc,quotron,openFactory,openHook}});
 }
 if(name==="gem-draft")check(["owner","keeper","feeRecipient","launcher"].every(k=>value[k]===null));
 const body=JSON.stringify(value);
 check(!/0x[0-9a-f]{64}|password|secret|private_key|mnemonic/i.test(body));
 return body;
}
async function bundle(spec){
 const result=await build({absWorkingDir:root,entryPoints:["ops/keeper/production/service.mjs"],
  platform:"node",target:"node18.20",format:"cjs",minify:true,treeShaking:true,metafile:true,
  logLevel:"silent",legalComments:"inline",bundle:true,write:false,
  plugins:[{name:"public-inputs",setup(api){
   api.onResolve({filter:/^ethers$/},()=>({path:"slim-ethers",namespace:"settle"}));
   api.onLoad({filter:/.*/,namespace:"settle"},()=>({resolveDir:root,contents:`
    export {AbiCoder,Interface} from "ethers/abi";
    export {getAddress,isAddress} from "ethers/address";
    export {ZeroAddress,ZeroHash} from "ethers/constants";
    export {isHexString,toQuantity,formatEther,parseEther} from "ethers/utils";
    export {id} from "ethers/hash";
    export {Transaction,computeAddress} from "ethers/transaction";
    export {SigningKey,keccak256,sha256} from "ethers/crypto";`}));
   api.onLoad({filter:/\.mjs$/},({path})=>{
    const file=relative(root,path).replaceAll("\\","/");
    if(file.startsWith("node_modules/"))return;
    check(sources.has(file),"Unexpected source "+file);
    let code=readFileSync(path,"utf8").replaceAll("\r\n","\n");
    if(file==="ops/keeper/production/service.mjs")code=wrapService(code,spec);
    if(file.startsWith("scripts/"))code=code.split(/^if\s*\(process\.argv\[1\].*import\.meta\.url/m)[0];
    if(file==="scripts/check-ink.mjs"){
     code=code.replace(/^const json = .*$/m,"const json = () => ({});")
      .replace('json("config/networks.json")',json("networks"));
    }
    code=code.replace(/JSON\.parse\(readFileSync\(new URL\("(?:\.\.\/){1,3}config\/([a-z-]+)\.json",\s*import\.meta\.url\)\)\)/g,
     (_,name)=>json(name));
    check(!code.includes("import.meta.url"),"Configuration unavailable for bundling "+file);
    return {contents:code,loader:"js"};
   });
  }}]});
 check(result.outputFiles.length===1);
 for(const key of Object.keys(result.metafile.inputs)){
  const path=key.replaceAll("\\","/");
  check(sources.has(path)||path.startsWith("node_modules/"),"Unexpected file "+path);
 }
 const bytes=Buffer.from(result.outputFiles[0].contents);
 check(!/eth_sendTransaction|personal_sign|ink-accounts\.mjs|api\.telegram\.org|\.env\.[a-z_]*private_key/i.test(bytes.toString()));
 const test=spawnSync(process.execPath,["-","--self-test"],{input:bytes,windowsHide:true,encoding:"utf8",timeout:30000,
   env:{SystemRoot:process.env.SystemRoot??"",PATH:process.env.PATH??""}});
 check(test.status===0&&test.stdout.includes("reload self-test OK"),"Bundled runner failed offline self-test");
 return bytes;
}


const [mode="--dry-run",...args]=process.argv.slice(2);
check(!args.length&&["--dry-run","--release"].includes(mode),"Expected --dry-run or --release");
if(mode==="--dry-run"){
 const bytes=await bundle(null);
 // A dry bundle must reject all service actions, even with a valid configuration installed.
 const blocked=spawnSync(process.execPath,["-","--verify-factory"],{input:bytes,timeout:10000,windowsHide:true,
   env:{SystemRoot:process.env.SystemRoot??"",PATH:process.env.PATH??""}});
 check(blocked.status===1,"Unexpected dry-run entry point");
 console.log(JSON.stringify({dryRun:true,selfTest:true,activationBlocked:true,bytes:bytes.length,written:0}));
}else{
 setDefaultResultOrder("ipv4first");
 function load(name){
  const path=join(output,name);
  const st=lstatSync(path);
  check(st.isFile()&&st.size<8192);
  return JSON.parse(readFileSync(path,"utf8"));
 }
 const policy=policyFor(load("deployment.json"));
 createInkSigner(policy);
 const manifest=Buffer.from(JSON.stringify(policy.deployment,null,2)+"\n");
 check(sha(manifest)==="5821310857d81e6d5cd748b283703d818052861cece1308de8d33c904a1bfd86",
   "Unreviewed base manifest");
 const spec=pinnedSpec(load("reload.json"),policy);
 const verification=await verifyFactory(policy,spec,{read:productionRead});
 const files={"runner.cjs":await bundle(spec),"reload.json":Buffer.from(JSON.stringify(spec,null,2)+"\n"),
  "upgrade.sh":Buffer.from(readFileSync(join(root,"ops/keeper/reload/upgrade.sh"),"utf8").replaceAll("\r\n","\n"))};
 files.SHA256SUMS=Buffer.from(Object.entries(files).map(([k,v])=>sha(v)+"  "+k+"\n").join(""));
 const packageId=sha(files.SHA256SUMS);
 const folder=join(output,"reload-"+packageId.slice(0,16));
 const exists=lstatSync(folder,{throwIfNoEntry:false});
 if(exists)check(exists.isDirectory());else mkdirSync(folder);
 for(const [file,data] of Object.entries(files)){
  const dest=join(folder,file);
  if(exists)check(lstatSync(dest).isFile()&&readFileSync(dest).equals(data));
  else writeFileSync(dest,data,{flag:"wx"});
 }
 console.log(JSON.stringify({packageId,folder,verification}));
}
