import test from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";
import { launchMetadata, validateV5, verifyRewards } from "../scripts/sepolia.mjs";

const address = n=>ethers.getAddress(ethers.toBeHex(n,20));
const plan = {
  version:5, chainId:763373, environment:"ink-sepolia", ready:false, allowLocalMiner:false,
  mock:true, useBurnSink:false, registry:address(1), mine:address(2), burnPool:address(3),
  gameToken:address(4), usdc:address(5), hkt:address(6), quotron:address(7),
  swap:address(8), vault:address(9), admin:address(10), keeper:address(10)
};
const launch = {deployedAtBlock:9000,startedAt:1800000000};

test("V5 plans require independent contracts and cannot be used as verified keeper manifests",()=>{
  validateV5(plan);
  for (const change of [
    {version:3},{chainId:57073},{mock:false},{useBurnSink:true},{ready:true},{allowLocalMiner:true},
    {burnPool:undefined},{burnPool:plan.mine},{usdc:ethers.ZeroAddress}
  ]) assert.throws(()=>validateV5({...plan,...change}),/V5/);
  assert.throws(()=>validateV5(plan,true),/V5/);
  const ready = {...plan,...launch,ready:true,autoMiner:address(11),verifier:address(12),randomness:"drand-quicknet"};
  validateV5(ready,true);
  assert.throws(()=>validateV5({...ready,deployedAtBlock:0},true),/launch/);
  assert.throws(()=>validateV5({...ready,startedAt:undefined},true),/launch/);
});

test("V5 launch metadata comes from a successful, canonical registry Started(1,mine) receipt",async()=>{
  const hash = ethers.id("reset");
  const blockHash = ethers.id("launch block");
  const local = [{to:null},{to:plan.registry,transactionHash:hash,blockNumber:"0x1"}];
  const registry = new ethers.Interface(["event Started(uint256 indexed season,address indexed mine)"]);
  const log = {address:plan.registry,...registry.encodeEventLog("Started",[1n,plan.mine])};
  const receipt = {to:plan.registry,status:1,blockHash,blockNumber:launch.deployedAtBlock,logs:[log]};
  const rpc = {
    getTransactionReceipt:async h=>{assert.equal(h,hash);return receipt;},
    getBlock:async n=>{assert.equal(n,launch.deployedAtBlock);return {hash:blockHash,timestamp:launch.startedAt};}
  };
  assert.deepEqual(await launchMetadata(rpc,plan,local),launch);
  await assert.rejects(launchMetadata(rpc,plan,[]),/reset receipt/);
  for (const change of [
    {status:0},{to:plan.mine},{logs:[]},{logs:[{...log,address:plan.mine}]},
    {logs:[{...log,...registry.encodeEventLog("Started",[2n,plan.mine])}]},
    {logs:[{...log,...registry.encodeEventLog("Started",[1n,plan.burnPool])}]}
  ]) {
    const bad = {...rpc,getTransactionReceipt:async()=>({...receipt,...change})};
    await assert.rejects(launchMetadata(bad,plan,local),/launch event/);
  }
  const reorg = {...rpc,getBlock:async()=>({hash:ethers.id("other block")})};
  await assert.rejects(launchMetadata(reorg,plan,local),/block changed/);
});

test("V5 validates the BurnPool links and all reward counters at launch, independent of later activity",async()=>{
  const zero = async at=>{assert.deepEqual(at,{blockTag:launch.deployedAtBlock});return 0n;};
  const mine = {totalStaked:zero,totalStakingFundedUsdc:zero,totalRefineFeesGem:zero};
  const pool = {
    mine:async()=>plan.mine, gameToken:async()=>plan.gameToken, usdc:async()=>plan.usdc,
    startedAt:async()=>BigInt(launch.startedAt), useBurnSink:async()=>false,
    totalBurned:zero,totalFundedUsdc:zero,totalClaimedUsdc:zero,heldUsdc:zero
  };
  await verifyRewards(plan,launch,mine,pool);
  for (const [field,value] of Object.entries({
    mine:plan.registry,gameToken:plan.hkt,usdc:plan.gameToken,useBurnSink:true,startedAt:1n
  })) {
    await assert.rejects(verifyRewards(plan,launch,mine,{...pool,[field]:async()=>value}),/BurnPool/);
  }
  for (const [field,getter] of Object.entries({...mine,...pool})) {
    if (getter !== zero) continue;
    const change = {[field]:async()=>1n};
    await assert.rejects(verifyRewards(plan,launch,{...mine,...change},{...pool,...change}),/initial/);
  }
});
