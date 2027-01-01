import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import test from "node:test";
import {Interface,getAddress,id,toBeHex,toQuantity} from "ethers";
import {checkInkGas,offlineInkGas} from "../scripts/ink-gas.mjs";
import {loadArtifacts} from "../scripts/plan-ink.mjs";

const stamp=1800000000;
const fee=500000000000000n,base=1500000n;
const accounts=Object.fromEntries(["launcher","feeRecipient","owner","keeper"].map((k,i)=>[k,getAddress(toBeHex(i+101,20))]));
const abi=new Interface(["function launchFee() view returns(uint256)",
  "function getL1FeeUpperBound(uint256) view returns(uint256)","function getOperatorFee(uint256) view returns(uint256)"]);
const cli=fileURLToPath(new URL("../scripts/ink-gas.mjs",import.meta.url));
const word=n=>toBeHex(n,32);
const now=()=>stamp*1000;
const oracle="0x420000000000000000000000000000000000000f";

function fixture({balances={},modify,launchFee=fee,op=false}={}) {
  const seen=new Map();
  const read=async (url,calls)=>{
    if (!seen.has(url)) seen.set(url,[]);
    const log=seen.get(url);
    log.push(calls);
    const sequence=log.length;
    const secondary=url.includes("ink-rpc.publicnode.com");
    const result=calls.map(([method,first,tag])=>{
      if(method==="eth_chainId") return toQuantity(57073);
      if(method==="eth_getBlockByNumber") {
        const number=first==="latest" ? (secondary?104:100) : Number(first);
        return {number:toQuantity(number),timestamp:toQuantity(stamp-1),hash:id("block"+number),baseFeePerGas:toQuantity(base)};
      }
      assert.equal(tag,"0x62");
      if(method==="eth_getBalance") return toQuantity(balances[first]??0n);
      assert.equal(method,"eth_call");
      const fn=abi.parseTransaction({data:first.data});
      if(fn.name==="launchFee") return word(launchFee);
      assert.equal(first.to.toLowerCase(),oracle);
      if(fn.name==="getOperatorFee") return word(op?13n*fn.args[0]+5n:0n);
      assert.equal(fn.name,"getL1FeeUpperBound");
      return word(fn.args[0]*100000000n);
    });
    if(secondary) modify?.(sequence,result);
    return result;
  };
  return {seen,read};
}

test("default offline CLI prints only illustrative budget, never assumes wallet balances",()=>{
  const run=spawnSync(process.execPath,[cli],{encoding:"utf8"});
  assert.equal(run.status,0);
  const report=JSON.parse(run.stdout);
  assert.deepEqual(report,offlineInkGas());
  assert.equal(report.snapshot,null);
  assert.equal(report.allHaveEth,null);
  assert.equal(report.allCoverScenario,null);
  assert.equal(report.roles.keeper.sampleWholeActions,null);
  assert.equal(report.roles.deployer.actions.reduce((n,a)=>n+a.count,0),7);
  assert.equal(report.roles.dev.scenarioEth,"0.0005143072");
  assert.equal(report.roles.deployer.scenarioEth,"0.0000871216");
  assert.equal(report.roles.owner.scenarioEth,"0.0000030768");
  assert.equal(report.roles.keeper.scenarioEth,"0.000240768");
  assert.equal(spawnSync(process.execPath,[cli,"--broadcast"],{encoding:"utf8"}).status,1);
});

const contracts=["PrizeVault","InkV4Adapter","InkMainnetMine"];
const compiled=contracts.every(n=>existsSync(new URL("../out/"+n+".sol/"+n+".json",import.meta.url)));
test("CREATE allowances include compiled runtime deposit and padded init lengths",{skip:!compiled},()=>{
  const artifacts=loadArtifacts();
  const {actions}=offlineInkGas().roles.deployer;
  assert.deepEqual(actions.map(a=>a.operation),[...contracts.map(k=>"CREATE "+k),"bind","setMine","transfer","syncRewards"]);
  for(const [i,name] of contracts.entries()) {
    const code=artifacts[name];
    const size=(code.deployedBytecode.object.length-2)/2;
    const init=(code.bytecode.object.length-2)/2+32*[1,5,7][i];
    assert.ok(actions[i].unsignedBytes>=init+256,name+" init budget needs review");
    // A sanity check only. Constructor and child execution still need simulation.
    assert.ok(actions[i].gas>53000+16*init+200*size,name+" execution budget needs review");
  }
});

