import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {existsSync,readFileSync} from "node:fs";
import test from "node:test";
import {fileURLToPath} from "node:url";
import {AbiCoder, Interface, id, keccak256, parseEther} from "ethers";
import {prepareHkt} from "../scripts/prepare-hkt.mjs";

const cli=fileURLToPath(new URL("../scripts/prepare-hkt.mjs",import.meta.url));
const artifact=new URL("../out/HookitFork.t.sol/IOpen.json",import.meta.url);
const coder=AbiCoder.defaultAbiCoder();

test("offline fixture matches HktRouteTest values, allocation and V3 module encoding",()=>{
  const result=prepareHkt();
  assert.equal(result.status,"BLOCKED");
  assert.equal(result.mode,"historical-fixture");
  assert.equal(result.executable,false);
  assert.equal(result.approvedSeedUsdc,null);
  assert.equal(result.syntheticActorsOnly,true);
  assert.equal(result.snapshot.block,65129447);
  assert.equal(result.snapshot.defaultHookId,12);
  assert.equal(result.snapshot.launchFeeWei,"500000000000000");
  assert.equal(result.reference.illustrativeSeedUsdc,"150");
  const {params:p,terms:t}=result.launchOpen;
  assert.equal(p.metadataURI,"https://example.invalid/fork-only.json");
  assert.deepEqual(p.markets,[{quote:"0xcf010BA185Fd6ee6027b141e2C32614D673f8258",bps:10000}]);
  assert.equal(p.hookId,0);
  assert.equal(p.tickSpacing,60);
  const modules=(400n<<7n)|(1n<<4n)|(5000n<<55n)|(1n<<111n)|(1n<<112n)|(2500n<<113n)|(2500n<<129n);
  assert.equal(p.hookConfig,coder.encode(["(uint16,uint256,uint256,(uint32,uint16,bytes)[])"],[[1,modules,0,[]]]));
  assert.equal(t.startFdvQuote,"50960726366114813369158133");
  assert.equal(t.quoteSeed,"19110272387293055013434");
  assert.deepEqual(t.allocations,[{to:"0x0000000000000000000000000000088888888888",amount:String(parseEther("90000")),data:"0x"}]);
  assert.equal(BigInt(p.totalSupply)-BigInt(t.allocations[0].amount),parseEther("10000"));
  assert.equal(result.hashes.argumentsHash,"0x869da12e11c5d3ea7eb7ad72d8343819270ebf9c1ce3a30e362a9d3f7459adfc");
  assert.equal(result.hashes.callHash,"0xafe2c19bd438cc1921a69f905d396374affc1b2928e09d238079278b45bf464a");
  assert.deepEqual(prepareHkt(),result);
});

test("creator follows issuer even when the ABI arguments and dev recipient stay fixed",()=>{
  const a=prepareHkt(), b=prepareHkt({devIssuer:true});
  assert.equal(a.roles.hookitCreator,a.roles.deployer);
  assert.equal(a.roles.creatorMatchesGameRecipient,false);
  assert.equal(a.roles.gameFeeRecipient,b.roles.gameFeeRecipient);
  assert.equal(b.roles.hookitCreator,b.roles.gameFeeRecipient);
  assert.equal(b.roles.creatorMatchesGameRecipient,true);
  assert.equal(b.roles.miningAllocationRecipient,a.roles.deployer);
  assert.notEqual(b.roles.issuer,b.roles.deployer);
  assert.deepEqual(a.funding.distinctGasPayers,[a.roles.deployer]);
  assert.deepEqual(b.funding.distinctGasPayers,[b.roles.gameFeeRecipient,b.roles.deployer]);
  assert.equal(b.funding.launchGasPayer,b.roles.gameFeeRecipient);
  assert.equal(b.funding.issuerFundsHktAndLaunchFee,b.roles.issuer);
  assert.equal(b.funding.deploymentGasPayer,b.roles.deployer);
  assert.equal(b.funding.balancesVerified,false);
  assert.deepEqual(a.launchOpen,b.launchOpen);
  assert.equal(a.hashes.callHash,b.hashes.callHash);
  assert.equal(a.hashes.reviewHash,"0x02091e014598b71aaceef14acc9804799cae973ab5943230b1d6f2801b7df4b3");
  assert.equal(b.hashes.reviewHash,"0x47b7a328f2a063a9cec0abfc02b4d7f636c109beb24df5aa9bc3c39a065d94aa");
  assert.equal(b.status,"BLOCKED");
  assert.throws(()=>prepareHkt({devIssuer:"false"}),/synthetic issuer/);
});

