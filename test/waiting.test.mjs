import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {AbiCoder,getAddress,id,keccak256,ZeroAddress,ZeroHash} from "ethers";
import {buildWaiting,parseWaitingRecord,validateWaiting,waitingPage} from "../scripts/build-waiting.mjs";

const hkt="0xcf010BA185Fd6ee6027b141e2C32614D673f8258";
const hook="0x8C7bcD647CC0A0fC98bee8574D602Be5BC9b7fFf";
const gem=getAddress("0x"+id("offline unit test").slice(-40));
const abi=AbiCoder.defaultAbiCoder();

// Test-only inputs. Never use these values to publish a site.
function example(token=gem) {
  const [currency0,currency1]=[token,hkt].sort((a,b)=>BigInt(a)<BigInt(b)?-1:1);
  const pool={currency0,currency1,fee:0,tickSpacing:60,hooks:hook};
  pool.id=keccak256(abi.encode(["tuple(address,address,uint24,int24,address)"],[Object.values(pool)]));
  return {chainId:57073,gem:token,pool,launchTx:id("test receipt"),blockNumber:60000001,
    reviewedAt:"2026-01-01T10:00:00Z",miningOpen:false,reviewed:true};
}
function informationOnly(html) {
  assert.match(html,/Mining is closed/);
  assert.match(html,/zero HKT/);
  assert.match(html,/unable to sell GEM/);
  assert.match(html,/not accepting deposits/);
  assert.match(html,/script-src 'none'/);
  assert.match(html,/connect-src 'none'/);
  assert.doesNotMatch(html,/\{\{|<\s*(script|button|form|input|iframe|object|embed)\b|\bon\w+=|\$\d|Sepolia|Privy|wallet_switch|eth_send|rpc-|[.]mjs/iu);
  for(const [,file] of html.matchAll(/(?:src|href)="\.\/assets\/([^"]+)"/g)){
    assert.match(file,/^[a-z-]+\.((png)|(svg))$/);
    assert.ok(readFileSync(new URL("../frontend/assets/"+file,import.meta.url)).length);
  }
}

test("offline demo never asserts issuance, invents a GEM address or sends readers to a market",()=>{
  const html=waitingPage(null);
  informationOnly(html);
  assert.match(html,/Offline preview/);
  assert.match(html,/No launch confirmed/);
  assert.doesNotMatch(html,/GEM issued|<a\b|Official launch record/);
  assert.deepEqual(html.match(/0x[0-9A-Fa-f]+/g),[hkt]);
});

test("reviewed records show full public evidence on the Ink explorer only",()=>{
  for(const token of [getAddress("0x12"+"ab".repeat(19)),getAddress("0xf1"+"bc".repeat(19))]) {
    const record=example(token);
    assert.deepEqual(validateWaiting(record),record);
    const html=waitingPage(record);
    informationOnly(html);
    assert.match(html,/Official launch record/);
    assert.ok(html.includes(record.pool.id));
    assert.ok(html.includes(record.reviewedAt));
    assert.deepEqual([...html.matchAll(/<a href="([^"]+)"/g)].map(m=>m[1]),
      ["/address/"+token,"/address/"+hkt,"/tx/"+record.launchTx,"/block/"+record.blockNumber]
        .map(url=>"https://explorer.inkonchain.com"+url));
  }
});

test("wrong chain, unreviewed, invalid timestamp, open mining and unrecognized input cannot build",()=>{
  const record=example();
  assert.deepEqual(validateWaiting({...record,reviewedAt:"2026-01-01T10:00:00.123Z"}).gem,gem);
  for(const change of [{chainId:763373},{chainId:"57073"},{reviewed:false},{miningOpen:true},
    {miningOpen:"false"},{launchTx:"0x01"},{launchTx:ZeroHash},{launchTx:record.pool.id},
    {blockNumber:0},{blockNumber:1.25},{blockNumber:"1"},{reviewedAt:"2026-02-31T10:00:00Z"},
    {reviewedAt:"tomorrow"},{reviewedAt:"2999-01-01T00:00:00Z"},{price:4},{wallet:"unexpected"},
    {explorer:"https://example.invalid"},{pool:null},{syntheticDemo:true}]) {
    assert.throws(()=>waitingPage({...record,...change}));
  }
  const {reviewed,...missing}=record;
  assert.throws(()=>waitingPage(missing));
  for(const args of [[],["--publish"],["--demo","--input","a.json"],["--input","not-a-record.txt"]]) {
    assert.throws(()=>buildWaiting(args));
  }
});

test("wrong address, altered pool parameters or ID, incompatible hook and placeholders are rejected",()=>{
  const record=example(),pool=record.pool;
  for(const token of [ZeroAddress,hkt,hook,"0x"+"5".repeat(40),"0x3fdd1b1592c50d998a19d881195efe795c631ecb"]){
    assert.throws(()=>validateWaiting(example(token)));
  }
  assert.throws(()=>validateWaiting({...record,gem:'"><script>'}));
  for(const change of [{currency0:pool.currency1,currency1:pool.currency0},{currency1:ZeroAddress},
    {fee:1},{fee:1000001},{fee:"0"},{tickSpacing:0},{tickSpacing:32768},{tickSpacing:20},
    {hooks:hkt},{id:ZeroHash},{id:record.launchTx},{other:"extra"}]) {
    assert.throws(()=>validateWaiting({...record,pool:{...pool,...change}}));
  }
});

test("public JSON parser accepts UTF-8 with a BOM and rejects duplicate or hidden keys",()=>{
  const record=example();
  const json=JSON.stringify(record,null,2);
  assert.deepEqual(validateWaiting(parseWaitingRecord("\uFEFF"+json)),record);
  for (const raw of ["null","invalid",json.replace("{",'{ "chainId":763373,'),
    json.replace("chainId","chain\\u0049d")]){
    assert.throws(()=>parseWaitingRecord(raw));
  }
});
