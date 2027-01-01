// The only transaction this loopback page can request is the reviewed factory creation.
// No signer, private key, allowance, ETH transfer, RPC overrides or server-side submission.
import {createServer} from "node:http";
import {randomUUID} from "node:crypto";
import {existsSync,writeFileSync,unlinkSync} from "node:fs";
import {setDefaultResultOrder} from "node:dns";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {isHexString,keccak256} from "ethers";
import {operatorPage} from "./mainnet-open.mjs";
import {check,dir,jsonFile} from "./mainnet-open-chain.mjs";
import {loadFactory,preview,verify} from "./check-reload-factory.mjs";

const routes={"/status":[],"/review":[],"/lock":["id"],"/rejected":["id"],"/submitted":["id","hash"],"/verify":["hash"]};
const fixed={
  chainId:57073,deployer:"0x1e0a08cE4EC49C55113E133830e1A485bD01A711",nonce:10,
  mine:"0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38",
  predictedFactory:"0xcA9e8A93cB7e88421bb7CeB2cE2682020A9CA6A5",
  dataHash:"0xbc0614cb2f837bada89bf7b6dbb4c5df1d7763c18605a533a669dc8c95743e5a"
};
const name=part=>"reload-"+part+".json";
export function deploymentController({folder=dir,out,simulate=preview,confirm=verify,clock=Date.now}={}){
  const read=part=>existsSync(join(folder,name(part)))?jsonFile(folder,name(part)):null;
  const save=(part,value)=>writeFileSync(join(folder,name(part)),JSON.stringify(value,null,2)+"\n",{flag:"wx",flush:true,mode:0o600});
  const matches=row=>Object.entries(fixed).every(([k,v])=>row?.[k]===v);
  function status(){
    const lock=read("lock"),sent=read("tx"),verified=read("verified");
    check(!lock||matches(lock),"Review original deployment lock");
    check(!sent||lock&&isHexString(sent.hash,32),"Review transaction record");
    check(!verified||verified.manifest?.factory===fixed.predictedFactory&&isHexString(verified.receipt?.hash,32),
      "Review verified creation receipt");
    return {locked:!!(lock||verified),hash:verified?.receipt.hash||sent?.hash||"",done:verified?.receipt||null};
  }
  async function review(){
    const result=await simulate({out});
    check(matches(result)&&result.mode==="simulation"&&result.fees?.coversEstimate,"Check release, nonce and deployer balance");
    return result;
  }
  let busy=false,draft=null;
  return async(path,body)=>{
    check(Object.hasOwn(routes,path)&&body&&typeof body==="object"&&!Array.isArray(body)&&
      Object.keys(body).length===routes[path].length&&routes[path].every(k=>typeof body[k]==="string"),"Invalid request");
    const current=status();
    if(path==="/status")return current;
    check(!busy&&!current.done,"Check for a pending or completed deployment");
    busy=true;
    try{
      if(path==="/review"&&!current.locked){
        draft=null;
        const result=await review();
        draft={id:randomUUID(),until:clock()+120000};
        return {...result,id:draft.id};
      }
      if(path==="/lock"&&!current.locked&&draft&&draft.id===body.id){
        check(clock()<draft.until,"Review expired");
        await review();
        const data=loadFactory(out);
        check(keccak256(data)===fixed.dataHash&&clock()<draft.until,"Preview again");
        save("lock",{...fixed,id:draft.id,at:clock()});
        return {data};
      }
      if(path==="/verify"){
        // Also recover after the browser disconnected before recording the hash.
        const hash=body.hash.toLowerCase();
        check(isHexString(hash,32),"Expected the complete transaction hash");
        const result=await confirm(hash);
        check(result.mode==="verified"&&result.receipt.hash===hash&&result.manifest?.factory===fixed.predictedFactory&&
          result.manifest.mine===fixed.mine&&result.dataHash===fixed.dataHash&&result.manifest.chainId===fixed.chainId,
          "Unexpected factory receipt");
        save("verified",result);
        draft=null;
        return status();
      }
      const lock=read("lock");
      check(lock&&!current.hash&&lock.id===body.id,"Already requested. Check wallet activity.");
      if(path==="/rejected"&&draft?.id===body.id){
        // Only a direct wallet rejection followed by a fresh dual-node nonce/code check.
        await review();
        unlinkSync(join(folder,name("lock")));
      }else if(path==="/submitted"&&isHexString(body.hash,32)){
        save("tx",{hash:body.hash.toLowerCase()});
      }else throw Error("Review lock and check wallet activity");
      draft=null;
      return status();
    }finally{busy=false}
  };
}

export const deployPage=act=>operatorPage(act,"127.0.0.1:47176",{
  "/":["text/html; charset=utf-8","./reload-deploy.html"],
  "/app.js":["text/javascript; charset=utf-8","./reload-deploy-client.js"],
  "/icon":["image/png","../frontend/assets/inkmine-icon.png"]
},"Reload");
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  setDefaultResultOrder("ipv4first");
  const args=process.argv.slice(2);
  check(args.length===0||args.length===2&&args[0]==="--out","Expected [--out <forge output>]");
  const out=args.length?resolve(args[1]):undefined;
  loadFactory(out);
  const server=createServer(deployPage(deploymentController({out})));
  server.listen(47176,"127.0.0.1",()=>console.log("http://127.0.0.1:47176/"));
}
