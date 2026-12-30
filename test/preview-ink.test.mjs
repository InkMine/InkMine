import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {once} from "node:events";
import {previewSnapshot,servePreview,verifyPreviewConfig} from "../scripts/preview-ink.mjs";

const network=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const now=1_800_000_000_000;
const hash="0x"+"1".repeat(64);

// Synthetic values are confined to this file. No network or build artifacts needed.
function fixture() {
  const report={
    chainId:57073,status:"BLOCKED",mode:"read-only",block:1200,blockHash:hash,time:new Date(now).toISOString(),
    policy:{pair:"GEM/HKT",quoteToken:network.hkt,routes:structuredClone(network.routes),targetPriceUsdc:"4"},
    hookit:{pairs:{HKT:true}},
    tokens:{USDC:{address:network.usdc,decimals:6},HKT:{address:network.hkt,decimals:18},
      QUOTRON:{address:network.quotron,decimals:18}},
    hktSpotUSDC:0.007,indicativeFromOneUSDC:{HKT:"135.2",viaETH:"0.0006",QUOTRON:"0.00025",GEM:null}
  };
  const calls=[];
  const response=["0xdef1",{number:"0x4b0",hash,timestamp:"0x"+(now/1000).toString(16)}];
  const options={preflight:async()=>report,clock:()=>now,
    read:async(url,list)=>{calls.push({url,list});return response;}};
  return {report,options,calls,response};
}

test("only the disabled production config and intended Ink routes pass",()=>{
  verifyPreviewConfig(network);
  for (const override of [{chainId:763373},{chainId:31337},{mock:true},{environment:"local"},
    {allowLocalMiner:true},{enabled:true},{ready:true},{rpcUrl:"http://127.0.0.1:8545"},
    {gameToken:network.hkt},{mine:network.usdc},{vault:network.quotron},{deploymentFile:"test.json"},
    {rpcUrlSecondary:network.rpcUrl},{hkt:network.quotron},{routes:{...network.routes,prizeVault:["USDC","HKT","ETH","QUOTRON"]}}]){
    assert.throws(()=>verifyPreviewConfig({...network,...override}));
  }
});

test("both RPCs attest the same block. Proposed GEM value and vault balance stay absent",async()=>{
  const {options,calls}=fixture();
  const data=await previewSnapshot(options);
  assert.equal(data.status,"BLOCKED");
  assert.equal(data.gemSpotUSDC,null);
  assert.equal(data.prizeVaultBalance,null);
  assert.equal(data.quotronForOneUSDC,"0.00025");
  assert.equal(data.hktSpotUSDC,0.007);
  assert.ok(!JSON.stringify(data).includes("targetPriceUsdc"));
  assert.deepEqual(calls.map(({url})=>url),[network.rpcUrl,network.rpcUrlSecondary]);
  for(const {list} of calls) assert.deepEqual(list,[["eth_chainId"],["eth_getBlockByNumber","0x4b0",false]]);
});

test("wrong chain, asset mismatch, test reports or an unverified GEM quote withhold prices",async()=>{
  for (const change of [
    r=>r.chainId=763373,r=>r.mode="mock",r=>r.status="READY",r=>r.hookit.pairs.HKT=false,
    r=>r.tokens.QUOTRON.address=network.usdc,r=>r.tokens.HKT.decimals=6,r=>r.policy.pair="GEM/USDT0",
    r=>r.policy.routes.buyback=["USDC","GEM"],r=>r.indicativeFromOneUSDC.GEM="4",
    r=>r.indicativeFromOneUSDC.QUOTRON="0.0",r=>r.hktSpotUSDC=Infinity,r=>r.blockHash="0x"+"0".repeat(64)
  ]){
    const {report,options,calls}=fixture();
    change(report);
    await assert.rejects(previewSnapshot(options));
    assert.equal(calls.length,0);
  }
});

test("stale data, future time and RPC divergence fail closed",async()=>{
  const {options,response}=fixture();
  for (const offset of [180001,-10001]) {
    await assert.rejects(previewSnapshot({...options,clock:()=>now+offset}),/Stale/);
  }
  for (const other of [
    ["0x7a69",response[1]],[response[0],{...response[1],hash:"0x"+"2".repeat(64)}],
    [response[0],{...response[1],number:1201}],[response[0],{...response[1],timestamp:now/1000-1}]
  ]){
    await assert.rejects(previewSnapshot({...options,read:async url=>url===network.rpcUrl?response:other}),/disagreement/);
  }
});

test("one transport retry stays on the original provider and height, both providers are required",async()=>{
  const {options,response}=fixture();
  let attempts=0;
  const read=async(url,list)=>{
    if(url===network.rpcUrl) return response;
    assert.equal(url,network.rpcUrlSecondary);
    assert.equal(list[1][1],"0x4b0");
    if(++attempts!==2) throw new TypeError("fetch failed");
    return response;
  };
  assert.equal((await previewSnapshot({...options,read})).block,1200);
  assert.equal(attempts,2);
  await assert.rejects(previewSnapshot({...options,read}),/could not confirm/);
  assert.equal(attempts,4);
});

test("loopback server has no app, deployment, write, wallet or fallback route",async t=>{
  const {options}=fixture();
  let offline=false;
  const server=servePreview(async()=>{
    if (offline) throw Error("private diagnostic detail");
    return previewSnapshot(options);
  });
  t.after(()=>{server.close();server.closeAllConnections();});
  await once(server,"listening");
  assert.equal(server.address().address,"127.0.0.1");
  const url="http://127.0.0.1:"+server.address().port;
  const res=await fetch(url);
  assert.equal(res.status,200);
  assert.match(res.headers.get("content-security-policy"),/script-src 'none'; connect-src 'none'/);
  assert.equal(res.headers.get("cache-control"),"no-store");
  const html=await res.text();
  assert.match(html,/0.00025 QUOTRON/);
  assert.match(html,/USDC → ETH → QUOTRON/);
  assert.match(html,/Awaiting a verified GEM\/HKT market/);
  assert.doesNotMatch(html,/<(?:script|form|button|input)\b|faucet|Privy|Sepolia|wallet_switch/i);
  for (const [,file] of html.matchAll(/(?:src|href)="([^"]+)"/g)){
    assert.ok(file.startsWith("/"));
    const asset=await fetch(url+file);
    assert.equal(asset.status,200,file);
    assert.ok((await asset.arrayBuffer()).byteLength>0);
  }
  for (const path of ["/app.js","/config.json","/deployments/ink-sepolia.json","/?chainId=763373","/rpc","/wallet.js"]){
    assert.equal((await fetch(url+path)).status,404,path);
  }
  assert.equal((await fetch(url,{method:"POST"})).status,405);
  offline=true;
  const unavailable=await fetch(url);
  assert.equal(unavailable.status,503);
  const failure=await unavailable.text();
  assert.match(failure,/Market data withheld/);
  assert.doesNotMatch(failure,/0.00025|private diagnostic detail|0.007/);
});
