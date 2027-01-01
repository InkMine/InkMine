#!/usr/bin/env node
// Node 22, read-only. Fixed destinations and methods, no wallet or environment configuration.
import {setTimeout as sleep} from "node:timers/promises";
import {pathToFileURL} from "node:url";

const rpcHosts = ["rpc-gel.inkonchain.com", "ink-rpc.publicnode.com"];
const mirrors = ["api.drand.sh", "api2.drand.sh", "api3.drand.sh"];
const round = 20791007;
// Public sample from test/InkReadProbe.sol. Equality checks transport of a
// known proof. This is not a live beacon availability or BLS verification test.
const proof = "8d2c8bbc37170dbacc5e280a21d4e195cff5f32a19fd6a58633fa4e4670478b5fb39bc13dd8f8c4372c5a76191198ac5";
const usage = "node scripts/probe-ink.mjs [--samples 1..289] [--interval 15..300]";

export function parseArgs(args) {
  const options = {samples:1, interval:60};
  const seen = new Set();
  for (let i=0;i<args.length;i+=2) {
    const [flag, raw] = [args[i],args[i+1]];
    if (!["--samples","--interval"].includes(flag) || seen.has(flag) || !/^[1-9]\d{0,2}$/.test(raw))
      throw Error(usage);
    seen.add(flag);
    options[flag.slice(2)] = Number(raw);
  }
  if (options.samples>289 || options.interval<15 || options.interval>300) throw Error(usage);
  return options;
}

const rounded = value => Math.round(value*10)/10;
async function timed(read) {
  const start = performance.now();
  try {
    const value = await read();
    return {ok:true,ms:rounded(performance.now()-start),...value};
  } catch (error) {
    const reason = error.name==="TimeoutError" ? "timeout" : error.message;
    return {ok:false,ms:rounded(performance.now()-start),error:reason};
  }
}

async function json(request, url, options, timeout) {
  const response = await request(url,{...options,credentials:"omit",redirect:"error",signal:AbortSignal.timeout(timeout)});
  if (!response.ok) throw Error("HTTP "+response.status);
  return response.json();
}

function quantity(raw) {
  const value = Number(raw);
  if (typeof raw!=="string" || !/^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(raw) || !Number.isSafeInteger(value))
    throw Error("Invalid RPC quantity");
  return value;
}

async function rpc(request, host, method, params) {
  const data = await json(request,"https://"+host,{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})
  },9000);
  if (data?.id!==1 || data.jsonrpc!=="2.0" || data.error || data.result==null) throw Error("Invalid RPC reply");
  return data.result;
}

async function block(request, host, tag) {
  const raw = await rpc(request,host,"eth_getBlockByNumber",[tag,false]);
  const height = quantity(raw.number), timestamp = quantity(raw.timestamp);
  if (!height || !timestamp || (tag!=="latest" && quantity(tag)!==height) ||
      !/^0x[0-9a-f]{64}$/i.test(raw.hash)) throw Error("Invalid block");
  return {height,timestamp,hash:raw.hash.toLowerCase()};
}

async function readHead(request, host, now) {
  const chain = await timed(async()=>{
    const chainId = quantity(await rpc(request,host,"eth_chainId",[]));
    if (chainId!==57073) throw Error("Unexpected chain "+chainId);
    return {chainId};
  });
  if (!chain.ok) return {host,ok:false,chain};
  const latest = await timed(()=>block(request,host,"latest"));
  if (!latest.ok) return {host,ok:false,chain,latest};
  const ageSeconds = rounded(now()/1000-latest.timestamp);
  return {host,ok:true,chain,latest,ageSeconds,fresh:ageSeconds>=-5 && ageSeconds<=30};
}

async function compare(request, heads) {
  if (!heads.every(h=>h.ok)) return {ok:false,error:"Missing valid head"};
  const [low,high] = [...heads].sort((a,b)=>a.latest.height-b.latest.height);
  const height = low.latest.height;
  const heightGap = high.latest.height-height;
  const peer = heightGap ? await timed(()=>block(request,high.host,"0x"+height.toString(16))) : high.latest;
  if (!peer.ok) return {ok:false,height,heightGap,error:peer.error};
  const ok = peer.hash===low.latest.hash;
  return {ok,height,heightGap,hashes:{[low.host]:low.latest.hash,[high.host]:peer.hash},
    ...(!ok ? {error:"Block hash mismatch"} : {})};
}