test("two nodes pin the common block, distinguish coverage and redact raw balance data",async()=>{
  const model=offlineInkGas().roles;
  const balances={
    [accounts.feeRecipient]:fee,[accounts.launcher]:BigInt(model.deployer.scenarioWei),
    [accounts.owner]:BigInt(model.owner.scenarioWei)/3n,[accounts.keeper]:BigInt(model.keeper.perActionWei)*19n+42n
  };
  const {read,seen}=fixture({balances});
  const report=await checkInkGas(accounts,read,now);
  assert.equal(report.status,"BLOCKED");
  assert.equal(report.snapshot.block,98);
  assert.equal(report.snapshot.blockHash,id("block98"));
  assert.equal(report.allHaveEth,true);
  assert.equal(report.allCoverScenario,false);
  assert.equal(report.roles.dev.coversFactoryFeeAlone,true);
  assert.equal(report.roles.dev.coversScenario,false);
  assert.equal(report.roles.deployer.coversScenario,true);
  assert.equal(report.roles.owner.coversOpeningAlone,true);
  assert.equal(report.roles.owner.coversScenario,false);
  assert.equal(report.roles.keeper.sampleWholeActions,"19");
  assert.equal(report.roles.keeper.coversScenario,false);
  assert.equal(report.roles.keeper.meetsDefaultAlertFloor,false);
  assert.equal(seen.size,2);
  for(const batches of seen.values()) {
    assert.equal(batches.length,4);
    assert.equal(batches[2].filter(([method])=>method==="eth_getBalance").length,4);
    assert.equal(batches[3][0][1],"0x62");
  }
  const output=JSON.stringify(report);
  for(const address of Object.values(accounts)) assert.ok(!output.toLowerCase().includes(address.toLowerCase()));
  assert.ok(!output.includes(String(balances[accounts.keeper])));
});

test("operator fees and updated direct launch fees count, large scenarios cannot authorize release",async()=>{
  const balances=Object.fromEntries(Object.values(accounts).map(a=>[a,10n**17n]));
  const {read}=fixture({balances,op:true,launchFee:fee+1n});
  const report=await checkInkGas(accounts,read,now);
  assert.equal(report.allCoverScenario,true);
  assert.equal(report.status,"BLOCKED");
  assert.equal(report.executable,false);
  assert.equal(report.assumptions.feeMatchesDraft,false);
  assert.equal(report.roles.dev.launchFeeWei,String(fee+1n));
  assert.equal(report.roles.keeper.operatorWei,String((13n*3000000n+5n)*20n));
  assert.equal(report.roles.keeper.meetsDefaultAlertFloor,true);
  const zero=await checkInkGas(accounts,fixture().read,now);
  assert.equal(zero.roles.keeper.hasEth,false);
  assert.equal(zero.roles.keeper.sampleWholeActions,"0");
});

test("wrong chain, stale blocks, reorg, disagreement and bad fees fail closed",async()=>{
  for(const [stage,change] of [
    [1,r=>r[0]="0x1"],[1,r=>r[1].number="0xff"],[1,r=>r[1].timestamp=toQuantity(stamp-91)],
    [2,r=>r[0].hash=id("other")],[2,r=>r[0].baseFeePerGas="0x1234"],
    [3,r=>r[1]="0x3"],[3,r=>r[0]=word(2)],[3,r=>r[5]=word(123)],
    [3,r=>r.pop()],[4,r=>r[0].hash=id("reorg")],[4,r=>r[0].number="0xff"]
  ]) {
    const {read}=fixture({modify:(i,result)=>{if(i===stage) change(result);}});
    await assert.rejects(checkInkGas(accounts,read,now));
  }
  await assert.rejects(checkInkGas(accounts,fixture({launchFee:0n}).read,now),/pricing/);
  await assert.rejects(checkInkGas({...accounts,keeper:null},fixture().read,now),/four/);
  await assert.rejects(checkInkGas({...accounts,keeper:accounts.owner},fixture().read,now),/Unavailable/);
  await assert.rejects(checkInkGas(accounts,async()=>{throw Error("private "+accounts.owner);},now),
    error=>!error.message.includes(accounts.owner) && !error.message.includes("private"));
});
