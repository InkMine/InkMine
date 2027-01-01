import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {parseArgs,sample,summarize} from "../scripts/probe-ink.mjs";
import {report} from "../ops/probe.mjs";

const time = 1750000000;
const proof = "8d2c8bbc37170dbacc5e280a21d4e195cff5f32a19fd6a58633fa4e4670478b5fb39bc13dd8f8c4372c5a76191198ac5";
const hex = n=>"0x"+n.toString(16);
const rpc = ["rpc-gel.inkonchain.com","ink-rpc.publicnode.com"];
const mirrors = ["api.drand.sh","api2.drand.sh","api3.drand.sh"];
function fixture(options={}) {
  const calls = [];
  const request = async (url,init)=>{
    const {hostname} = new URL(url);
    const payload = init.body && JSON.parse(init.body);
    calls.push({url,hostname,payload,init});
    if (init.method==="GET") {
      if (options.timeout && hostname===mirrors[0]) throw new DOMException("Request expired","TimeoutError");
      if (options.limit && hostname===mirrors[1]) return {ok:false,status:429};
      return {ok:true,json:async()=>({round:20791007,signature:proof,...options.beacon})};
    }
    const index = rpc.indexOf(hostname);
    if (index===1 && options.denied) return {ok:false,status:403};
    let result;
    if (payload.method==="eth_chainId") result=hex(index===0 && options.wrongChain ? 1 : 57073);
    else {
      const [tag] = payload.params;
      const height = tag==="latest" ? (options.heights ?? [110,108])[index] : Number(tag);
      result = {number:hex(height),timestamp:hex(time-(options.age ?? 3)),
        hash:"0x"+(height+(index && options.disagree ? 1 : 0)).toString(16).padStart(64,"0")};
      if (options.ignoreTag && tag!=="latest") result.number=hex(height+1);
      if (options.nullHead && index===1) result=null;
    }
    return {ok:true,json:async()=>({id:1,jsonrpc:"2.0",result})};
  };
  return {calls,request,run:()=>sample(request,()=>time*1000)};
}

test("the one-shot CLI emits named Gelato and PublicNode samples in its journal JSON",()=>{
  const cli=new URL("../ops/probe.mjs",import.meta.url);
  const script=[
    "const {time,proof,rpc}="+JSON.stringify({time,proof,rpc})+";",
    "const hex="+hex.toString()+";",
    "Date.now=()=>time*1000;",
    "globalThis.fetch=("+fixture.toString()+")().request;",
    "await import("+JSON.stringify(cli.href)+");"
  ].join("\n");
  const result=spawnSync(process.execPath,["--input-type=module","-e",script,fileURLToPath(cli)],{
    env:{SystemRoot:process.env.SystemRoot??""},windowsHide:true,timeout:10000,encoding:"utf8"
  });
  assert.equal(result.status,0,result.stderr);
  const prefix="inkmine-probe ";
  assert(result.stdout.startsWith(prefix));
  const row=JSON.parse(result.stdout.slice(prefix.length));
  assert.equal(row.ok,true);
  assert.deepEqual(row.heads.map(h=>h.host),rpc);
  assert.deepEqual(Object.keys(row.commonBlock.hashes).sort(),[...rpc].sort());
});

test("CLI defaults to one pass with bounded sample counts and no URL overrides",()=>{
  assert.deepEqual(parseArgs([]),{samples:1,interval:60});
  assert.deepEqual(parseArgs(["--samples","289","--interval","300"]),{samples:289,interval:300});
  for(const args of [["--samples","290"],["--samples","0"],["--samples","1.5"],["--samples"],
    ["--interval","0"],["--interval","14"],["--interval","301"],["--samples","2","--samples","1"],
    ["--url","https://example.invalid"],["--chainId","1"],["--interval","1e2"]])
    assert.throws(()=>parseArgs(args),/probe-ink/);
});

test("only pinned official endpoints are used, with a single same-height lookup on the leading RPC", async()=>{
  const {run,calls}=fixture();
  const row=await run();
  assert.equal(row.ok,true);
  assert.equal(row.commonBlock.height,108);
  assert.equal(row.commonBlock.heightGap,2);
  assert.equal(row.heads[1].ageSeconds,3);
  assert.equal(calls.length,8);
  const tagged=[];
  for(const {url,hostname,payload,init} of calls) {
    assert.equal(init.redirect,"error");
    assert.equal(init.credentials,"omit");
    assert.ok(init.signal instanceof AbortSignal);
    if(init.method==="GET") {
      assert.ok(mirrors.includes(hostname));
      assert.equal(url,"https://"+hostname+"/v2/beacons/quicknet/rounds/20791007");
    } else {
      assert.ok(rpc.includes(hostname));
      assert.equal(url,"https://"+hostname);
      assert.equal(init.method,"POST");
      assert.ok(["eth_chainId","eth_getBlockByNumber"].includes(payload.method));
      if (payload.method==="eth_chainId") assert.deepEqual(payload.params,[]);
      else {
        assert.equal(payload.params[1],false);
        if (payload.params[0]!=="latest") tagged.push([hostname,payload.params[0]]);
      }
    }
  }
  assert.deepEqual(tagged,[[rpc[0],"0x6c"]]);
});

test("same-height conflicts, ignored block tags, stale or future timestamps cannot pass",async()=>{
  const clash=fixture({heights:[110,110],disagree:true});
  assert.equal((await clash.run()).commonBlock.error,"Block hash mismatch");
  assert.equal(clash.calls.length,7);
  for(const options of [{ignoreTag:true},{disagree:true},{nullHead:true},{age:31},{age:-6}]) {
    const row=await fixture(options).run();
    assert.equal(row.ok,false);
    assert.equal(summarize([row]).status,"degraded");
  }
});

