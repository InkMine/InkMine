// Builds an explicitly reviewed mainnet release. No working-tree archives, keys, accounts or env files.
import {readFileSync,mkdirSync,writeFileSync,lstatSync} from "node:fs";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {join,relative,resolve} from "node:path";
import {spawnSync} from "node:child_process";
import {build} from "esbuild";
import {policyFor} from "./engine.mjs";
import {createInkSigner} from "../../../scripts/ink-signer.mjs";
const root=fileURLToPath(new URL("../../../",import.meta.url));
const output=resolve(root,"../../outputs/InkMine-Mainnet");
const sources=new Set(["settle:slim-ethers","frontend/ledger.mjs","frontend/quicknet.mjs","ops/keeper/runtime.mjs",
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
  check(chainId===57073&&rpcUrl==="https://rpc-gel.inkonchain.com"&&rpcUrlSecondary==="https://rpc-qnd.inkonchain.com");
  return JSON.stringify({inkMainnet:{chainId,rpcUrl,rpcUrlSecondary,hkt,usdc,quotron,openFactory,openHook}});
 }
 if(name==="gem-draft")check(["owner","keeper","feeRecipient","launcher"].every(k=>value[k]===null));
 const body=JSON.stringify(value);
 check(!/0x[0-9a-f]{64}|password|secret|private_key|mnemonic/i.test(body));
 return body;
}
async function bundle(){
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
 check(test.status===0&&test.stdout.includes("self-test OK"),"Bundled runner failed offline self-test");
 return bytes;
}

const args=process.argv.slice(2);
const offline=args.length===1&&args[0]==="--test";
check(offline||!args.length,"Expected no arguments or --test");
const files={"runner.cjs":await bundle()};
for(const name of ["install.sh","inkmine-settlement.service"]){
 files[name]=Buffer.from(readFileSync(join(root,"ops/keeper/production",name),"utf8").replaceAll("\r\n","\n"));
}
if(offline){
 console.log(JSON.stringify({offline:true,bytes:files["runner.cjs"].length,selfTest:true}));
}else{
 const path=join(output,"deployment.json");
 const st=lstatSync(path);
 check(st.isFile()&&st.size<8192);
 const policy=policyFor(JSON.parse(readFileSync(path,"utf8")));
 createInkSigner(policy);
 files["manifest.json"]=Buffer.from(JSON.stringify(policy.deployment,null,2)+"\n");
 files.SHA256SUMS=Buffer.from(Object.entries(files).map(([k,v])=>sha(v)+"  "+k+"\n").join(""));
 const packageId=sha(files.SHA256SUMS);
 const folder=join(output,"settlement-"+packageId.slice(0,16));
 const exists=lstatSync(folder,{throwIfNoEntry:false});
 if(exists)check(exists.isDirectory());else mkdirSync(folder);
 for(const [file,data] of Object.entries(files)){
  const dest=join(folder,file);
  if(exists)check(lstatSync(dest).isFile()&&readFileSync(dest).equals(data));
  else writeFileSync(dest,data,{flag:"wx"});
 }
 console.log(JSON.stringify({packageId,folder,keeper:policy.deployment.keeper,mine:policy.deployment.mine,purchases:"direct pool quotes when unpaused"}));
}
