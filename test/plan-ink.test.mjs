import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {existsSync,readFileSync} from "node:fs";
import test from "node:test";
import {fileURLToPath} from "node:url";
import {AbiCoder,Interface,ZeroAddress,concat,encodeRlp,getAddress,id,keccak256,parseEther,toBeHex} from "ethers";
import {demoInput,deploymentPlan,loadArtifacts} from "../scripts/plan-ink.mjs";

const root=new URL("../",import.meta.url);
const cli=fileURLToPath(new URL("scripts/plan-ink.mjs",root));
const names=["PrizeVault","InkV4Adapter","InkMainnetMine"];
const ready=names.every(n=>existsSync(new URL("out/"+n+".sol/"+n+".json",root)));
const coder=AbiCoder.defaultAbiCoder();
const addresses={
  hkt:"0xcf010BA185Fd6ee6027b141e2C32614D673f8258",
  quotron:"0xfe858a0Dd13DB45Cc11E89902B44e139865e2012"
};

// Keep the pure JS tests independent of the ignored out/ directory.
function fixture() {
  const spec=[
    ["src/PrizeVault.sol","address quotron_","setMine(address)"],
    ["src/candidate/InkV4Adapter.sol","address gem_,address quote_,uint24 fee_,int24 spacing_,bytes32 poolId_","bind(address)"],
    ["src/candidate/InkMainnetMine.sol","address gem,address vault,address adapter,address governance,address treasury,address relayer,uint256 minimumPerTile","syncRewards()"]
  ];
  const artifacts={};
  for(const [i,[src,params,call]] of spec.entries()) {
    artifacts[names[i]]={
      metadata:{settings:{compilationTarget:{[src]:names[i]},optimizer:{enabled:true,runs:1},viaIR:true,evmVersion:"prague"},
        compiler:{version:"0.8.28+commit.7893614a"},sources:{[src]:{keccak256:keccak256(readFileSync(new URL(src,root)))}}},
      abi:JSON.parse(new Interface(["constructor("+params+")","function "+call]).formatJson()),
      bytecode:{object:"0x600"+i},deployedBytecode:{object:"0x00"}
    };
  }
  return artifacts;
}

function create(from,nonce) {
  return getAddress("0x"+keccak256(encodeRlp([from,nonce?toBeHex(nonce):"0x"])).slice(-40));
}

function checkPlan(input,a,plan) {
  const from=input.launcher, n=input.latestNonce;
  const [vault,adapter,mine]=[n,n+1,n+2].map(k=>create(from,k));
  const px=input.pool;
  const steps=plan.steps;
  assert.equal(plan.status,"BLOCKED");
  assert.equal(plan.chainId,57073);
  assert.equal(plan.from,from);
  assert.deepEqual(plan.contracts,{vault,adapter,mine});
  assert.deepEqual(steps.map(s=>s.to),[null,null,null,adapter,vault,input.gem,mine]);
  assert.deepEqual(steps.slice(0,3).map(s=>s.predicted),[vault,adapter,mine]);
  const calls=[
    ["bind(address)",["address"],[mine]],
    ["setMine(address)",["address"],[mine]],
    ["transfer(address,uint256)",["address","uint256"],[mine,parseEther("90000")]],
    ["syncRewards()",[],[]]
  ];
  assert.deepEqual(steps.map(s=>s.method),[...names.map(n=>"CREATE "+n),...calls.map(c=>c[0])]);
  const data=[
    concat([a.PrizeVault.bytecode.object,coder.encode(["address"],[addresses.quotron])]),
    concat([a.InkV4Adapter.bytecode.object,coder.encode(["address","address","uint24","int24","bytes32"],
      [input.gem,addresses.hkt,px.fee,px.tickSpacing,px.id])]),
    concat([a.InkMainnetMine.bytecode.object,coder.encode([...Array(6).fill("address"),"uint256"],
      [input.gem,vault,adapter,input.owner,input.feeRecipient,input.keeper,10000])]),
    ...calls.map(([fn,types,values])=>concat([id(fn).slice(0,10),coder.encode(types,values)]))
  ];
  for(const [i,s] of steps.entries()) {
    assert.equal(s.valueWei,"0");
    assert.equal(s.nonce,n+i);
    assert.equal(s.dataHash,keccak256(data[i]));
    assert.equal(s.dataBytes,(data[i].length-2)/2);
    assert.equal(s.intentHash,keccak256(coder.encode(["uint256","address","uint256","address","uint256","bytes32"],
      [57073,from,n+i,s.to??ZeroAddress,0,s.dataHash])));
    assert.ok(!("data" in s));
  }
  const {planHash,...core}=plan;
  assert.equal(planHash,id(JSON.stringify(core)));
  assert.equal(new Set(steps.map(s=>s.intentHash)).size,7);
  assert.ok(plan.blockers.length);
}

