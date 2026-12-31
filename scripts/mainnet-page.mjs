import http from "node:http";
import {readFileSync,existsSync,unlinkSync} from "node:fs";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {get,save,dest,check,addresses,plan,assertNonce,preview,verify} from "./mainnet-steps.mjs";
const host="127.0.0.1:47174";
const files={"/":["text/html; charset=utf-8","./mainnet.html"],"/app.js":["text/javascript; charset=utf-8","./mainnet-client.js"],"/icon":["image/png","../frontend/assets/inkmine-icon.png"]};
const planFile=join(dest,"deployment-plan.json");
if(!existsSync(planFile))save(planFile,plan);
check(get(planFile).planHash===plan.planHash,"Plan changed");
const file=(i,op)=>join(dest,String(i+1)+"-"+op+".json");
function status(){
 const completed=[];
 for(let i=0;i<7&&existsSync(file(i,"verified"));i++)completed.push(get(file(i,"verified")).hash);
 const i=completed.length;
 return {i,completed,locked:existsSync(file(i,"lock")),tx:existsSync(file(i,"tx"))?get(file(i,"tx")).hash:""};
}
const summary={addresses,steps:plan.steps.map(({nonce,method,predicted,to,dataHash})=>({nonce,method,predicted,to,dataHash}))};
let q,busy=false;
async function act(url,b){
 const {i,tx,locked}=status();
 if(url==="/status")return {...summary,...status()};
 check(!busy&&i<7&&b.i===i,"请刷新当前步骤，核对是否已经提交。");
 busy=true;
 try{
  if(url==="/review"&&!locked&&!tx){
    const data=await preview(i);
    q={...data,key:randomUUID()};return q;
  }
  if(url==="/lock"&&!locked&&!tx&&q?.index===i&&q.key===b.key){
    await assertNonce(i);
    check(Date.now()/1000-q.head.time<=150,"请刷新报价");
    save(file(i,"lock"),{index:i,key:q.key,time:new Date().toISOString(),dataHash:q.hash});
    return {held:true};
  }
  if(url==="/cancel"&&locked&&!tx&&q?.index===i&&q.key===b.key&&b.key===get(file(i,"lock")).key){
    await assertNonce(i);unlinkSync(file(i,"lock"));q=null;return {cancelled:true};
  }
  if(url==="/submitted"&&locked&&!tx&&b.key===get(file(i,"lock")).key){
    check(typeof b.hash==="string"&&/^0x[0-9a-fA-F]{64}$/.test(b.hash),"Unexpected transaction hash");
    save(file(i,"tx"),{hash:b.hash.toLowerCase()});q=null;return status();
  }
  if(url==="/verify"&&locked&&tx){
    const r=await verify(i,tx);
    if(i===6&&!existsSync(join(dest,"deployment.json")))save(join(dest,"deployment.json"),r.deployment);
    save(file(i,"verified"),r);console.log("Confirmed step",i+1,r.hash);return status();
  }
  throw Error("步骤已锁定。请先核对钱包记录，切勿重复签名。");
 }finally{busy=false}
}
const server=http.createServer(async(req,res)=>{
 res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
 res.setHeader("X-Frame-Options","DENY");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Cache-Control","no-store");
 const send=(code,x)=>{res.writeHead(code,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(x))};
 try{
  if(req.headers.host!==host)return send(403,{});
  if(req.method==="GET"&&Object.hasOwn(files,req.url)){
    const [type,p]=files[req.url],binary=readFileSync(new URL(p,import.meta.url));
    res.writeHead(200,{"Content-Type":type});res.end(binary);return;
  }
  if(req.method!=="POST"||req.headers.origin!=="http://"+host||req.headers["x-inkmine"]!=="Mine"||req.headers["content-type"]!=="application/json")return send(403,{});
  let body="";for await(const d of req){body+=d;check(body.length<600,"Invalid input")}
  send(200,await act(req.url,JSON.parse(body)));
 }catch(e){send(400,{error:e.message.slice(0,160)})}
});
server.listen(47174,"127.0.0.1",()=>console.log("http://"+host+"/"));
