// Loopback only. No signing, secret input, RPC proxy or transaction submission on this server.
import http from "node:http";
import {readFileSync,writeFileSync,existsSync,unlinkSync} from "node:fs";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {pathToFileURL} from "node:url";
import {home} from "./ink-accounts.mjs";
import {metadataURI,info,plan} from "./gem-open.mjs";
import {quote,roles,net} from "./gem-preflight.mjs";
import {checkIssued} from "./check-issued.mjs";
import {rpc,readWithRetry} from "./check-ink.mjs";
const dir=home;
const lock=join(dir,"gem-open-request.json"),record=join(dir,"gem-open-submitted.json"),verified=join(dir,"gem-open-verified.json");
const readFile=p=>JSON.parse(readFileSync(p,"utf8"));
const save=(file,data)=>writeFileSync(file,JSON.stringify(data,null,2)+"\n",{flag:"wx",mode:0o600});
const addr="127.0.0.1",port=47173,host=addr+":"+port,origin="http://"+host;
const files={"/":["text/html; charset=utf-8","./gem-wallet.html"],"/wallet.js":["text/javascript; charset=utf-8","./gem-wallet.js"],"/gem.png":["image/png","../frontend/assets/gem-icon.png"]};
function check(v,message){if(!v)throw Error(message)}
async function idle(dev){
 const nonces=await Promise.all([net.rpcUrl,net.rpcUrlSecondary].map(u=>readWithRetry(rpc,u,[["eth_chainId"],["eth_getTransactionCount",dev,"pending"]])));
 check(nonces.every(([id,n])=>BigInt(id)===57073n&&BigInt(n)===0n),"Dev address already used. Reconcile before issuing.");
}
export async function verifyReceipt(){
 const expected=readFile(record);
 const result=await checkIssued(expected);
 if(!existsSync(verified))save(verified,result);
 console.log("GEM verified after finality",result.evidence.gem,result.evidence.launchTx);
 return result;
}
function watch(){
 if(!existsSync(record)||existsSync(verified))return;
 const tick=async()=>{try{await verifyReceipt()}catch(e){console.log("Awaiting finality or review",e.message.slice(0,128));setTimeout(tick,45000).unref()}};
 void tick();
}
function serve(){
 const {dev,deployer}=roles();
 let current,loading=false,reserving=false;
 const pending=()=>existsSync(lock)||existsSync(record)||existsSync(verified);
 const app=http.createServer(async(req,res)=>{
  res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Referrer-Policy","no-referrer");
  res.setHeader("X-Frame-Options","DENY");
  const json=(v,code=200)=>{res.writeHead(code,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(v))};
  try{
   if(req.headers.host!==host)return json({},403);
   if(req.method==="GET"&&Object.hasOwn(files,req.url)){
    const [type,file]=files[req.url],body=readFileSync(new URL(file,import.meta.url));
    res.writeHead(200,{"Content-Type":type});res.end(body);return;
   }
   if(req.method!=="POST"||req.headers.origin!==origin||req.headers["x-inkmine"]!=="GEM"||req.headers["content-type"]!=="application/json")return json({},403);
   let body="";
   for await(const piece of req){body+=piece;check(body.length<=512,"Invalid input")}
   const data=JSON.parse(body);
   if(req.url==="/config")return json({dev,deployer,factory:plan.factory,info,pending:pending(),hash:existsSync(record)?readFile(record).launchTx:null});
   if(req.url==="/preview"){
    check(!loading&&!reserving&&!pending(),"Active request or transaction already present");
    loading=true;
    try{
     let q;
     for(let attempt=1;attempt<=3;attempt++)try{q=await quote();break}
     catch(e){if(attempt===3||!/fetch failed|timeout|timed out|aborted|RPC HTTP 5/i.test(e.message))throw e}
     check(q.dev===dev&&q.deployer===deployer&&!pending(),"Check account configuration");
     const {simulatedOnly,...view}=q;
     current={...view,key:randomUUID()};
     return json(current)
    }finally{loading=false}
   }
   check(current&&typeof data.key==="string"&&data.key===current.key,"Refresh the quote first");
   const q=current;
   if(req.url==="/reserve"){
    check(!loading&&!reserving&&!pending(),"An issuance is already pending");reserving=true;
    try{
     await idle(dev);
     check(q===current&&Date.now()/1000-q.timestamp<115&&!pending(),"Quote expired, refresh first");
     save(lock,q);return json({ready:true});
    }finally{reserving=false}
   }
   check(existsSync(lock)&&readFile(lock).key===q.key&&!existsSync(record),"Check wallet status");
   if(req.url==="/rejected"){
    await idle(dev);
    check(q===current&&existsSync(lock)&&!existsSync(record),"Check wallet activity");
    unlinkSync(lock);current=null;return json({rejected:true});
   }
   if(req.url==="/submitted"){
    check(typeof data.hash==="string"&&/^0x[0-9a-f]{64}$/i.test(data.hash),"Invalid hash");
    save(record,{dev,deployer,launchTx:data.hash,quoteSeedRaw:"0",minQuoteSeedRaw:"0",metadataURI,startFdvQuoteRaw:q.startFdvQuoteRaw});
    current=null;watch();return json({saved:true})
   }
   return json({},404);
  }catch(e){return json({error:e.message.slice(0,190)},400)}
 });
 app.listen(port,addr,()=>{console.log(origin+"/");watch()});
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv[2]==="--verify")await verifyReceipt();
 else serve();
}