export async function sample(request=fetch, now=Date.now) {
  const startedAt = new Date(now()).toISOString();
  const [heads,quicknet] = await Promise.all([
    Promise.all(rpcHosts.map(host=>readHead(request,host,now))),
    Promise.all(mirrors.map(async host=>({host,...await timed(async()=>{
      const data = await json(request,"https://"+host+"/v2/beacons/quicknet/rounds/"+round,{method:"GET"},3500);
      if (String(data?.round)!==String(round) || data.signature?.toLowerCase()!==proof)
        throw Error("Unexpected Quicknet proof");
    })})))
  ]);
  const commonBlock = await compare(request,heads);
  const ok = commonBlock.ok && heads.every(h=>h.fresh) && quicknet.every(q=>q.ok);
  return {startedAt,ok,heads,commonBlock,quicknet};
}

function p95(values) {
  if (!values.length) return null;
  return values.sort((a,b)=>a-b)[Math.ceil(values.length*0.95)-1];
}

function success(rows) {
  const count = rows.filter(row=>row.ok).length;
  return {attempts:rows.length,successes:count,successPercent:rows.length ? rounded(count*100/rows.length) : null};
}

function currentPair(row) {
  // A 24-hour journal can span an RPC migration. A position in the array is never a provider ID.
  const hashes = row.commonBlock?.hashes;
  return Array.isArray(row.heads) && row.heads.length===rpcHosts.length &&
    rpcHosts.every(host=>row.heads.some(head=>head?.host===host)) &&
    (hashes===undefined || hashes && Object.keys(hashes).length===rpcHosts.length &&
      rpcHosts.every(host=>Object.hasOwn(hashes,host)));
}

export function summarize(samples) {
  const measured = [];
  // Preserve the full window denominator. Discarding old samples outright could give a
  // mixed window 100% health even if only its most recent slot ever tested both hosts.
  const rows = samples.map(s=>{
    if (!currentPair(s)) return {...s,ok:false,commonBlock:{ok:false,error:"RPC pair changed or unverified"}};
    measured.push(s);
    return s;
  });
  const rpcMismatchCount = rows.length-measured.length;
  const heads = rpcHosts.map(host=>{
    const rows = measured.map(s=>s.heads.find(head=>head.host===host));
    const valid = rows.filter(r=>r.ok);
    return {host,...success(rows),freshCount:valid.filter(r=>r.fresh).length,
      p95ChainMs:p95(rows.filter(r=>r.chain.ok).map(r=>r.chain.ms)),
      p95LatestMs:p95(valid.map(r=>r.latest.ms)),p95AgeSeconds:p95(valid.map(r=>r.ageSeconds))};
  });
  const quicknet = mirrors.map((host,i)=>{
    const rows = samples.map(s=>s.quicknet[i]);
    return {host,...success(rows),p95Ms:p95(rows.filter(r=>r.ok).map(r=>r.ms))};
  });
  return {
    status:rows.every(s=>s.ok) ? "ok" : "degraded",startedAt:rows[0].startedAt,rpcMismatchCount,
    ...success(rows),heads,commonBlock:success(rows.map(s=>s.commonBlock)),
    quicknetRound:round,quicknet,last:rows.at(-1)
  };
}

async function main() {
  const {samples,interval} = parseArgs(process.argv.slice(2));
  const rows = [];
  for (let i=0;i<samples;i++) {
    const started = performance.now();
    const row = await sample();
    rows.push(row);
    if (samples>1) console.error("Sample",i+1,"of",samples,row.startedAt,row.ok ? "ok" : "degraded");
    if (i+1<samples) await sleep(Math.max(0,interval*1000-(performance.now()-started)));
  }
  const report = summarize(rows);
  console.log(JSON.stringify(report,null,2));
  if (report.status!=="ok") process.exitCode=2;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try { await main(); }
  catch (error) { console.error(error.message); process.exitCode=1; }
}
