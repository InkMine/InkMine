// Offline fixtures. No network listeners, RPCs, browser extensions or actual wallets.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readdirSync,readFileSync,rmdirSync,unlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {runInNewContext} from "node:vm";
import {id,keccak256} from "ethers";
import {controller,handler} from "./mainnet-open.mjs";
import {expected,limiter,owner,requireQuotes,tx,validateReceipt} from "./mainnet-open-chain.mjs";

const hash=id("opening"),blockHash=id("block");
const quotes=["0.9","4.5","9"].map(gem=>({gem,hkt:"1.234"}));
const review=async()=>({tx,nonce:1,head:{block:2},fee:"0.0001",quotes});
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),"ink-open-test-"));
  t.after(()=>{
    for(const f of readdirSync(dir))unlinkSync(join(dir,f));
    rmdirSync(dir);
  });
  const ops={review,currentNonce:async()=>1,verify:async(h,n)=>{
    assert.equal(h,hash);assert.equal(n,1);return {nonce:n,hash:h,block:3,paused:false};
  }};
  return {dir,ops,act:controller(dir,ops)};
}
test("one lock survives refresh, failed verification and lost wallet callback",async t=>{
  const {act,dir,ops}=fixture(t);
  const {key}=await act("/review",{});
  await assert.rejects(act("/lock",{key,to:expected.gem}));
  await assert.rejects(act("/lock",{key:"old"}));
  const first=act("/lock",{key});
  await assert.rejects(act("/lock",{key}));
  assert.equal((await first).held,true);
  const fresh=controller(dir,ops);
  await assert.rejects(fresh("/review",{}));
  await assert.rejects(fresh("/rejected",{key}));
  await assert.rejects(fresh("/verify",{hash:blockHash}));
  assert.deepEqual(await fresh("/status",{}),{locked:true,hash:"",done:null});
  assert.equal((await fresh("/verify",{hash})).done.paused,false);
  await assert.rejects(fresh("/review",{}));
});
test("changed nonce stops prompt and a rejected request unlocks only before submission",async t=>{
  const {act,ops}=fixture(t);
  const {key}=await act("/review",{});
  ops.review=async()=>({...await review(),nonce:2});
  await assert.rejects(act("/lock",{key}));
  ops.review=review;
  await act("/lock",{key});
  ops.currentNonce=async()=>2;
  await assert.rejects(act("/rejected",{key}));
  ops.currentNonce=async()=>1;
  assert.equal((await act("/rejected",{key})).locked,false);
  const next=await act("/review",{});
  await act("/lock",{key:next.key});
  await act("/submitted",{key:next.key,hash});
  await assert.rejects(act("/rejected",{key:next.key}));
  await assert.rejects(act("/submitted",{key:next.key,hash}));
  assert.equal((await act("/verify",{hash:""})).done.hash,hash);
});
test("HTTP checks origin, host, custom header and JSON type without listening",async t=>{
  const serve=handler(fixture(t).act);
  async function request(headers={},url="/status"){
    const req={headers:{host:"127.0.0.1:47175",origin:"http://127.0.0.1:47175",
      "x-inkmine":"Open","content-type":"application/json",...headers},url,method:"POST",
      async *[Symbol.asyncIterator](){yield "{}"}};
    const res={setHeader(){},writeHead(n){this.code=n},end(){}};
    await serve(req,res);return res.code;
  }
  assert.equal(await request(),200);
  for(const h of [{origin:"null"},{host:"localhost:47175"},{origin:"http://127.0.0.1:47174"},
    {"sec-fetch-site":"cross-site"},{"x-inkmine":""},{"content-type":"text/plain"}])assert.equal(await request(h),403);
  assert.equal(await request({},"/anything"),400);
});
test("pinned transaction and receipt require the owner, a canonical block and an unpause event",()=>{
  assert.equal(tx.data,"0x16c38b3c"+"0".repeat(64));
  const base={from:owner,to:tx.to,blockHash,blockNumber:"0x3",transactionIndex:"0x0"};
  const t={...base,hash,nonce:"0x1",input:tx.data,value:"0x0",chainId:"0xdef1"};
  const r={...base,transactionHash:hash,status:"0x1",gasUsed:"0xf123",
    logs:[{address:tx.to,topics:[id("MaintenanceChanged(bool)")],data:"0x"+"0".repeat(64)}]};
  const h={hash:blockHash,number:"0x3",timestamp:"0x22",transactions:[hash]};
  const step={to:tx.to,nonce:1,dataHash:keccak256(tx.data)};
  const verify=(a={},b={},c={})=>validateReceipt({...t,...a},{...r,...b},{...h,...c},hash,step,owner);
  assert.equal(verify().block,3);
  for(const changes of [{from:expected.keeper},{to:expected.gem},{input:"0x"},{value:"0x1"},{nonce:"0x2"},{chainId:"0x1"}])
    assert.throws(()=>verify(changes));
  assert.throws(()=>verify({},{logs:[]}));
  assert.throws(()=>verify({},{status:"0x0"}));
  assert.throws(()=>verify({},{},{transactions:[]}));
  assert.throws(()=>verify({},{},{hash}));
  requireQuotes(quotes);
  for(const hkt of [null,"0","-0.1"])assert.throws(()=>requireQuotes([...quotes.slice(0,2),{gem:"9",hkt}]));
});
test("method limits are independent per endpoint and retry only rate limiting",async()=>{
  let now=0,attempts=0;
  const limit=limiter(()=>now,async ms=>{now+=ms});
  const call=()=>now;
  assert.equal(await limit("a",6,call),0);
  assert.equal(await limit("a",6,call),0);
  assert.equal(await limit("b",6,call),0);
  assert.equal(await limit("a",1,call),1100);
  await limit("a",2,()=>{if(!attempts++)throw Error("20/second request limit reached")});
  assert.equal(attempts,2);
  await assert.rejects(limit("b",3,()=>{attempts++;throw Error("unexpected data")}));
  assert.equal(attempts,3);
});
test("simulated browser cannot send before checkbox or send a second time",async t=>{
  const {act}=fixture(t),els=new Map(),sent=[];
  const $=id=>{
    if(!els.has(id))els.set(id,{value:"0",add(){},replaceChildren(){}});
    return els.get(id);
  };
  const ethereum={request:async({method,params})=>{
    if(method==="eth_chainId")return "0xdef1";
    if(method==="eth_requestAccounts"||method==="eth_accounts")return [owner];
    if(method==="eth_getTransactionCount")return "0x1";
    if(method==="eth_sendTransaction"){sent.push(...params);return hash}
    throw Error("Unexpected request");
  }};
  const client=readFileSync(new URL("./mainnet-open-client.js",import.meta.url),"utf8");
  runInNewContext(client,{document:{getElementById:$,createElement:()=>({})},Event:class{},Option:class{},
    window:{ethereum,addEventListener(){},dispatchEvent(){}},fetch:async(path,{body})=>{
      const value=await act(path,JSON.parse(body));
      return {ok:true,json:async()=>value};
    }});
  await new Promise(done=>setImmediate(done));
  await $("review").onclick();
  await $("send").onclick();
  assert.equal(sent.length,0);
  $("agree").checked=true;$("agree").onchange();
  await Promise.all([$("send").onclick(),$("send").onclick()]);
  await $("send").onclick();
  assert.equal(JSON.stringify(sent),JSON.stringify([{from:owner,to:tx.to,data:tx.data,value:"0x0",chainId:"0xdef1",nonce:"0x1"}]));
  assert.equal((await act("/status",{})).done.hash,hash);
});
