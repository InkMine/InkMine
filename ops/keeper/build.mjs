import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {createHash} from "node:crypto";
import {fileURLToPath,pathToFileURL} from "node:url";
import {join,relative} from "node:path";
import {spawnSync} from "node:child_process";

const root=fileURLToPath(new URL("../../",import.meta.url));
const requireBuild=createRequire(import.meta.url);
export const sha=b=>createHash("sha256").update(b).digest("hex");
const sources=new Set(["reader:observer-ethers","ops/keeper/entry.mjs","ops/keeper/runtime.mjs","frontend/quicknet.mjs",
  "frontend/ledger.mjs",...["check-ink","ink-quotes","ink-upkeep","ink-reference","check-ink-reference",
    "ink-alerts","ink-telegram","purchase-window","keeper-rehearsal"].map(v=>"scripts/"+v+".mjs")]);
const names=["keeper.cjs","install.sh","inkmine-keeper.service","status.sh"];
const publicJson=name=>{
  if (!["networks","gem-draft","buy-policy"].includes(name)) throw Error("Unexpected build input");
  const data=JSON.parse(readFileSync(join(root,"config",name+".json"),"utf8"));
  if(name==="networks"){
    const {chainId,rpcUrl,rpcUrlSecondary,hkt,usdc,quotron,openFactory,openHook}=data.inkMainnet;
    return JSON.stringify({inkMainnet:{chainId,rpcUrl,rpcUrlSecondary,hkt,usdc,quotron,openFactory,openHook}});
  }
  if(name==="gem-draft")return "{}"; // check-ink CLI is excluded. No launch roles in the observer.
  return JSON.stringify(data);
};

export async function bundle() {
  const build=requireBuild("esbuild").build;
  const result=await build({absWorkingDir:root,entryPoints:["ops/keeper/entry.mjs"],
    write:false,metafile:true,bundle:true,treeShaking:true,platform:"node",target:"node18.20",
    minify:true,legalComments:"inline",format:"cjs",logLevel:"silent",
    plugins:[{name:"public-reader",setup(api){
      // Only include the ABI, address and formatting libraries. No WebSocket/provider entry.
      api.onResolve({filter:/^ethers$/},()=>({path:"observer-ethers",namespace:"reader"}));
      api.onLoad({filter:/.*/,namespace:"reader"},()=>({resolveDir:root,contents:`
        export {AbiCoder,Interface} from "ethers/abi";
        export {getAddress,isAddress} from "ethers/address";
        export {ZeroAddress,ZeroHash} from "ethers/constants";
        export {isHexString,toQuantity,formatEther,parseEther} from "ethers/utils";
        export {keccak256,sha256} from "ethers/crypto";`}));
      api.onLoad({filter:/\.mjs$/},({path})=>{
        const file=relative(root,path).replaceAll("\\","/");
        if(file.startsWith("node_modules/"))return;
        if(!sources.has(file))throw Error("Unlisted observer source "+file);
        let code=readFileSync(path,"utf8").replaceAll("\r\n","\n");
        // Drop standalone developer CLIs, including local account and fixture loaders.
        if(file.startsWith("scripts/"))code=code.split(/^if\s*\(process\.argv\[1\].*import\.meta\.url/m)[0];
        if(file==="scripts/check-ink.mjs"){
          code=code.replace(/^const json = .*$/m,"const json = () => ({});")
            .replace('json("config/networks.json")',publicJson("networks"));
        }
        code=code.replace(/JSON\.parse\(readFileSync\(new URL\("\.\.\/(?:\.\.\/)?config\/([a-z-]+)\.json",\s*import\.meta\.url\)\)\)/g,
          (_,name)=>publicJson(name));
        if(code.includes("import.meta.url"))throw Error("Unbundled configuration in "+file);
        return {contents:code,loader:"js"};
      });
    }}]});
  if(result.outputFiles.length!==1)throw Error("Expected one observer entry");
  const bytes=Buffer.from(result.outputFiles[0].contents);
  const inputs=Object.keys(result.metafile.inputs).map(x=>x.replaceAll("\\","/"));
  if(inputs.some(p=>!sources.has(p)&&!p.startsWith("node_modules/")) ||
      /eth_sendRawTransaction|eth_sendTransaction|personal_sign|\.env\b.*PRIVATE_KEY|ink-accounts\.mjs|keeper-state\.json/.test(bytes.toString()))
    throw Error("Unexpected wallet or build input");
  const files={"keeper.cjs":bytes};
  for(const key of names.slice(1))files[key]=Buffer.from(readFileSync(join(root,"ops","keeper",key),"utf8").replaceAll("\r\n","\n"));
  files.SHA256SUMS=Buffer.from(names.map(n=>sha(files[n])+"  "+n+"\n").join(""));
  return files;
}

export function selfTest(bytes) {
  const result=spawnSync(process.execPath,["-","--self-test"],{input:bytes,encoding:"utf8",timeout:30000,
    windowsHide:true,env:{SystemRoot:process.env.SystemRoot??"",PATH:process.env.PATH??""}});
  if (result.status!==0 || !result.stdout.includes("self-test OK")) throw Error("Offline observer self-test failed");
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const files=await bundle();
  selfTest(files["keeper.cjs"]);
  console.log(JSON.stringify({readOnly:true,packageId:sha(files.SHA256SUMS),bytes:files["keeper.cjs"].length}));
}
