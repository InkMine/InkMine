// Read-only. No dotenv, wallet, signer, transaction builder or broadcast method.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { AbiCoder, Interface, ZeroAddress, formatEther, getAddress, keccak256, parseEther, sha256 } from "ethers";
import { HKT_POOL, STATE_VIEW, hktPrice } from "../frontend/ledger.mjs";

const json = path => JSON.parse(readFileSync(new URL("../" + path,import.meta.url),"utf8"));
const net = json("config/networks.json").inkMainnet;
const draft = json("config/gem-draft.json");
const blocked = "0x3fdd1b1592c50d998a19d881195efe795c631ecb";
const requireCheck = (ok, message) => { if (!ok) throw Error(message); };
const abi = AbiCoder.defaultAbiCoder();

// USDC (6 decimals) is token0. HKT (18 decimals) is token1. Keep the price
// ratio in base units until the final division, independently for each amount.
export function hktReference(sqrtPriceX96, policy) {
  requireCheck(typeof sqrtPriceX96==="bigint" && sqrtPriceX96>0n && sqrtPriceX96<(1n<<160n),
    "Invalid HKT spot");
  const convert = usdc => {
    const raw=BigInt(usdc)*1_000_000n*sqrtPriceX96**2n/(1n<<192n);
    requireCheck(raw>0n,"HKT reference rounded to zero");
    return formatEther(raw);
  };
  return {
    basis:"USDC/HKT pool spot at the reported block. Indicative HKT units only. Requote before signing.",
    executable:false,
    hktPerGem:convert(policy.targetPriceUsdc),
    startFdvQuoteHkt:convert(policy.impliedFdvUsdc),
    illustrativeSeedUsdc:policy.illustrativeSeedUsdc,
    illustrativeSeedHkt:convert(policy.illustrativeSeedUsdc)
  };
}

export function emissionPlan(d) {
  const e=d.emission;
  requireCheck(e?.firstRateGem==="1.2" && e.tranches===6 && e.trancheGem==="15000"
    && e.reductionBps===5000, "Emission policy mismatch");
  const budget=parseEther(e.trancheGem);
  requireCheck(budget*BigInt(e.tranches)===parseEther(d.miningReserve),"Emission reserve mismatch");
  const rows=[];
  let fullRounds=0;
  for(let i=0; i<e.tranches; i++) {
    const rate=parseEther(e.firstRateGem)>>BigInt(i);
    const mother=rate/6n;
    requireCheck(rate%6n===0n && budget%rate===0n,"Incomplete full-rate tranche");
    const rounds=Number(budget/rate);
    fullRounds+=rounds;
    rows.push({throughGem:formatEther(budget*BigInt(i+1)),total:formatEther(rate),
      miners:formatEther(rate-mother),motherlode:formatEther(mother),rounds});
  }
  return {rows,fullRounds,entryDaysOnly:fullRounds/1440};
}