test("reject the wrong chain before requesting its blocks, and keep the other measurements",async()=>{
  const {run,calls}=fixture({wrongChain:true});
  const row=await run();
  assert.equal(row.heads[0].ok,false);
  assert.equal(row.heads[1].ok,true);
  assert.equal(row.commonBlock.ok,false);
  assert.equal(row.quicknet.every(r=>r.ok),true);
  assert.equal(calls.filter(c=>c.hostname===rpc[0]).length,1);
  assert.equal(summarize([row]).heads[0].p95LatestMs,null);
});

test("Quicknet must return the pinned round and exact public fixture",async()=>{
  for (const beacon of [{signature:"a".repeat(96)},{round:20791006}]) {
    const row=await fixture({beacon}).run();
    assert.equal(row.ok,false);
    assert.equal(row.quicknet.some(r=>r.ok),false);
    assert.equal(row.commonBlock.ok,true);
    assert.equal(summarize([row]).quicknet[0].p95Ms,null);
  }
});

test("p95 uses nearest rank on successes while timeouts and rate limits lower success rates",async()=>{
  const rows = [];
  for (let i=1;i<=20;i++) {
    const row=await fixture({timeout:i===20,limit:i===20}).run();
    row.heads[0].latest.ms=i;
    row.quicknet[0].ms=i;
    rows.push(row);
  }
  const report=summarize(rows);
  assert.equal(report.successPercent,95);
  assert.equal(report.heads[0].p95LatestMs,19);
  assert.equal(report.quicknet[0].successPercent,95);
  assert.equal(report.quicknet[0].p95Ms,19);
  assert.equal(report.quicknet[2].successPercent,100);
  assert.equal(report.last.quicknet[0].error,"timeout");
  assert.equal(report.last.quicknet[1].error,"HTTP 429");
});

function previousPair(sample) {
  const old=structuredClone(sample),qnd="rpc-qnd.inkonchain.com";
  old.heads[1].host=qnd;
  old.heads[1].latest.ms=900;
  old.commonBlock.hashes[qnd]=old.commonBlock.hashes[rpc[1]];
  delete old.commonBlock.hashes[rpc[1]];
  return old;
}

test("old QND journal data never counts as a PublicNode observation or healthy common block",async()=>{
  const current=await fixture().run();
  const old=previousPair(current);
  const prior=summarize([old]);
  assert.equal(prior.status,"degraded");
  assert.equal(prior.rpcMismatchCount,1);
  assert.equal(prior.successes,0);
  assert.equal(prior.commonBlock.successes,0);
  assert.equal(prior.last.ok,false);
  assert.equal(prior.heads[1].host,rpc[1]);
  assert.equal(prior.heads[1].attempts,0);
  assert.equal(prior.heads[1].successes,0);
  assert.equal(prior.heads[1].p95LatestMs,null);
  assert.equal(prior.heads[1].successPercent,null);
  assert.equal(old.ok,true);
  current.heads[1].latest.ms=35;
  current.heads.reverse();
  const mixed=summarize([old,current]);
  assert.equal(mixed.status,"degraded");
  assert.equal(mixed.successPercent,50);
  assert.equal(mixed.heads[1].attempts,1);
  assert.equal(mixed.heads[1].successes,1);
  assert.equal(mixed.heads[1].p95LatestMs,35);
  assert.equal(summarize([current]).status,"ok");
});

test("unknown, duplicated or contradictory provider labels cannot report healthy",async()=>{
  const row=await fixture().run();
  const mislabeled=previousPair(row);
  mislabeled.heads[1].host=rpc[1];
  for(const invalid of [mislabeled,{...row,heads:[row.heads[0],row.heads[0]]},
    {...row,heads:row.heads.map(head=>({...head,host:undefined}))}]){
    const summary=summarize([invalid]);
    assert.equal(summary.status,"degraded");
    assert.equal(summary.heads[1].successes,0);
  }
});

test("a fresh PublicNode HTTP 403 cannot inherit a successful QND sample",async()=>{
  const row=await fixture({denied:true}).run();
  assert.equal(row.heads[1].chain.error,"HTTP 403");
  const result=summarize([previousPair(await fixture().run()),row]);
  assert.equal(result.status,"degraded");
  assert.equal(result.heads[1].attempts,1);
  assert.equal(result.heads[1].successPercent,0);
  assert.equal(result.heads[1].freshCount,0);
  assert.equal(result.commonBlock.successes,0);
});

test("a full five-minute journal window stays degraded until pre-migration samples age out",async()=>{
  const current=await fixture().run(),old=previousPair(current);
  const line=(sample,i)=>"inkmine-probe "+JSON.stringify({...sample,startedAt:new Date(time*1000-i*300000).toISOString()});
  const entries=Array.from({length:287},(_,i)=>line(current,286-i));
  const mixed=await report([line(old,287),...entries],time*1000);
  assert.equal(mixed.observedSlots,288);
  assert.equal(mixed.status,"degraded");
  assert.equal(mixed.rpcMismatchCount,1);
  assert.equal(mixed.heads[1].successes,287);
  const fresh=await report([line(old,288),line(current,287),...entries],time*1000);
  assert.equal(fresh.status,"ok");
  assert.equal(fresh.rpcMismatchCount,0);
  assert.equal(fresh.heads[1].successes,288);
});
