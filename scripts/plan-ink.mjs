// Offline review of a post-issuance deployment. No RPC, signer, secret files or broadcast.
import {readFileSync, lstatSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {AbiCoder, Interface, ZeroAddress, concat, getAddress, getCreateAddress,
  isHexString, keccak256, parseEther, parseUnits, toUtf8Bytes} from "ethers";
import {inspectDraft, sizes} from "./check-ink.mjs";

const root = new URL("../", import.meta.url);
const json = name => JSON.parse(readFileSync(new URL(name, root),"utf8"));
const net = json("config/networks.json").inkMainnet;
const draft = json("config/gem-draft.json");
const coder = AbiCoder.defaultAbiCoder();
const contracts = {
  PrizeVault:["src/PrizeVault.sol", "address quotron_"],
  InkV4Adapter:["src/candidate/InkV4Adapter.sol", "address gem_,address quote_,uint24 fee_,int24 spacing_,bytes32 poolId_"],
  InkMainnetMine:["src/candidate/InkMainnetMine.sol", "address gem,address vault,address adapter,address governance,address treasury,address relayer,uint256 minimumPerTile"]
};
const names = Object.keys(contracts);
const requireThat = (ok,reason) => { if(!ok) throw Error(reason); };
const exact = (value,fields,label) => requireThat(value && typeof value==="object" && !Array.isArray(value)
  && Object.keys(value).length===fields.length && fields.every(k=>Object.hasOwn(value,k)),"Unexpected or missing fields in "+label);
const hash = data => keccak256(toUtf8Bytes(JSON.stringify(data)));

export function loadArtifacts() {
  return Object.fromEntries(names.map(name=>[name,json("out/"+name+".sol/"+name+".json")]));
}

function artifactReport(name,a) {
  const [source,signature] = contracts[name];
  const settings = a?.metadata?.settings;
  requireThat(settings?.compilationTarget?.[source]===name &&
    a.metadata.compiler?.version==="0.8.28+commit.7893614a" && settings.viaIR===true &&
    settings.optimizer?.enabled===true && settings.optimizer.runs===1,"Check compiler settings for "+name);
  requireThat(a.metadata.sources?.[source],"Missing source metadata for "+name);
  for (const [path,info] of Object.entries(a.metadata.sources)) {
    requireThat(/^src\/(?:[\w-]+\/)*[\w-]+\.sol$/.test(path),"Unexpected source path");
    const data=readFileSync(new URL(path,root));
    // Git can check out CRLF on Windows while Forge hashes normalized LF.
    requireThat(keccak256(data)===info.keccak256 ||
      keccak256(toUtf8Bytes(data.toString("utf8").replaceAll("\r\n","\n")))===info.keccak256,
      "Stale source for "+name+". Rebuild from clean sources.");
  }
  for (const bytecode of [a.bytecode,a.deployedBytecode]) {
    requireThat(/^0x(?:[0-9a-f]{2})+$/i.test(bytecode?.object) &&
      Object.keys(bytecode.linkReferences??{}).length===0,"Missing or unlinked bytecode for "+name);
  }
  const ctor=a.abi.find(f=>f.type==="constructor");
  requireThat(ctor?.inputs.map(p=>p.type+" "+p.name).join(",")===signature,"Unexpected constructor for "+name);
  return {...sizes(a,ctor.inputs.length),evmVersion:settings.evmVersion};
}

function address(value) {
  requireThat(typeof value==="string" && /^0x[0-9a-f]{40}$/i.test(value),"Invalid public address");
  let a;
  try { a=getAddress(value); } catch { throw Error("Invalid address checksum"); }
  requireThat(a!==ZeroAddress,"Zero address");
  return a;
}

function validatePool(p,gem) {
  exact(p,["currency0","currency1","fee","tickSpacing","hooks","id"],"pool");
  const [a,b]=[address(p.currency0),address(p.currency1)];
  const hook=address(p.hooks);
  requireThat(BigInt(a)<BigInt(b) && [a,b].includes(gem) &&
    [a,b].includes(getAddress(net.hkt)) && hook===getAddress(net.openHook),"Expected sorted GEM/HKT Open pool");
  requireThat(Number.isSafeInteger(p.fee) && ((p.fee>=0 && p.fee<=1_000_000) || p.fee===0x800000)
    && Number.isSafeInteger(p.tickSpacing) && p.tickSpacing>0 && p.tickSpacing<=32767,"Invalid pool parameters");
  const id=keccak256(coder.encode(["address","address","uint24","int24","address"],[a,b,p.fee,p.tickSpacing,hook]));
  requireThat(isHexString(p.id,32) && p.id.toLowerCase()===id,"Pool ID mismatch");
  return {currency0:a,currency1:b,fee:p.fee,tickSpacing:p.tickSpacing,hooks:hook,id};
}

// Public input only. All figures are operator-supplied observations, not independent chain evidence.
export function deploymentPlan(input,artifacts=loadArtifacts()) {
  exact(input,["chainId","blockNumber","blockHash","launcher","owner","feeRecipient","keeper",
    "latestNonce","pendingNonce","gem","gemDecimals","launcherGemBalanceRaw","minimumPerTileUsdc","pool","creationHashes"],"plan");
  requireThat(input.chainId===57073 && net.chainId===57073 && net.enabled===false,"Expected disabled Ink mainnet");
  requireThat(Number.isSafeInteger(input.blockNumber) && input.blockNumber>0 &&
    isHexString(input.blockHash,32) && BigInt(input.blockHash)>0n,"Missing snapshot block");
  const n=input.latestNonce;
  requireThat(Number.isSafeInteger(n) && n>=0 && n<=Number.MAX_SAFE_INTEGER-6 && n===input.pendingNonce,
    "Invalid nonce or pending transactions");
  const [launcher,owner,feeRecipient,keeper,gem]=[input.launcher,input.owner,input.feeRecipient,input.keeper,input.gem].map(address);
  const policy=inspectDraft({...draft,launcher,owner,feeRecipient,keeper});
  const reserve=parseEther(policy.miningReserve);
  requireThat(input.gemDecimals===18 && typeof input.launcherGemBalanceRaw==="string" &&
    /^[1-9]\d{0,77}$/.test(input.launcherGemBalanceRaw) &&
    BigInt(input.launcherGemBalanceRaw)>=reserve && BigInt(input.launcherGemBalanceRaw)<=parseEther(policy.totalSupply),
    "Check GEM decimals and launcher reserve");
  const min=input.minimumPerTileUsdc;
  requireThat(typeof min==="string" && /^(?:0|[1-9]\d{0,71})(?:\.\d{1,6})?$/.test(min),"Expected decimal USDC with at most six places");
  const minimum=parseUnits(min,6);
  requireThat(minimum>0n && minimum*25n < (1n<<256n),"Invalid minimum per tile");
  const [vault,adapter,mine]=[0,1,2].map(i=>getCreateAddress({from:launcher,nonce:n+i}));
  const parties=[launcher,owner,feeRecipient,keeper,gem,vault,adapter,mine];
  const fixed=[net.hkt,net.quotron,net.usdc,net.usdt0,net.openHook,net.openFactory].map(address);
  requireThat(new Set(parties).size===parties.length && parties.every(a=>!fixed.includes(a)),"Address collision");
  const pool=validatePool(input.pool,gem);
  exact(input.creationHashes,names,"creationHashes");
  const builds=Object.fromEntries(names.map(name=>[name,artifactReport(name,artifacts[name])]));
  for(const name of names) requireThat(input.creationHashes[name]===builds[name].creationHash,"Creation hash mismatch for "+name);

  const steps=[];
  function record(to,method,args,data,check,predicted) {
    const nonce=n+steps.length;
    const dataHash=keccak256(data);
    const intentHash=keccak256(coder.encode(["uint256","address","uint256","address","uint256","bytes32"],
      [57073,launcher,nonce,to??ZeroAddress,0,dataHash]));
    steps.push({nonce,to,method,args,predicted,valueWei:"0",dataBytes:(data.length-2)/2,dataHash,intentHash,check});
  }
  function deploy(name,predicted,args,check) {
    const a=artifacts[name];
    const data=concat([a.bytecode.object,new Interface(a.abi).encodeDeploy(args)]);
    requireThat(data.length===2+builds[name].init*2,"Creation length mismatch");
    record(null,"CREATE "+name,args,data,check,predicted);
  }
  function call(to,abi,method,args,check) {
    const data=new Interface(abi).encodeFunctionData(method,args);
    record(to,method,args,data,check);
  }
  deploy("PrizeVault",vault,[getAddress(net.quotron)],"Verify receipt address, code, deployer, QUOTRON and unset mine.");
  deploy("InkV4Adapter",adapter,[gem,getAddress(net.hkt),pool.fee,pool.tickSpacing,pool.id],
    "Verify receipt address, code, pool, GEM, HKT and unset mine.");
  deploy("InkMainnetMine",mine,[gem,vault,adapter,owner,feeRecipient,keeper,minimum.toString()],
    "Verify receipt address, code, roles, asset wiring, child contracts, paused=true and zero initial GEM balance.");
  call(adapter,artifacts.InkV4Adapter.abi,"bind(address)",[mine],"Read adapter.mine() before the next irreversible binding.");
  call(vault,artifacts.PrizeVault.abi,"setMine(address)",[mine],"Read vault.mine() and adapter.mine(). Recheck paused status and custody before funding.");
  call(gem,["function transfer(address,uint256) returns (bool)"],"transfer(address,uint256)",[mine,reserve.toString()],
    "Reconcile the exact 90,000 GEM debit and credit against transfer logs and balances. Never repeat funding on timeout.");
  call(mine,artifacts.InkMainnetMine.abi,"syncRewards()",[],
    "Confirm rewardPool() = 90,000 GEM, gemReleased() = 0 and paused() = true. Stop.");
  const plan={status:"BLOCKED",mode:"offline-review",chainId:57073,
    snapshot:{blockNumber:input.blockNumber,blockHash:input.blockHash},from:launcher,
    contracts:{vault,adapter,mine},pool,builds,steps,
    blockers:[...policy.missing,"Independently confirm chain state, sender nonce, pool provenance and reviewed builds.",
      "Require fresh simulation, exact fees, role verification and explicit approval for each operation.",
      "No signing, broadcast or activation is provided."]};
  return {...plan,planHash:hash(plan)};
}

export function demoInput(artifacts=loadArtifacts()) {
  const sample=digit=>"0x"+digit.repeat(40);
  const gem=sample("5");
  const pool={currency0:gem,currency1:getAddress(net.hkt),fee:0,tickSpacing:60,hooks:getAddress(net.openHook)};
  pool.id=keccak256(coder.encode(["address","address","uint24","int24","address"],Object.values(pool)));
  return {chainId:57073,blockNumber:1,blockHash:"0x"+"ab".repeat(32),
    launcher:sample("1"),owner:sample("2"),feeRecipient:sample("3"),keeper:sample("4"),
    latestNonce:5,pendingNonce:5,gem,gemDecimals:18,launcherGemBalanceRaw:parseEther("90000").toString(),
    minimumPerTileUsdc:"0.01",pool,
    creationHashes:Object.fromEntries(names.map(name=>[name,keccak256(artifacts[name].bytecode.object)]))};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const args=process.argv.slice(2);
    const demo=args.length===1 && args[0]==="--demo";
    requireThat(demo || (args.length===2 && args[0]==="--input" && /\.json$/i.test(args[1])),
      "Use --demo or --input <public-manifest.json>");
    const builds=loadArtifacts();
    if(!demo) {
      const src=lstatSync(args[1]);
      requireThat(src.isFile() && src.size<=16384,"Use a small public JSON file");
    }
    const input=demo ? demoInput(builds) : JSON.parse(readFileSync(args[1],"utf8").replace(/^\uFEFF/,""));
    const plan=deploymentPlan(input,builds);
    console.log(JSON.stringify({status:"BLOCKED",syntheticDemo:demo,...(demo?{syntheticInput:input}:{}),plan},null,2));
  } catch(error) {
    // Never echo invalid file content, paths, or unrecognized input fields.
    const message=error.code==="ENOENT" ? "Missing input or Forge artifacts. Run forge build first." :
      error.constructor===Error && !error.code ? error.message : "Invalid input or Forge artifacts";
    console.error(JSON.stringify({status:"BLOCKED",error:message}));
    process.exitCode=1;
  }
}
