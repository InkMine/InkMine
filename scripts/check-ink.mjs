// Read-only. No dotenv, wallet, signer, transaction builder or broadcast method.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { AbiCoder, Interface, ZeroAddress, formatEther, getAddress, keccak256, sha256 } from "ethers";
import { HKT_POOL, STATE_VIEW, hktPrice } from "../frontend/ledger.mjs";

const json = path => JSON.parse(readFileSync(new URL("../" + path,import.meta.url),"utf8"));
const net = json("config/networks.json").inkMainnet;
const draft = json("config/gem-draft.json");
const blocked = "0x3fdd1b1592c50d998a19d881195efe795c631ecb";
const requireCheck = (ok, message) => { if (!ok) throw Error(message); };
const abi = AbiCoder.defaultAbiCoder();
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
  const price = BigInt(d.targetPriceUsdc);
  const split = d.splitBps;
  requireCheck(d.hookTaxBps===400 && d.baseFeeBps===100 && d.baseFeeSource==="historical-preview" &&
    split && Object.keys(split).length===3 &&
    split.autoBurn===2500 && split.deepenLps===2500 && split.hookToCreator===5000,
    "Fee policy mismatch");
  if (d.supplyConfirmed!==true) missing.push("Approve supply and allocation");
  // The pinned fork and the deployed test mine use a different supply and
  // release schedule. An encoded hook does not verify launch price or payouts.
  missing.push("Rehearse an emission schedule for the 90,000 GEM reserve",
    "Verify a launch configuration that targets 4 USDC per GEM",
    "Recheck the platform base fee and confirm the hook creator payout reaches the dev address");
  if (!d.quoteToken) missing.push("Choose an allowed opening pair and review liquidity");
  else getAddress(d.quoteToken);
  for (const field of ["owner","launcher","feeRecipient","keeper"]) {
    if (!d[field]) { missing.push("Provide production " + field); continue; }
    const a = getAddress(d[field]).toLowerCase();
    requireCheck(a!==blocked && a!==ZeroAddress,"Test or zero address forbidden for "+field);
  }
  if (d.keeper) requireCheck(![d.owner,d.launcher,d.feeRecipient].some(a=>a?.toLowerCase()===d.keeper.toLowerCase()),"Use a separate keeper");
  return {
    missing, totalSupply:d.totalSupply, miningReserve:d.miningReserve, liquidity:d.liquidity,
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

export function sizes(artifact) {
  const runtime=(artifact.deployedBytecode.object.length-2)/2;
  const init=(artifact.bytecode.object.length-2)/2 + 11*32;
  requireCheck(runtime>0 && runtime<=24576 && init>352 && init<=49152, "Mine exceeds EVM limits or build is empty");
  return {runtime,init,runtimeRemaining:24576-runtime,creationHash:keccak256(artifact.bytecode.object)};
}

export async function rpc(url, calls) {
  const payload=calls.map(([method,...params],id)=>{
    requireCheck(["eth_chainId","eth_getBlockByNumber","eth_getCode","eth_call"].includes(method),"Read-only RPC");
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

async function check(url) {
  const [chain,block]=await rpc(url,[["eth_chainId"],["eth_getBlockByNumber","latest",false]]);
  requireCheck(BigInt(chain)===57073n,"Expected Ink");
  const tag=block.number;
  requireCheck(Math.abs(Date.now()/1000-Number(block.timestamp))<180,"Stale RPC head or local clock");
  const addresses={usdc:net.usdc,hkt:net.hkt,quotron:net.quotron,openFactory:net.openFactory,
    openHook:net.openHook,launchpads:net.launchpads,stateView:STATE_VIEW};
  const contracts=Object.values(addresses).map(a=>getAddress(a));
  const code=await rpc(url,contracts.map(a=>["eth_getCode",a,tag]));
  requireCheck(code.every(s=>s.length>2),"Missing contract code");
  const hashes=Object.fromEntries(Object.keys(addresses).map((key,i)=>[key,keccak256(code[i])]));
  async function read(list) {
    const specs=list.map(([to,sig,...args])=>{
      const iface=new Interface(["function "+sig]);
      const fn=iface.fragments[0];
      return {iface,fn,call:["eth_call",{to,data:iface.encodeFunctionData(fn,args)},tag]};
    });
    const results=await rpc(url,specs.map(x=>x.call));
    return results.map((v,i)=>specs[i].iface.decodeFunctionResult(specs[i].fn,v)[0]);
  }
  const tokens = {};
  for (const [token,symbol,decimals] of [[net.usdc,"USDC",6],[net.hkt,"HKT",18],[net.quotron,"QUOTRON",18]]) {
    const [ticker,places,supply]=await read([[token,"symbol() view returns(string)"],
      [token,"decimals() view returns(uint8)"],[token,"totalSupply() view returns(uint256)"]]);
    requireCheck(ticker===symbol && Number(places)===decimals && supply>0n,"Unexpected asset "+symbol+" ("+ticker+", "+places+")");
    tokens[symbol]={address:token,decimals,supplyRaw:String(supply)};
  }
  const factory = net.openFactory;
  const [minimum,fee,fdv,hookId,pads,bond,sqrt]=await read([
    ...["MIN_POOL_BPS","launchFee","launchFdvUsdX18","defaultHookId"].map(name=>[factory,name+"() view returns(uint256)"]),
    [factory,"launchpads() view returns(address)"],[net.launchpads,"bond() view returns(uint256)"],
    [STATE_VIEW,"getSlot0(bytes32) view returns(uint160,int24,uint24,uint24)",HKT_POOL]
  ]);
  requireCheck(pads===getAddress(net.launchpads) && minimum>0n && minimum<=10000n, "Factory configuration changed");
  const candidates={ETH:ZeroAddress,USDC:net.usdc,HKT:net.hkt,...(draft.quoteToken?{draft:draft.quoteToken}:{})};
  const allowed=await read(Object.values(candidates).map(a=>[factory,"isQuoteAllowed(address) view returns(bool)",a]));
  const pairs=Object.fromEntries(Object.keys(candidates).map((k,i)=>[k,allowed[i]]));
  requireCheck(pairs.draft!==false,"Draft pair is unavailable");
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
  const ethOut=await quote(quoter,[ZeroAddress,net.hkt,0,60,"0xBD7E7815C640a67cAbD9a93A15D1f250AAeeaAc8"],
    false,hktOut,"0xdc2f8c6d0a436fd2fb35c1003caf4acb25da7b58bd1475c7039917a30cb3ad59");
  const prizeOut=await quote(calamari,[ZeroAddress,net.quotron,8388608,60,"0x4430996A106caF74658c4D6F62b4336fb263e5DC"],
    true,ethOut,"0x2edb48a4d01bf1cccd40410c6ed38efdc955bc8d8e8e73c535b7236611df4a5a");
  const probe=json("out/InkReadProbe.sol/InkReadProbe.json");
  const data=probe.bytecode.object + abi.encode(["address"],[net.quotron]).slice(2);
  const [reply]=await rpc(url,[["eth_call",{data},tag]]);
  const [digest,skipNFT,vaultBalance]=abi.decode(["bytes32","bool","uint256"],reply);
  requireCheck(digest===sha256("0x8d2c8bbc37170dbacc5e280a21d4e195cff5f32a19fd6a58633fa4e4670478b5fb39bc13dd8f8c4372c5a76191198ac5"),"Quicknet proof failed");
  return {block:Number(tag),blockHash:block.hash,time:new Date(Number(block.timestamp)*1000).toISOString(),tokens,hashes,
    hktSpotUSDC:hktPrice(sqrt),indicativeFromOneUSDC:{HKT:formatEther(hktOut),viaETH:formatEther(ethOut),QUOTRON:formatEther(prizeOut)},
    quicknetRound:20791007,optionalSkipNFTConfirmed:skipNFT,ephemeralBalance:String(vaultBalance),
    hookit:{minimumPoolBps:Number(minimum),launchFeeETH:formatEther(fee),defaultFdvUSD:formatEther(fdv),
      defaultHookId:Number(hookId),previewMaxFeeBps:Number(preview[4]),registrationBondETH:formatEther(bond),pairs},policy};
}

export async function inspect() {
  requireCheck(net.chainId===57073 && net.enabled===false,"Keep mainnet disabled");
  inspectDraft(draft);
  const mine=json("out/InkGridMine.sol/InkGridMine.json");
  const build=sizes(mine);
  const errors=[];
  for (const url of [net.rpcUrl,net.rpcUrlSecondary]) {
    try {
      const live=await check(url);
      return {status:"BLOCKED",mode:"read-only",chainId:57073,build,...live,
        blockers:[...live.policy.missing,
          "Verify launch permissions, selected hook and final payout recipients",
          "Verify live GEM allocation, pool, authenticated quotes and all three swap routes",
          "Rehearse production UI, keeper, multisig deployment, monitoring and recovery",
          "Independent review and explicit release approval"]};
    } catch (e) { errors.push(new URL(url).hostname+" "+e.message.slice(0,190)); }
  }
  throw Error(errors.join(" | "));
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const local = process.argv.includes("--draft");
  try {
    const report=local ? {status:"BLOCKED",mode:"draft-only",policy:inspectDraft(draft)} : await inspect();
    console.log(JSON.stringify(report,null,2));
    if (process.argv.includes("--strict")) process.exitCode=2;
  } catch (e) {
    console.error((local ? "Draft check failed. " : "Check failed. Build with forge build first. ")+e.message.slice(0,500));
    process.exitCode=1;
  }
}
