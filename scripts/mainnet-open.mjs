// Loopback only. The browser wallet signs one fixed call. This process never submits a transaction.
import {createServer} from "node:http";
import {existsSync,readFileSync,unlinkSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {setDefaultResultOrder} from "node:dns";
import {pathToFileURL} from "node:url";
import {isHexString} from "ethers";
import {check,currentNonce,dir,evidence,jsonFile,review,tx,verify} from "./mainnet-open-chain.mjs";

const host="127.0.0.1:47175",origin="http://"+host;
const files={"/":["text/html; charset=utf-8","./mainnet-open.html"],
  "/app.js":["text/javascript; charset=utf-8","./mainnet-open-client.js"],
  "/icon":["image/png","../frontend/assets/inkmine-icon.png"]};
const schema={"/status":[],"/review":[],"/lock":["key"],"/rejected":["key"],"/submitted":["key","hash"],"/verify":["hash"]};
const name=k=>"open-"+k+".json";
export function controller(folder=dir,ops={review,currentNonce,verify}){
  const path=k=>join(folder,name(k));
  const get=k=>existsSync(path(k))?jsonFile(folder,name(k)):null;
  const save=(k,data)=>writeFileSync(path(k),JSON.stringify(data,null,2)+"\n",{flag:"wx",mode:0o600,flush:true});
  let busy=false,proposal;
  function status(){
    const lock=get("lock"),sent=get("tx"),done=get("verified");
    check(!lock||Number.isSafeInteger(lock.nonce)&&lock.nonce>=0&&lock.data===tx.data&&lock.to===tx.to&&
      lock.from===tx.from,"Check the opening lock");
    check(!sent||lock&&isHexString(sent.hash,32),"Check the recorded transaction");
    check(!done||lock&&done.nonce===lock.nonce&&isHexString(done.hash,32)&&done.paused===false,"Check the recorded receipt");
    return {locked:!!lock,hash:done?.hash||sent?.hash||"",done};
  }
  return async function act(url,b){
    check(Object.hasOwn(schema,url)&&b&&typeof b==="object"&&!Array.isArray(b)&&Object.keys(b).length===schema[url].length&&
      schema[url].every(k=>typeof b[k]==="string"),"Invalid request");
    const s=status();
    if(url==="/status")return s;
    check(!busy&&!s.done,"请求进行中或交易已确认。请刷新状态。");
    busy=true;
    try{
      if(url==="/review"&&!s.locked){
        proposal=null;
        const result=await ops.review();
        proposal={key:randomUUID(),nonce:result.nonce,validUntil:Date.now()+120000};
        return {...result,key:proposal.key};
      }
      if(url==="/lock"&&!s.locked&&proposal&&proposal.key===b.key){
        check(Date.now()<proposal.validUntil,"请重新模拟。");
        // Recheck the reserve, live prices, paused state and nonce immediately before the prompt.
        const now=await ops.review();
        check(now.nonce===proposal.nonce&&Date.now()<proposal.validUntil,"签名条件已变化，请重新模拟。");
        save("lock",{...tx,key:b.key,nonce:now.nonce,head:now.head,lockedAt:new Date().toISOString()});
        return {held:true,nonce:now.nonce};
      }
      const lock=get("lock");
      check(lock,"请重新核对开矿状态。");
      if(url==="/rejected"&&!s.hash&&proposal?.key===b.key&&lock.key===b.key){
        // Only a direct EIP-1193 user rejection of this prompt can reach this path.
        check(await ops.currentNonce()===lock.nonce,"Owner 交易状态有变化，保持锁定。");
        unlinkSync(path("lock"));proposal=null;return status();
      }
      if(url==="/submitted"&&!s.hash&&lock.key===b.key&&isHexString(b.hash,32)){
        save("tx",{hash:b.hash.toLowerCase()});proposal=null;return status();
      }
      if(url==="/verify"){
        // A wallet may have submitted before a tab closed. A manually entered or replacement
        // hash is accepted only after both RPCs confirm identical sender, nonce, call and event.
        const hash=(b.hash||s.hash).toLowerCase();
        check(isHexString(hash,32),"请填写钱包中的交易哈希。");
        const receipt=await ops.verify(hash,lock.nonce);
        if(!s.hash)save("tx",{hash});
        save("verified",receipt);
        proposal=null;return status();
      }
      throw Error("交易已锁定。请核对钱包记录，切勿再次签名。");
    }finally{busy=false}
  };
}

export function handler(act){
  return operatorPage(act,host,files,"Open");
}

// Only local, fixed entry points can supply a page and its loopback authority.
export function operatorPage(act,host,files,header){
  const origin="http://"+host;
  return async(req,res)=>{
    res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    res.setHeader("X-Frame-Options","DENY");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Cross-Origin-Resource-Policy","same-origin");
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("Cache-Control","no-store");
    const send=(code,data)=>{res.writeHead(code,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(data))};
    const h=req.headers;
    try{
      if(h.host!==host||h.origin&&h.origin!==origin)return send(403,{});
      if(req.method==="GET"&&Object.hasOwn(files,req.url)){
        const [type,file]=files[req.url],body=readFileSync(new URL(file,import.meta.url));
        res.writeHead(200,{"Content-Type":type});res.end(body);return;
      }
      if(req.method!=="POST"||h.origin!==origin||h["x-inkmine"]!==header||
        h["content-type"]!=="application/json"||h["sec-fetch-site"]&&h["sec-fetch-site"]!=="same-origin")return send(403,{});
      let body="";
      for await(const chunk of req){body+=chunk;check(body.length<512,"Invalid request")}
      send(200,await act(req.url,JSON.parse(body)));
    }catch(e){send(400,{error:e.message.slice(0,170)})}
  };
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  setDefaultResultOrder("ipv4first");
  evidence();
  createServer(handler(controller())).listen(47175,"127.0.0.1",()=>console.log(origin+"/"));
}
