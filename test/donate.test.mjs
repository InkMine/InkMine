import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Interface} from "ethers";
import donor from "../frontend/donate-preview/donate.js";
const {abi,limits,units,format,readDonation,previewDonation}=donor;
const now=1800000000;
const address=i=>"0x"+String(i).repeat(40);
function sample(kind) {
  return {kind,chainId:57073,account:address(1),mine:address(2),vault:address(3),
    timestamp:now,block:10,closesAt:BigInt(now+60),endBlock:70n,roundOpen:true,
    paused:false,retired:false,settling:false,refunding:false,jackpotDrawOpen:false,
    room:limits(kind)[1],limits:limits(kind),quotron:0n};
}

test("18 decimal parser rejects ambiguous input, unrounded oversize and malformed amounts",()=>{
  assert.equal(units("0.000000000000000001"),1n);
  assert.equal(format(1n),"0.000000000000000001");
  for(const text of ["","-1","1e-4","+1","1.","0.0000000000000000001",1," 1","1,000","01",".1"]){
    assert.equal(units(text),null);
  }
});

test("each pool enforces its exact minimum, single maximum and daily totals",()=>{
  const expected=[["0.01","10","20","100"],["1","10000","20000","100000"],["0.0001","0.1","0.2","1"]];
  for(const kind of [0,1,2]){
    const s=sample(kind);
    const [min,max]=s.limits;
    assert.deepEqual(s.limits.map(format),expected[kind]);
    for(const amount of [min,min+1n,max]) {
      const quote=previewDonation(kind,format(amount),s,now);
      assert.equal(quote.ok,true);
      assert.equal(quote.executable,false);
      assert.equal(quote.amount,amount);
      assert.equal(quote.spender,s.vault);
      assert.equal(quote.target,s.mine);
      assert.equal(quote.destination,kind===2?"QUOTRON draw":"Motherlode");
    }
    const capped={...s,room:max-1n};
    assert.equal(previewDonation(kind,format(max),capped,now).ok,false);
    assert.equal(previewDonation(kind,format(max-1n),capped,now).ok,true);
    for(const amount of [min-1n,max+1n])assert.equal(previewDonation(kind,format(amount),s,now).ok,false);
  }
});

test("closed by timestamp or block, paused, retired, refunding, settling or stale data withhold both steps",()=>{
  const s=sample(0);
  for(const change of [{closesAt:BigInt(now)},{endBlock:10n},{retired:true},{paused:true},{settling:true},
    {refunding:true},{room:0n},{room:s.room+1n},{kind:1},{chainId:763373},{timestamp:now-21},{timestamp:now+4},
    {vault:s.mine},{roundOpen:undefined},{limits:limits(1)}]){
    const result=previewDonation(0,"1",{...s,...change},now);
    assert.equal(result.ok,false);
    assert.equal(result.spender,undefined);
    assert.equal(result.room,0n);
  }
  assert.equal(previewDonation(0,"1",{...s,roundOpen:false,closesAt:0n,endBlock:0n},now).ok,true);
  assert.equal(previewDonation(0,"1",{...s,demo:true},now).spender,null);
});

test("only QUOTRON closes on a full vault or open draw",()=>{
  for(const patch of [{jackpotDrawOpen:true},{quotron:units("1")},{quotron:units("1.1")}]){
    for(const k of [0,1,2]){
      assert.equal(previewDonation(k,format(limits(k)[0]),{...sample(k),...patch},now).ok,k!==2);
    }
  }
  assert.equal(previewDonation(2,"0.1",{...sample(2),quotron:units("1")-1n},now).ok,true);
});

function readerFixture(){
  const s=sample(1);
  const head={number:s.block,timestamp:s.timestamp,hash:"0x"+"ff".repeat(32)};
  const provider={getNetwork:async()=>({chainId:57073n}),getBlock:async()=>head};
  const read=value=>(...args)=>{assert.deepEqual(args.at(-1),{blockTag:10});return value;};
  const mine={target:s.mine,prizeVault:read(s.vault)};
  for(const name of ["closesAt","endBlock","paused","retired","settling","refunding","roundOpen","jackpotDrawOpen"])mine[name]=read(s[name]);
  const vault={target:s.vault,mine:read(s.mine),limits:read(s.limits),quotronBalance:read(0n),
    donationRoom:(kind,account,opts)=>{assert.equal(kind,1);assert.equal(account,s.account);return read(s.room)(opts);}};
  return {kind:1,provider,mine,vault,account:s.account,expectedVault:s.vault,expectedMine:s.mine};
}
test("read-only ABI pins every call and verifies chain, bindings, limits and block identity",async()=>{
  for(const source of [abi.mine,abi.vault]) {
    assert.ok(new Interface(source).fragments.every(fn=>fn.stateMutability==="view"));
  }
  assert.deepEqual(await readDonation(readerFixture()),sample(1));
  for(const change of [
    f=>f.provider.getNetwork=async()=>({chainId:763373n}),
    f=>f.expectedVault=f.expectedMine,f=>f.mine.prizeVault=()=>address(8),f=>f.vault.mine=()=>address(7),
    f=>f.vault.limits=()=>limits(0),
    f=>f.provider.getBlock=async tag=>({timestamp:now,number:10,hash:"0x"+(tag==="latest"?"01":"02").repeat(32)})]){
      const f=readerFixture();change(f);await assert.rejects(readDonation(f));
  }
});

test("offline page has no signing API, transaction submission or form",()=>{
  const files=["index.html","donate.js","preview.js"].map(file=>readFileSync(new URL("../frontend/donate-preview/"+file,import.meta.url),"utf8"));
  assert.match(files[0],/connect-src 'none'/);
  assert.match(files[0],/Approve exact amount/);
  assert.match(files[0],/Spender · <code>PrizeVault/);
  assert.doesNotMatch(files.join("\n"),/<form|window.ethereum|fetch\(|eth_requestAccounts|personal_sign|sendTransaction|\.approve\(|\.donate\(/i);
});
