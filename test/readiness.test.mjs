import test from "node:test";
import {withReadFallback} from "../scripts/testnet-rpc.mjs";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {AbiCoder,ZeroAddress,parseEther} from "ethers";
import {inspectDraft,hookPreviewConfig,sizes,rpc,emissionPlan,hktReference} from "../scripts/check-ink.mjs";

const draft=JSON.parse(readFileSync(new URL("../config/gem-draft.json",import.meta.url)));
test("the launch proposal prices the GEM side separately from any quote seed",()=>{
  const report=inspectDraft(draft);
  assert.equal(report.totalSupply,"100000");
  assert.equal(report.liquidity,"10000");
  assert.equal(report.miningReserve,"90000");
  assert.equal(report.targetPriceUsdc,"4");
  assert.equal(report.impliedFdvUsdc,"400000");
  assert.equal(report.lpGemValueUsdc,"40000");
  assert.equal(report.pair,"GEM/HKT");
  assert.equal(report.quoteToken,"0xcf010BA185Fd6ee6027b141e2C32614D673f8258");
  assert.equal(report.illustrativeSeedUsdc,"150");
  assert.equal(report.ownerMode,"single-signer");
  assert.deepEqual(report.routes,{
    miningAndMotherlode:["USDC","HKT"],
    buyback:["USDC","HKT","GEM"],
    prizeVault:["USDC","ETH","QUOTRON"]
  });
  assert.equal(draft.supplyConfirmed,false);
  assert.equal(report.hookTaxBps,400);
  assert.equal(report.assumedBaseFeeBps,100);
  assert.equal(report.baseFeeSource,"historical-preview");
  assert.equal(report.steadyFeePercent,5);
  assert.deepEqual(report.hookPercent,{autoBurn:"1.0000",deepenLps:"1.0000",hookToCreator:"2.0000"});
  for (const field of ["supply","emission","4 USDC","platform base","dev address","opening pair",
      "production owner","production launcher","production feeRecipient","production keeper"])
    assert.ok(report.missing.some(reason=>reason.includes(field)),field);
});

test("the HKT spot conversion respects decimals and floors each estimate independently",()=>{
  const policy=inspectDraft(draft);
  const q96=1n<<96n;
  const atOneCent=hktReference(q96*10_000_000n,policy);
  assert.equal(atOneCent.executable,false);
  assert.equal(atOneCent.hktPerGem,"400.0");
  assert.equal(atOneCent.startFdvQuoteHkt,"40000000.0");
  assert.equal(atOneCent.illustrativeSeedHkt,"15000.0");
  const sqrt=q96*10_000_000n+q96/3n;
  const ref=hktReference(sqrt,policy);
  for(const [value,usd] of [[ref.hktPerGem,4n],[ref.startFdvQuoteHkt,400000n],[ref.illustrativeSeedHkt,150n]]){
    const raw=parseEther(value);
    const numerator=usd*1_000_000n*sqrt*sqrt;
    assert.ok(raw*q96*q96<=numerator && (raw+1n)*q96*q96>numerator);
  }
  for (const invalid of [0n,-1n,1n,1n<<160n,1.2,null]) assert.throws(()=>hktReference(invalid,policy),/HKT/);
});

test("reject a different quote asset, incorrect owner mode or malformed seed illustration",()=>{
  for(const quoteToken of [null,ZeroAddress,"0x0200C29006150606B650577BBE7B6248F58470c1"])
    assert.throws(()=>inspectDraft({...draft,quoteToken}),/HKT/);
  assert.throws(()=>inspectDraft({...draft,ownerMode:"multisig"}),/single-signer/);
  for(const illustrativeSeedUsdc of [null,150,"0","-1","1e6"])
    assert.throws(()=>inspectDraft({...draft,illustrativeSeedUsdc}),/seed/);
});

test("the local draft check stays blocked and supports strict exit codes",()=>{
  const script=fileURLToPath(new URL("../scripts/check-ink.mjs",import.meta.url));
  const result=spawnSync(process.execPath,[script,"--draft","--strict"],{encoding:"utf8",timeout:5000,env:{}});
  assert.equal(result.status,2,result.stderr);
  const report=JSON.parse(result.stdout);
  assert.equal(report.mode,"draft-only");
  assert.equal(report.status,"BLOCKED");
  assert.deepEqual(report.policy,inspectDraft(draft));
});

test("reject drift to the historical fork allocation, fee split or an unsupported price",()=>{
  assert.throws(()=>inspectDraft(draft,1001),/pool limit/);
  assert.throws(()=>inspectDraft(draft,0),/pool minimum/);
  assert.throws(()=>inspectDraft({...draft,miningReserve:"90001"}),/pool limit/);
  assert.throws(()=>inspectDraft({...draft,totalSupply:"1000000",miningReserve:"900000",liquidity:"100000"}),/allocation/);
  assert.throws(()=>inspectDraft({...draft,miningReserve:"89000",liquidity:"11000"}),/allocation/);
  for (const targetPriceUsdc of [4,"1",null,"4.1"])
    assert.throws(()=>inspectDraft({...draft,targetPriceUsdc}),/4 USDC/);
  for (const change of [{hookTaxBps:300},{baseFeeBps:0},{baseFeeSource:"confirmed"},
      {splitBps:null},{splitBps:{autoBurn:1667,deepenLps:5000,hookToCreator:3333}},
      {splitBps:{...draft.splitBps,autoBurn:2499}},{splitBps:{...draft.splitBps,extra:0}}])
    assert.throws(()=>inspectDraft({...draft,...change}),/Fee policy/);
});

