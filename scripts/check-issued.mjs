// Public, read-only verification of a direct Hookit Open V3 launch.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {AbiCoder,Interface,ZeroAddress,ZeroHash,getAddress,id,isHexString,keccak256,parseEther,toBeHex} from "ethers";
import {rpc,readWithRetry} from "./check-ink.mjs";
import {prepareHkt} from "./prepare-hkt.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const factory=getAddress(net.openFactory), hkt=getAddress(net.hkt);
const manager=getAddress("0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32");
const coder=AbiCoder.defaultAbiCoder();
// Open V3 launch event observed on the pinned fork. Indexed id, token, creator.
const launchTopic="0x26633ab9dab6121f715c8424a6748db67d0f0ef6454f2efac0cdf2571e4f3693";
const initTopic=id("Initialize(bytes32,address,address,uint24,int24,address,uint160,int24)");
const transfer=id("Transfer(address,address,uint256)");
const reserve=parseEther("90000"), lp=parseEther("10000");
const views=new Interface([
  "function creator() view returns(address)","function name() view returns(string)",
  "function symbol() view returns(string)","function decimals() view returns(uint8)",
  "function totalSupply() view returns(uint256)","function balanceOf(address) view returns(uint256)",
  "function openInfo(uint256) view returns(uint256,uint256,uint256,uint256)",
  "function poolKeyOfMarket(uint256,uint256) view returns((address,address,uint24,int24,address))"
]);
const check=(ok,reason)=>{if(!ok) throw Error(reason);};
const hash=h=>isHexString(h,32) && h!==ZeroHash;
const publicAddress=s=>typeof s==="string" && isHexString(s,20) && getAddress(s)!==ZeroAddress;
const topicAddress=t=>{
  check(isHexString(t,32) && t.startsWith("0x"+"0".repeat(24)),"Malformed address topic");
  return getAddress("0x"+t.slice(-40));
};
function transfers(logs,token,expected) {
  const records=logs.filter(l=>getAddress(l.address)===token && l.topics[0]===transfer);
  check(records.length===expected.length,"Unexpected transfer count");
  for(const [i,[from,to,amount]] of expected.entries()) {
    const {topics,data}=records[i];
    check(topics.length===3 && topicAddress(topics[1])===from && topicAddress(topics[2])===to &&
      data===toBeHex(amount,32),"Transfer mismatch");
  }
}