export function inspectDraft(d, poolMinimum = 1000) {
  const missing = [];
  requireCheck(d.symbol==="GEM" && d.name==="Gem", "Unexpected token");
  const values = [d.totalSupply,d.miningReserve,d.liquidity];
  requireCheck(values.every(s=>typeof s==="string" && /^[1-9][0-9]*$/.test(s)), "Invalid supply");
  const [total,reserve,lp] = values.map(BigInt);
  requireCheck(Number.isSafeInteger(poolMinimum) && poolMinimum>0 && poolMinimum<=10000,"Invalid pool minimum");
  requireCheck(reserve+lp===total && lp*10000n>=total*BigInt(poolMinimum), "Allocation exceeds pool limit");
  requireCheck(total===100000n && reserve===90000n && lp===10000n, "GEM launch allocation mismatch");
  requireCheck(d.targetPriceUsdc==="4","Opening target must be 4 USDC per GEM");
  requireCheck(d.quoteToken && getAddress(d.quoteToken)===getAddress(net.hkt),"Expected HKT opening pair");
  requireCheck(d.ownerMode==="single-signer","Expected single-signer owner");
  requireCheck(typeof d.illustrativeSeedUsdc==="string" && /^[1-9][0-9]{0,8}$/.test(d.illustrativeSeedUsdc),
    "Invalid illustrative seed");
  const price = BigInt(d.targetPriceUsdc);
  const split = d.splitBps;
  requireCheck(d.hookTaxBps===400 && d.baseFeeBps===100 && d.baseFeeSource==="historical-preview" &&
    split && Object.keys(split).length===3 &&
    split.autoBurn===2500 && split.deepenLps===2500 && split.hookToCreator===5000,
    "Fee policy mismatch");
  if (d.supplyConfirmed!==true) missing.push("Approve supply and allocation");
  // A successful rehearsal does not verify a live price or payout recipient.
  missing.push("Review the six-tranche emission schedule and signed allocation plan",
    "Verify a launch configuration that targets 4 USDC per GEM",
    "Recheck the platform base fee and confirm the hook creator payout reaches the dev address");
  missing.push("Confirm GEM/HKT opening pair, fresh market quotes, seed amount, LP range and custody",
    "Verify control, backups and recovery for the four independent signers");
  for (const field of ["owner","launcher","feeRecipient","keeper"]) {
    if (!d[field]) { missing.push("Provide production " + field); continue; }
    const a = getAddress(d[field]).toLowerCase();
    requireCheck(a!==blocked && a!==ZeroAddress,"Test or zero address forbidden for "+field);
  }
  const roles=[d.owner,d.launcher,d.feeRecipient,d.keeper].filter(Boolean).map(getAddress);
  requireCheck(new Set(roles).size===roles.length,"Use separate owner, launcher, fee recipient and keeper addresses");
  return {
    missing, totalSupply:d.totalSupply, miningReserve:d.miningReserve, liquidity:d.liquidity,
    ownerMode:d.ownerMode, pair:"GEM/HKT", quoteToken:getAddress(d.quoteToken),
    illustrativeSeedUsdc:d.illustrativeSeedUsdc, routes:net.routes,
    emission:emissionPlan(d),
    targetPriceUsdc:d.targetPriceUsdc, impliedFdvUsdc:String(total*price), lpGemValueUsdc:String(lp*price),
    hookTaxBps:d.hookTaxBps, assumedBaseFeeBps:d.baseFeeBps, baseFeeSource:d.baseFeeSource,
    hookPercent:Object.fromEntries(Object.entries(split).map(([key,v])=>[key,(v*d.hookTaxBps/1e6).toFixed(4)])),
    steadyFeePercent:(d.baseFeeBps+d.hookTaxBps)/100
  };
}

// Hookit Launch SDK 1.0.0, MasterCConfig v1. Only the three confirmed modules.
// A preview is a view call. It cannot launch a token or charge a fee.
export function hookPreviewConfig(d) {
  inspectDraft(d);
  const {autoBurn,deepenLps,hookToCreator}=d.splitBps;
  const modules=(BigInt(d.hookTaxBps)<<7n) | (1n<<4n) | (BigInt(hookToCreator)<<55n)
    | (1n<<111n) | (1n<<112n) | (BigInt(autoBurn)<<113n) | (BigInt(deepenLps)<<129n);
  return abi.encode(["tuple(uint16,uint256,uint256,tuple(uint32,uint16,bytes)[])"],[[1,modules,0,[]]]);
}

export function sizes(artifact, staticArguments=11) {
  const runtime=(artifact.deployedBytecode.object.length-2)/2;
  const inputs=artifact.abi?.find(entry=>entry.type==="constructor")?.inputs;
  if(inputs) requireCheck(inputs.length===staticArguments &&
    inputs.every(p=>["address","uint256","uint24","int24","bytes32"].includes(p.type)),"Unexpected constructor ABI");
  const init=(artifact.bytecode.object.length-2)/2 + staticArguments*32;
  requireCheck(runtime>0 && runtime<=24576 && init>staticArguments*32 && init<=49152, "Contract exceeds EVM limits or build is empty");
  return {runtime,init,runtimeRemaining:24576-runtime,creationHash:keccak256(artifact.bytecode.object)};
}

export async function rpc(url, calls) {
  const payload=calls.map(([method,...params],id)=>{
    requireCheck(["eth_chainId","eth_getBlockByNumber","eth_getCode","eth_getBalance","eth_getTransactionCount",
      "eth_getTransactionReceipt","eth_getTransactionByHash","eth_getLogs","eth_call"].includes(method),"Read-only RPC");
    return {jsonrpc:"2.0",id,method,params};
  });
  const res=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},
    signal:AbortSignal.timeout(16000),body:JSON.stringify(payload.length===1?payload[0]:payload)});
  requireCheck(res.ok,"RPC HTTP "+res.status);
  const results=[].concat(await res.json());
  return payload.map(({id,method})=>{
    const item=results.find(it=>it.id===id);
    requireCheck(item?.result!=null,method+" "+id+" failed: "+(item?.error?.message?.slice(0,120) || "no response"));
    return item.result;
  });
}