test("review reproduces all seven operations with independent RLP and ABI checks",()=>{
  const a=fixture();
  for(const nonce of [0,5,127,128]) {
    const input={...demoInput(a),latestNonce:nonce,pendingNonce:nonce};
    checkPlan(input,a,deploymentPlan(input,a));
  }
});

test("unknown fields, wrong network, conflicting parties and uncertain sender state stop planning",()=>{
  const a=fixture(), p=demoInput(a);
  for(const values of [{extra:true},{chainId:763373},{blockHash:"0x"},{blockNumber:0},{owner:p.keeper},
    {launcher:ZeroAddress},{owner:p.gem},{keeper:p.pool.hooks},{feeRecipient:create(p.launcher,p.latestNonce)},
    {latestNonce:3},{latestNonce:-1,pendingNonce:-1},{latestNonce:2**53,pendingNonce:2**53},
    {gemDecimals:6},{launcherGemBalanceRaw:(parseEther("90000")-1n).toString()},{minimumPerTileUsdc:"0.0000001"},
    {minimumPerTileUsdc:"0"},{minimumPerTileUsdc:0.01}]) assert.throws(()=>deploymentPlan({...p,...values},a));
});

test("pool fields must match the sorted GEM/HKT Open key and its independently supplied ID",()=>{
  const a=fixture(), p=demoInput(a);
  for(const change of [{currency0:p.pool.currency1,currency1:p.pool.currency0},{currency1:p.keeper},
    {hooks:p.launcher},{tickSpacing:0},{tickSpacing:30},{fee:3000},{fee:1_000_001},{id:p.blockHash}])
    assert.throws(()=>deploymentPlan({...p,pool:{...p.pool,...change}},a));
  const gem=getAddress("0x"+"e".repeat(40));
  const pool={...p.pool,currency0:p.pool.currency1,currency1:gem};
  pool.id=keccak256(coder.encode(["tuple(address,address,uint24,int24,address)"],
    [[pool.currency0,gem,pool.fee,pool.tickSpacing,pool.hooks]]));
  checkPlan({...p,gem,pool},a,deploymentPlan({...p,gem,pool},a));
});

test("review rejects stale source metadata, changed code, wrong optimizer, and reordered constructor addresses",()=>{
  for(const change of [
    a=>a.bytecode.object="0x01",a=>a.metadata.settings.optimizer.runs=200,
    a=>a.metadata.sources["src/candidate/InkMainnetMine.sol"].keccak256="0x",
    a=>a.abi.find(f=>f.type==="constructor").inputs[3].name="unexpected",
    a=>a.deployedBytecode.object="0x"+"ff".repeat(24577)
  ]){
    const a=fixture(), input=demoInput(a);
    change(a.InkMainnetMine);
    assert.throws(()=>deploymentPlan(input,a));
  }
});

test("CLI rejects any broadcast option before loading a build",()=>{
  const x=spawnSync(process.execPath,[cli,"--demo","--broadcast"],{encoding:"utf8"});
  assert.equal(x.status,1);
  assert.equal(JSON.parse(x.stderr).status,"BLOCKED");
  assert.equal(x.stdout,"");
});

test("real Forge artifacts produce a reproducible blocked CLI plan",{skip:ready?false:"Run forge build first"},()=>{
  const x=spawnSync(process.execPath,[cli,"--demo"],{encoding:"utf8"});
  assert.equal(x.status,0,x.stderr);
  const r=JSON.parse(x.stdout), artifacts=loadArtifacts();
  assert.equal(r.syntheticDemo,true);
  assert.equal(r.status,"BLOCKED");
  checkPlan(r.syntheticInput,artifacts,r.plan);
  assert.deepEqual(JSON.parse(JSON.stringify(deploymentPlan(r.syntheticInput))),r.plan);
});