test("zero seed preserves the opening target and 90k reserve, removes HKT funding and retains ETH costs",()=>{
  for(const devIssuer of [false,true]) {
    const baseline=prepareHkt({devIssuer});
    const zero=prepareHkt({devIssuer,zeroSeed:true});
    assert.equal(baseline.funding.hktApprovalRequired,true);
    assert.equal(baseline.funding.hktSeedPayer,baseline.roles.issuer);
    assert.equal(zero.status,"BLOCKED");
    assert.equal(zero.executable,false);
    assert.equal(zero.approvedSeedUsdc,null);
    assert.equal(zero.funding.seedMode,"zero-seed");
    assert.equal(zero.funding.hktApprovalRequired,false);
    assert.equal(zero.funding.hktSeedPayer,null);
    assert.equal(zero.funding.issuerFundsHktAndLaunchFee,null);
    assert.equal(zero.funding.launchFeePayer,zero.roles.issuer);
    assert.equal(zero.funding.requiresEthForLaunch,true);
    assert.equal(zero.snapshot.launchFeeWei,"500000000000000");
    assert.deepEqual(zero.funding.distinctGasPayers,baseline.funding.distinctGasPayers);
    assert.deepEqual(zero.launchOpen.params,baseline.launchOpen.params);
    assert.equal(zero.launchOpen.params.devBuyQuoteIn,"0");
    assert.deepEqual(zero.launchOpen.terms,{...baseline.launchOpen.terms,quoteSeed:"0"});
    assert.equal(zero.reference.illustrativeSeedHkt,"0");
    assert.equal(zero.reference.illustrativeSeedUsdc,"0");
    assert.match(zero.blockers.join(" "),/before the first buy/);
    assert.doesNotMatch(zero.blockers.join(" "),/150 USDC/);
    assert.equal(zero.hashes.configHash,baseline.hashes.configHash);
    assert.equal(zero.hashes.callHash,"0xba5970cf18f98775149298251625849be46f9f91a2d7fc204c564dfcf68d5ca9");
    for(const key of ["argumentsHash","callHash","reviewHash"]) assert.notEqual(zero.hashes[key],baseline.hashes[key]);
  }
  const dev=prepareHkt({devIssuer:true,zeroSeed:true});
  assert.notEqual(dev.hashes.reviewHash,prepareHkt({zeroSeed:true}).hashes.reviewHash);
  assert.equal(dev.hashes.reviewHash,"0xd81dae62a35e349481f08901aacf7b86a84c7d5cca2d0d03feaab465c772083e");
  assert.throws(()=>prepareHkt({zeroSeed:"false"}),/zeroSeed/);
});

test("Forge IOpen re-encodes the exact named arguments and selector",{skip:!existsSync(artifact)},()=>{
  const iface=new Interface(JSON.parse(readFileSync(artifact,"utf8")).abi);
  const fn=iface.getFunction("launchOpen");
  for(const zeroSeed of [false,true]) {
    const {launchOpen,hashes}=prepareHkt({zeroSeed});
    const encoded=iface.encodeFunctionData(fn,[launchOpen.params,launchOpen.terms]);
    assert.equal(hashes.signature,fn.format());
    assert.equal(hashes.signatureHash,id(fn.format()));
    assert.equal(hashes.selector,fn.selector);
    assert.equal(hashes.argumentsHash,keccak256("0x"+encoded.slice(10)));
    assert.equal(hashes.callHash,keccak256(encoded));
  }
});