async function verify(url,read,{dev,deployer,launchTx,quoteSeedRaw},fixture) {
  const query=calls=>readWithRetry(read,url,calls);
  const [chain,tx,r]=await query([["eth_chainId"],["eth_getTransactionByHash",launchTx],
    ["eth_getTransactionReceipt",launchTx]]);
  check(BigInt(chain)===57073n && BigInt(tx.chainId)===57073n,"Wrong chain");
  const tag=r.blockNumber,blockNumber=Number(tag);
  check(r.status==="0x1" && Number.isSafeInteger(blockNumber) && blockNumber>0 && hash(r.blockHash) &&
    r.transactionHash===launchTx && tx.hash===launchTx && tx.blockNumber===tag && tx.blockHash===r.blockHash &&
    r.transactionIndex===tx.transactionIndex && [tx,r].every(v=>getAddress(v.from)===dev && getAddress(v.to)===factory),
    "Expected successful direct Dev launch with matching receipt");
  const logs=r.logs;
  check(logs.every(l=>l.removed===false && l.transactionHash===launchTx && l.blockHash===r.blockHash &&
    l.blockNumber===tag && l.transactionIndex===r.transactionIndex),"Inconsistent receipt logs");
  const events=logs.filter(l=>getAddress(l.address)===factory && l.topics[0]===launchTopic);
  check(events.length===1 && events[0].topics.length===4,"Expected one Open V3 event");
  const {topics,data}=events[0];
  const launchId=BigInt(topics[1]),gem=topicAddress(topics[2]);
  check(isHexString(topics[1],32) && launchId>0n && topicAddress(topics[3])===dev &&
    ![factory,hkt,dev,deployer,ZeroAddress,manager].includes(gem),"Unexpected creator or GEM");
  const [poolId]=coder.decode(["bytes32"],data);
  check(hash(poolId) && data===coder.encode(["bytes32","address","uint256","uint256","bytes32"],
    [poolId,net.openHook,12,1,fixture.hashes.configHash]),"Unexpected hook or config");
  const abi=new Interface(["function "+fixture.hashes.signature]);
  const [p,t]=abi.decodeFunctionData("launchOpen",tx.input);
  const uri=p[2],fdv=t[0],seed=BigInt(quoteSeedRaw);
  const base=fixture.launchOpen;
  const params=Object.values({...base.params,metadataURI:uri,markets:[[hkt,10000]]});
  const terms=Object.values({...base.terms,startFdvQuote:fdv,quoteSeed:seed,allocations:[[deployer,reserve,"0x"]]});
  check(fdv>0n && BigInt(tx.value)===BigInt(fixture.snapshot.launchFeeWei) &&
    tx.input===abi.encodeFunctionData("launchOpen",[params,terms]),"Launch terms, allocation, fee or seed mismatch");
  check(/^(https|ipfs):\/\/[^\s?#@]+$/i.test(uri) && uri.length<=512 &&
    !new URL(uri).hostname.endsWith(".invalid"),"Review metadata URI");
  transfers(logs,gem,[[ZeroAddress,factory,lp+reserve],[factory,manager,lp],[factory,deployer,reserve]]);

  const calls=[[gem,"creator"],[gem,"name"],[gem,"symbol"],[gem,"decimals"],[gem,"totalSupply"],
    [gem,"balanceOf",deployer],[factory,"openInfo",launchId],[factory,"poolKeyOfMarket",launchId,0]];
  const [block,code,...raw]=await query([["eth_getBlockByNumber",tag,false],["eth_getCode",gem,tag],
    ...calls.map(([to,fn,...args])=>["eth_call",{to,data:views.encodeFunctionData(fn,args)},tag])]);
  check(block.number===tag && block.hash===r.blockHash && block.transactions[Number(tx.transactionIndex)]===launchTx &&
    isHexString(code) && code.length>2,"Block or GEM code mismatch");
  const [[creator],[name],[symbol],[decimals],[supply],[balance],[poolAmount,allocated,target,used],[key]]=
    raw.map((v,i)=>views.decodeFunctionResult(calls[i][1],v));
  check(creator===dev && name==="Gem" && symbol==="GEM" && decimals===18n && supply===lp+reserve &&
    balance===reserve,"Token identity, supply or issuance-block balance mismatch");
  check(poolAmount===lp && allocated===reserve && target===fdv && used<=seed && (seed===0n || used>0n),
    "Unexpected openInfo");
  const payments=seed===0n?[]:[[dev,factory,seed],[factory,manager,used]];
  if(seed>used) payments.push([factory,dev,seed-used]);
  transfers(logs,hkt,payments);
  const [a,b,fee,spacing,hook]=key;
  check(BigInt(a)<BigInt(b) && [a,b].includes(gem) && [a,b].includes(hkt) && fee===0n && spacing===60n &&
    hook===getAddress(net.openHook) && poolId===keccak256(coder.encode(["address","address","uint24","int24","address"],key)),
    "Unexpected pool key or ID");
  const initialized=logs.filter(l=>getAddress(l.address)===manager && l.topics[0]===initTopic && l.topics[1]===poolId);
  check(initialized.length===1 && topicAddress(initialized[0].topics[2])===a && topicAddress(initialized[0].topics[3])===b,
    "Missing pool initialization");
  const [initialFee,initialSpacing,initialHook,initialPrice]=coder.decode(
    ["uint24","int24","address","uint160","int24"],initialized[0].data);
  check(initialFee===fee && initialSpacing===spacing && initialHook===hook && initialPrice>0n,
    "Initialization disagrees with the pool key");
  const [again,finalized]=await query([["eth_getBlockByNumber",tag,false],["eth_getBlockByNumber","finalized",false]]);
  check(again.hash===block.hash && again.number===tag && Number(finalized.number)>=blockNumber,"Reorg or awaiting finality");
  return {blockNumber,blockHash:block.hash,launchId:String(launchId),gem,dev,deployer,initialSqrtPriceX96:String(initialPrice),
    pool:{currency0:a,currency1:b,fee:Number(fee),tickSpacing:Number(spacing),hooks:hook,id:poolId},
    launchTx,callHash:keccak256(tx.input),gemCodeHash:keccak256(code),metadataURI:uri,
    startFdvQuoteRaw:String(fdv),quoteSeedRaw,usedHktRaw:String(used),deployerBalanceRaw:String(balance),
    lpRaw:String(poolAmount),reserveRaw:String(allocated)};
}

export async function checkIssued({dev,deployer,launchTx,quoteSeedRaw},read=rpc) {
  check(publicAddress(dev) && publicAddress(deployer) && getAddress(dev)!==getAddress(deployer),"Distinct public roles required");
  check(hash(launchTx) && typeof quoteSeedRaw==="string" && /^(0|[1-9]\d{0,77})$/.test(quoteSeedRaw) &&
    BigInt(quoteSeedRaw)<1n<<256n,"Expected launch hash and explicit raw quote seed");
  const urls=[net.rpcUrl,net.rpcUrlSecondary];
  check(urls.every(url=>new URL(url).protocol==="https:") && new Set(urls.map(url=>new URL(url).hostname)).size===2,
    "Two distinct public RPC hosts required");
  const input={dev:getAddress(dev),deployer:getAddress(deployer),launchTx:launchTx.toLowerCase(),quoteSeedRaw};
  const fixture=prepareHkt({devIssuer:true,zeroSeed:quoteSeedRaw==="0"});
  const [a,b]=await Promise.all(urls.map(url=>verify(url,read,input,fixture)));
  check(JSON.stringify(a)===JSON.stringify(b),"RPC evidence disagrees");
  const {gem,pool,blockNumber}=a;
  const candidate={chainId:57073,gem,pool,launchTx:a.launchTx,blockNumber,
    reviewedAt:new Date().toISOString(),reviewed:false,miningOpen:false};
  return {status:"BLOCKED",candidate,evidence:a,blockers:[
    "Manual review required before publishing a waiting page. Mining stays closed.",
    "Check the agreed FDV, launch costs, metadata content, address control, present balances and executable liquidity."
  ]};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const options=new Map(), flags=process.argv.slice(2);
    while(flags.length) {
      const k=flags.shift();
      check(["--tx","--dev","--deployer","--zero-seed","--quote-seed-raw","--candidate"].includes(k) &&
        !options.has(k),"Unknown or duplicate flag");
      options.set(k,["--zero-seed","--candidate"].includes(k) ? true : flags.shift());
    }
    const zero=options.has("--zero-seed");
    check(zero!==options.has("--quote-seed-raw") && options.get("--quote-seed-raw")!=="0","Select one seed option");
    const report=await checkIssued({launchTx:options.get("--tx"),dev:options.get("--dev"),deployer:options.get("--deployer"),
      quoteSeedRaw:zero?"0":options.get("--quote-seed-raw")});
    console.log(JSON.stringify(options.has("--candidate")?report.candidate:report,null,2));
  } catch(e) {
    console.error(JSON.stringify({status:"BLOCKED",error:e.constructor===Error&&!e.code?e.message.slice(0,160):"Invalid data or unavailable evidence"}));
    process.exitCode=1;
  }
}