test("six release budgets conserve the 90,000 GEM reserve and opening split",()=>{
  const {rows,fullRounds,entryDaysOnly}=emissionPlan(draft);
  assert.equal(fullRounds,787500);
  assert.equal(entryDaysOnly,546.875);
  assert.deepEqual(rows.map(r=>r.rounds),[12500,25000,50000,100000,200000,400000]);
  assert.deepEqual(rows.map(r=>r.miners),["1.0","0.5","0.25","0.125","0.0625","0.03125"]);
  assert.deepEqual(rows.map(r=>r.motherlode),["0.2","0.1","0.05","0.025","0.0125","0.00625"]);
  assert.throws(()=>emissionPlan({...draft,miningReserve:"90001"}),/reserve/);
  assert.throws(()=>emissionPlan({...draft,emission:{...draft.emission,firstRateGem:"0.36"}}),/policy/);
});

test("release roles cannot reuse test credentials or the keeper",()=>{
  for (const field of ["launcher","owner","feeRecipient","keeper"]) {
    for (const addr of [ZeroAddress,"0x3FDD1b1592C50d998a19d881195efe795c631ecb"]) {
      assert.throws(()=>inspectDraft({...draft,[field]:addr}),/forbidden/);
    }
  }
  const addr="0x"+"1".repeat(40);
  assert.throws(()=>inspectDraft({...draft,keeper:addr,owner:addr}),/separate/);
  assert.throws(()=>inspectDraft({...draft,launcher:addr,feeRecipient:addr}),/separate/);
});

test("preview uses exactly the three selected Hookit destinations and no plugins",()=>{
  const [config]=AbiCoder.defaultAbiCoder().decode(["tuple(uint16,uint256,uint256,tuple(uint32,uint16,bytes)[])"],hookPreviewConfig(draft));
  const [version,modules,vest,plugins]=config;
  assert.equal(version,1n);
  assert.equal(vest,0n);
  assert.equal(plugins.length,0);
  let remaining=modules;
  for (const [offset,expected] of [[7n,400n],[55n,5000n],[113n,2500n],[129n,2500n]]) {
    assert.equal((modules>>offset)&65535n,expected);
    remaining &= ~(65535n<<offset);
  }
  assert.equal(remaining,(1n<<4n)|(1n<<111n)|(1n<<112n));
});

test("deployment byte limits include constructor arguments",()=>{
  const artifact=(a,b)=>({deployedBytecode:{object:"0x"+"00".repeat(a)},bytecode:{object:"0x"+"00".repeat(b)}});
  assert.equal(sizes(artifact(24552,35230)).runtimeRemaining,24);
  assert.equal(sizes(artifact(24553,43161),7).init,43385);
  assert.throws(()=>sizes({...artifact(300,600),abi:[{type:"constructor",inputs:[]}]},7),/constructor/);
  assert.throws(()=>sizes(artifact(24577,35000)),/limits/);
  assert.throws(()=>sizes(artifact(24000,49152-352+1)),/limits/);
});

test("preflight refuses non-read RPC methods before opening a connection",async()=>{
  await assert.rejects(rpc("https://example.invalid",[["eth_sendRawTransaction","0x"]]),/Read-only/);
  await assert.rejects(rpc("https://example.invalid",[["eth_sign"]]),/Read-only/);
});

test("Sepolia failover is bounded to chain-checked public reads",async()=>{
  const primary=async()=>{throw Error("offline")};
  const read={method:"eth_call",id:4};
  const backup=async batch=>batch.map(c=>({id:c.id,result:c.id===-1?"0x"+(763373).toString(16):"0x1234"})).reverse();
  assert.deepEqual(await withReadFallback(read,primary,backup),[{id:4,result:"0x1234"}]);
  await assert.rejects(withReadFallback(read,primary,async()=>[{id:-1,result:"0xdef1"}]),/fallback chain/);
  for(const method of ["eth_chainId","eth_sendRawTransaction","eth_estimateGas","eth_getTransactionCount"]){
    await assert.rejects(withReadFallback([read,{id:5,method}],primary,backup),/offline/);
  }
  const reverted=[{id:4,error:{code:3,message:"reverted"}}];
  assert.equal(await withReadFallback(read,async()=>reverted,backup),reverted);
});

test("metadata draft matches the proposal, published image location and local icon",()=>{
  const metadata=JSON.parse(readFileSync(new URL("../config/gem-metadata.draft.json",import.meta.url)));
  assert.equal(metadata.name,draft.name);
  assert.equal(metadata.symbol,draft.symbol);
  assert.equal(metadata.external_url,"https://inkmine.ink/");
  assert.equal(metadata.image,"https://inkmine.ink/assets/gem-icon.png");
  const icon=readFileSync(new URL("../frontend/assets/gem-icon.png",import.meta.url));
  assert.equal(icon.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
});