function samplePreflight() {
  const {snapshot:s,reference}=prepareHkt();
  return {chainId:57073,mode:"read-only",status:"BLOCKED",
    block:s.block+1,blockHash:"0x"+"ab".repeat(32),time:new Date(Date.now()-15000).toISOString(),
    hktSqrtPriceX96:s.hktSqrtPriceX96,hktReference:reference,
    tokens:{HKT:{address:"0xcf010BA185Fd6ee6027b141e2C32614D673f8258",decimals:18},
      USDC:{address:"0x2D270e6886d130D724215A266106e6832161EAEd",decimals:6}},
    hookit:{minimumPoolBps:1000,defaultHookId:12,launchFeeETH:"0.0005",previewMaxFeeBps:500,pairs:{HKT:true}}};
}

test("quote freshness, reference, market and policy changes fail closed",()=>{
  const fresh=prepareHkt({report:samplePreflight()});
  assert.equal(fresh.status,"BLOCKED");
  assert.equal(fresh.mode,"public-preflight-fixture");
  assert.notEqual(fresh.hashes.reviewHash,prepareHkt().hashes.reviewHash);
  const zero=prepareHkt({report:samplePreflight(),devIssuer:true,zeroSeed:true});
  assert.equal(zero.mode,"public-preflight-fixture");
  assert.equal(zero.roles.scenario,"dev-issuer");
  assert.equal(zero.launchOpen.terms.quoteSeed,"0");
  for(const [mutate,pattern] of [
    [r=>r.chainId=763373,/Ink preflight/],[r=>r.tokens.USDC.decimals=18,/Ink preflight/],
    [r=>r.time=new Date(Date.now()-181000).toISOString(),/Stale/],
    [r=>r.time=new Date(Date.now()+60000).toISOString(),/future quote/],
    [r=>delete r.time,/timestamp/],[r=>r.blockHash="0x00",/block identity/],
    [r=>r.hktSqrtPriceX96="0",/raw HKT/],[r=>r.hktSqrtPriceX96=String(1n<<128n),/raw HKT/],
    [r=>r.hktReference.illustrativeSeedHkt="150",/reference/],[r=>r.hookit.pairs.HKT=false,/permission/],
    [r=>r.hookit.previewMaxFeeBps=400,/fees/],[r=>r.hookit.launchFeeETH="1",/fees/],
    [r=>r.hookit.defaultHookId=1,/hook/],[r=>r.hookit.minimumPoolBps=2000,/LP minimum/]
  ]) {
    const report=samplePreflight();
    mutate(report);
    assert.throws(()=>prepareHkt({report}),pattern);
    assert.throws(()=>prepareHkt({report,zeroSeed:true,devIssuer:true}),pattern);
  }
});

test("CLI never emits an executable transaction and rejects unknown flags",()=>{
  const run=flags=>spawnSync(process.execPath,[cli,...flags],{encoding:"utf8"});
  const result=run(["--strict","--dev-issuer"]);
  assert.equal(result.status,2);
  assert.deepEqual(JSON.parse(result.stdout),prepareHkt({devIssuer:true}));
  assert.doesNotMatch(result.stdout,/"(?:calldata|transaction|rawTransaction|nonce|gasLimit|privateKey)"|0x5715d3c2[0-9a-f]{65,}/i);
  const zero=run(["--strict","--dev-issuer","--zero-seed"]);
  assert.equal(zero.status,2);
  assert.deepEqual(JSON.parse(zero.stdout),prepareHkt({devIssuer:true,zeroSeed:true}));
  for(const flags of [["--accounts"],["--broadcast"],["--dev-issuer","--dev-issuer"],["--zero-seed","--zero-seed"]]) {
    const rejected=run(flags);
    assert.equal(rejected.status,1);
    assert.equal(rejected.stdout,"");
    assert.equal(JSON.parse(rejected.stderr).status,"BLOCKED");
  }
});
