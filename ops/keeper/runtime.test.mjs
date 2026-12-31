import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,writeFileSync,readdirSync,rmSync,statSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {inspect,quicknet,service,settings} from "./runtime.mjs";

const now=()=>1800000000;
const hex=v=>"0x"+v.toString(16);
const head={number:hex(99111),hash:"0x"+"bd".repeat(32),timestamp:hex(now()-3)};
const read=async (url,calls)=>calls.map(([m])=>{
  if(m==="eth_chainId")return hex(57073);
  assert.equal(m,"eth_getBlockByNumber");
  return head;
});
const mock=(signatures=["aa","aa","bb"])=>async(url,options)=>{
  assert.equal(options.redirect,"error");
  const x=new URL(url);
  const i=["api.drand.sh","api2.drand.sh","api3.drand.sh"].indexOf(x.host);
  return {ok:true,json:async()=>({round:Number(x.pathname.split("/").at(-1)),signature:signatures[i].repeat(48)})};
};
const fixture={config:{},read,now,fetchImpl:mock()};
function folder(t){
  const path=mkdtempSync(join(tmpdir(),"ink-monitor-"));
  t.after(()=>rmSync(path,{recursive:true,force:true}));
  return path;
}

test("prelaunch confirms both heads and Quicknet, cannot authorize anything",async()=>{
  const calls=[];
  const {health}=await inspect({...fixture,read:async (node,req)=>{
    calls.push([node,req.at(-1)[1]]);
    return read(node,req);
  }});
  assert.equal(health.status,"ok");
  assert.equal(health.block,99111);
  assert.equal(health.quicknet,"ok");
  assert.equal(health.readOnly,true);
  assert.equal(health.executable,false);
  assert.equal(health.delivery,"disabled");
  assert.equal(health.reference,false);
  assert.equal(new Set(calls.map(x=>x[0])).size,2);
  assert.deepEqual(calls.map(x=>x[1]),["latest","latest",head.number,head.number]);
});
test("disagreement, stale heads or a reorg cannot produce a healthy heartbeat",async()=>{
  for(const header of [{...head,hash:"0x"+"44".repeat(32)},{...head,timestamp:hex(now()-130)}]){
    const {health}=await inspect({...fixture,read:async (url,calls)=>calls.length===2?read(url,calls):[header]});
    assert.equal(health.status,"degraded");
    assert.deepEqual(health.active,["rpc"]);
  }
  for(const list of [["aa","bb","cc"],["00","00","bb"],["aa","aa","aa"].map(()=>null)])
    await assert.rejects(quicknet(123,mock(list)));
  await assert.rejects(quicknet(123,async()=>({ok:true,json:async()=>({round:124,signature:"aa".repeat(48)})})));
});
test("undelivered notifications retry, reminders deduplicate and recovery is explicit",async()=>{
  const off={...fixture,fetchImpl:mock(["aa","bb","cc"])};
  const seen=[];
  const delivery=status=>events=>{seen.push(events.map(e=>e.kind));return {status};};
  const a=await inspect({...off,send:delivery("failed")});
  assert.equal(a.checkpoint,null);
  const b=await inspect({...off,previous:a.checkpoint,send:delivery("delivered")});
  const c=await inspect({...off,previous:b.checkpoint,send:delivery("empty")});
  const d=await inspect({...fixture,previous:c.checkpoint,send:delivery("delivered")});
  assert.equal(d.health.status,"ok");
  assert.deepEqual(seen,[["opened"],["opened"],[],["recovered"]]);
});
test("configuration mistakes cannot silently switch to another mode",t=>{
  for(const name of ["telegram","reference","observer"]){
    const dir=folder(t);
    assert.equal(settings(dir).observer,undefined);
    writeFileSync(join(dir,name+".json"),'{"enabled":true}',{mode:0o600});
    assert.throws(()=>settings(dir));
  }
});
test("single cycle writes only a heartbeat and scoped alert state, never the Telegram credential",async t=>{
  const dir=folder(t),credentials=folder(t),controller=new AbortController();
  const token="123456:"+("Z".repeat(37));
  writeFileSync(join(credentials,"telegram.json"),JSON.stringify({enabled:true,token,chatId:"7011"}),{mode:0o600});
  await service({dir,credentials,now,signal:controller.signal,cycle:async opts=>{
    controller.abort();
    assert.equal(opts.referenceDue,true);
    assert.equal(opts.config.telegram.token,token);
    return inspect({...fixture,...opts,send:()=>({status:"empty"})});
  }});
  assert.equal(readdirSync(dir).length,2);
  for (const path of readdirSync(dir)){
    if(process.platform!=="win32")assert.equal(statSync(join(dir,path)).mode & 0o777,0o600);
    const row=readFileSync(join(dir,path),"utf8");
    assert.ok(!row.includes(token) && !row.includes("7011"));
  }
  const heartbeat=JSON.parse(readFileSync(join(dir,"health.json")));
  assert.equal(heartbeat.pid,process.pid);
  assert.equal(heartbeat.updatedAt,now());
  assert.equal(heartbeat.telegram,true);
  assert.equal(heartbeat.status,"ok");
});