// Retry a read once on the same endpoint with the exact same call list. Never
// retry an RPC error, disagreement or decoded price/identity check.
export async function readWithRetry(read,url,calls) {
  try { return await read(url,calls); }
  catch (e) {
    if (!(e instanceof TypeError && e.message==="fetch failed") && e.name!=="TimeoutError") throw e;
    return read(url,calls);
  }
}

async function check(url, draft) {
  const readPinned=calls=>readWithRetry(rpc,url,calls);
  const [chain,block]=await readPinned([["eth_chainId"],["eth_getBlockByNumber","latest",false]]);
  requireCheck(BigInt(chain)===57073n,"Expected Ink");
  const tag=block.number;
  requireCheck(Math.abs(Date.now()/1000-Number(block.timestamp))<180,"Stale RPC head or local clock");
  const addresses={usdc:net.usdc,hkt:net.hkt,quotron:net.quotron,openFactory:net.openFactory,
    openHook:net.openHook,launchpads:net.launchpads,stateView:STATE_VIEW};
  const contracts=Object.values(addresses).map(a=>getAddress(a));
  const code=await readPinned(contracts.map(a=>["eth_getCode",a,tag]));
  requireCheck(code.every(s=>s.length>2),"Missing contract code");
  const hashes=Object.fromEntries(Object.keys(addresses).map((key,i)=>[key,keccak256(code[i])]));
  async function read(list) {
    const specs=list.map(([to,sig,...args])=>{
      const iface=new Interface(["function "+sig]);
      const fn=iface.fragments[0];
      return {iface,fn,call:["eth_call",{to,data:iface.encodeFunctionData(fn,args)},tag]};
    });
    const results=await readPinned(specs.map(x=>x.call));
    return results.map((v,i)=>specs[i].iface.decodeFunctionResult(specs[i].fn,v)[0]);
  }
  const tokens = {};
  for (const [token,symbol,decimals] of [[net.usdc,"USDC",6],[net.hkt,"HKT",18],[net.quotron,"QUOTRON",18]]) {
    const [ticker,places,supply]=await read([[token,"symbol() view returns(string)"],
      [token,"decimals() view returns(uint8)"],[token,"totalSupply() view returns(uint256)"]]);
    requireCheck(ticker===symbol && Number(places)===decimals && supply>0n,"Unexpected asset "+symbol+" ("+ticker+", "+places+")");
    tokens[symbol]={address:token,decimals,supplyRaw:String(supply)};
  }
  if (draft.owner) {
    const [ownerCode]=await readPinned([["eth_getCode",getAddress(draft.owner),tag]]);
    // A code-free address still needs independent proof of control.
    requireCheck(ownerCode==="0x","Expected a dedicated owner EOA without deployed or delegated code");
  }
  const factory = net.openFactory;
  const [minimum,fee,fdv,hookId,pads,bond,sqrt]=await read([
    ...["MIN_POOL_BPS","launchFee","launchFdvUsdX18","defaultHookId"].map(name=>[factory,name+"() view returns(uint256)"]),
    [factory,"launchpads() view returns(address)"],[net.launchpads,"bond() view returns(uint256)"],
    [STATE_VIEW,"getSlot0(bytes32) view returns(uint160,int24,uint24,uint24)",HKT_POOL]
  ]);
  requireCheck(pads===getAddress(net.launchpads) && minimum>0n && minimum<=10000n, "Factory configuration changed");
  const candidates={ETH:ZeroAddress,USDC:net.usdc,USDT0:net.usdt0,HKT:net.hkt};
  const allowed=await read(Object.values(candidates).map(a=>[factory,"isQuoteAllowed(address) view returns(bool)",a]));
  const pairs=Object.fromEntries(Object.keys(candidates).map((k,i)=>[k,allowed[i]]));
  requireCheck(pairs.HKT===true,"GEM/HKT draft pair is unavailable");
  const policy=inspectDraft(draft,Number(minimum));
  const [preview]=await read([[net.openHook,
    "previewLaunch(bytes,bool,uint8) view returns(tuple(uint24,bool,uint256,uint256,uint16))",
    hookPreviewConfig(draft),false,1]]);
  requireCheck(Number(preview[4])===draft.baseFeeBps+draft.hookTaxBps,"Unexpected fee from Hookit: "+preview[4]);
  // Read-only, indicative 1 USDC path. Independent hop calls do not guarantee execution.
  const quoter="0x8928074CA1b241D8Ec02815881c1Af11E8bC5219";
  const calamari="0x0739Cbf29d499e8c6C3c0b2e3bC2151E986AAA3c";
  async function quote(router,key,forward,amount,pool) {
    const hash=keccak256(abi.encode(["tuple(address,address,uint24,int24,address)"],[key]));
    requireCheck(hash===pool,"Unexpected pool key");
    const [result]=await read([[router,
      "quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) returns(uint256,uint256)",
      [key,forward,amount,"0x"]]]);
    requireCheck(result>0n,"Empty quote");
    return result;
  }
  const hktOut=await quote(quoter,[net.usdc,net.hkt,21000,210,ZeroAddress],true,1000000n,HKT_POOL);
  const ethOut=await quote(quoter,[ZeroAddress,net.usdc,3000,60,ZeroAddress],
    false,1000000n,"0x45a5aed4efc11ff55290b5504f357d6204f7027d14de4af56c1c23faecfb2583");
  const prizeOut=await quote(calamari,[ZeroAddress,net.quotron,8388608,60,"0x4430996A106caF74658c4D6F62b4336fb263e5DC"],
    true,ethOut,"0x2edb48a4d01bf1cccd40410c6ed38efdc955bc8d8e8e73c535b7236611df4a5a");
  const probe=json("out/InkReadProbe.sol/InkReadProbe.json");
  const data=probe.bytecode.object + abi.encode(["address"],[net.quotron]).slice(2);
  const [reply]=await readPinned([["eth_call",{data},tag]]);
  const [digest,skipNFT,vaultBalance]=abi.decode(["bytes32","bool","uint256"],reply);
  requireCheck(digest===sha256("0x8d2c8bbc37170dbacc5e280a21d4e195cff5f32a19fd6a58633fa4e4670478b5fb39bc13dd8f8c4372c5a76191198ac5"),"Quicknet proof failed");
  return {block:Number(tag),blockHash:block.hash,time:new Date(Number(block.timestamp)*1000).toISOString(),tokens,hashes,
    hktSpotUSDC:hktPrice(sqrt),hktSqrtPriceX96:String(sqrt),hktReference:hktReference(sqrt,policy),
    indicativeFromOneUSDC:{HKT:formatEther(hktOut),viaETH:formatEther(ethOut),QUOTRON:formatEther(prizeOut),
      GEM:null,gemQuoteStatus:"Pending deployed GEM/HKT pool and verified pool key"},
    quicknetRound:20791007,optionalSkipNFTConfirmed:skipNFT,ephemeralBalance:String(vaultBalance),
    hookit:{minimumPoolBps:Number(minimum),launchFeeETH:formatEther(fee),defaultFdvUSD:formatEther(fdv),
      defaultHookId:Number(hookId),previewMaxFeeBps:Number(preview[4]),registrationBondETH:formatEther(bond),pairs},policy};
}

export async function inspect(configured = draft) {
  requireCheck(net.chainId===57073 && net.enabled===false,"Keep mainnet disabled");
  inspectDraft(configured);
  const build={
    mainnetMine:sizes(json("out/InkMainnetMine.sol/InkMainnetMine.json"),7),
    openingCheck:sizes(json("out/InkMainnetMine.sol/InkOpeningCheck.json"),0),
    adapter:sizes(json("out/InkV4Adapter.sol/InkV4Adapter.json"),5),
    testMine:sizes(json("out/InkGridMine.sol/InkGridMine.json"))
  };
  const errors=[];
  for (const url of [net.rpcUrl,net.rpcUrlSecondary]) {
    try {
      const live=await check(url,configured);
      return {status:"BLOCKED",mode:"read-only",chainId:57073,build,...live,
        blockers:[...live.policy.missing,
          "Verify launch permissions, selected hook and final payout recipients",
          "Verify live GEM allocation, pool, authenticated quotes and all three swap routes",
          "Rehearse production UI, keeper, single-signer deployment, monitoring and recovery",
          "Independent review and explicit release approval"]};
    } catch (e) { errors.push(new URL(url).hostname+" "+e.message.slice(0,190)); }
  }
  throw Error(errors.join(" | "));
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const local = process.argv.includes("--draft");
  try {
    const configured=process.argv.includes("--accounts")
      ? {...draft,...(await import("./ink-accounts.mjs")).localRoles()} : draft;
    const report=local ? {status:"BLOCKED",mode:"draft-only",policy:inspectDraft(configured)} : await inspect(configured);
    console.log(JSON.stringify(report,null,2));
    if (process.argv.includes("--strict")) process.exitCode=2;
  } catch (e) {
    console.error((local ? "Draft check failed. " : "Check failed. Build with forge build first. ")+e.message.slice(0,500));
    process.exitCode=1;
  }
}
