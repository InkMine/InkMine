// Read-only candidate. No signer, wallet, private config, transaction encoding or broadcast.
import {readFileSync} from "node:fs";
import {setDefaultResultOrder} from "node:dns";
import {pathToFileURL} from "node:url";
import {AbiCoder, Interface, ZeroAddress, getAddress, isHexString, keccak256, toQuantity} from "ethers";
import {HKT_POOL} from "../frontend/ledger.mjs";
import {rpc, readWithRetry} from "./check-ink.mjs";

const net = JSON.parse(readFileSync(new URL("../config/networks.json", import.meta.url))).inkMainnet;
const UNI = "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32";
const CAL = "0x6E4723A612831AfB9f5B2a5aE22723c37aAB9560";
const uniQuoter = "0x8928074CA1b241D8Ec02815881c1Af11E8bC5219";
const calQuoter = "0x0739Cbf29d499e8c6C3c0b2e3bC2151E986AAA3c";
const ethPool = "0x45a5aed4efc11ff55290b5504f357d6204f7027d14de4af56c1c23faecfb2583";
const prizePool = "0x2edb48a4d01bf1cccd40410c6ed38efdc955bc8d8e8e73c535b7236611df4a5a";
const hktKey = [net.usdc, net.hkt, 21000, 210, ZeroAddress];
const ethKey = [ZeroAddress, net.usdc, 3000, 60, ZeroAddress];
const prizeKey = [ZeroAddress, net.quotron, 8388608, 60, "0x4430996A106caF74658c4D6F62b4336fb263e5DC"];
const budgets = {miner:"pendingHktUsdc", motherlode:"pendingMotherlodeHktUsdc",
  prize:"pendingQuotronUsdc", buyback:"pendingBuybackUsdc"};
const groups = {HKT:["miner","motherlode"], QUOTRON:["prize"], GEM:["buyback"]};
const idOf = key => keccak256(AbiCoder.defaultAbiCoder().encode(["address","address","uint24","int24","address"], key));
const clock = () => Math.floor(Date.now()/1000);
const micro = 1_000_000n;
const maxIn = (1n<<127n)-1n;
const maxUint = (1n<<256n)-1n;
const bps = 10_000n;
const ceil = (a,b) => (a+b-1n)/b;
const uint = (value,max=maxUint) => typeof value==="bigint" && value>0n && value<=max;
const requireThat = (ok, message) => { if (!ok) throw Error(message); };
const fresh = (t,now) => Number.isSafeInteger(t) && t>0 && now-t<=20 && t<=now+3;
const address = value => {
  const checked=getAddress(value);
  requireThat(checked!==ZeroAddress,"Zero deployment address");
  return checked;
};

function verifyHead(header,now) {
  const block=Number(header?.number), timestamp=Number(header?.timestamp);
  requireThat(Number.isSafeInteger(block) && block>0 && isHexString(header.hash,32) && fresh(timestamp,now),
    "Stale or invalid Ink head");
  return {block,timestamp,hash:header.hash};
}

// Every observation must agree across both RPCs at a common height, including the
// hash after the last price read. The second RPC is not an independent price source.
export async function openInkReadView({read:transport=rpc,now=clock}={}) {
  const read=(url,calls)=>readWithRetry(transport,url,calls);
  requireThat(net.rpcUrl && net.rpcUrlSecondary && net.rpcUrl!==net.rpcUrlSecondary,"Expected two Ink RPCs");
  const both = fn => Promise.all([net.rpcUrl,net.rpcUrlSecondary].map(fn));
  const heads=await both(async url=>{
    const [chain,h]=await read(url,[["eth_chainId"],["eth_getBlockByNumber","latest",false]]);
    requireThat(BigInt(chain)===57073n,"Wrong chain");
    return verifyHead(h,now());
  });
  requireThat(Math.abs(heads[0].block-heads[1].block)<=8,"RPC heads too far apart");
  const head=heads[0].block<=heads[1].block ? heads[0] : heads[1];
  const tag=toQuantity(head.block);
  async function confirm() {
    await both(async url=>{
      const [h]=await read(url,[["eth_getBlockByNumber",tag,false]]);
      const b=verifyHead(h,now());
      requireThat(b.hash===head.hash && b.block===head.block && b.timestamp===head.timestamp,"RPC block changed");
    });
  }
  async function checked(calls) {
    const [a,b]=await both(url=>read(url,calls));
    requireThat(a.length===calls.length && b.length===calls.length && a.every((v,i)=>v===b[i]),"RPC value mismatch");
    return a;
  }
  async function calls(items,request=checked,blockTag=tag) {
    const specs=items.map(([to,signature,...args])=>{
      const iface=new Interface(["function "+signature]);
      const fn=iface.fragments[0];
      return {iface,fn,call:["eth_call",{to,data:iface.encodeFunctionData(fn,args)},blockTag]};
    });
    const result=await request(specs.map(v=>v.call));
    return specs.map(({iface,fn},i)=>iface.decodeFunctionResult(fn,result[i]));
  }
  async function code(accounts,request=checked) {
    const entries=Object.entries(accounts);
    const raw=await request(entries.map(([to])=>["eth_getCode",to,tag]));
    for (const [i,[,hash]] of entries.entries()) requireThat(raw[i]!=="0x" && keccak256(raw[i])===hash,
      "Deployment runtime hash mismatch");
  }
  await confirm();
  // Upkeep needs two independently decoded observations, including nonce views.
  // Price calls still require byte-for-byte agreement across both nodes.
  const nodes=[net.rpcUrl,net.rpcUrlSecondary].map(url=>{
    const request=async items=>{
      const response=await read(url,items);
      requireThat(response.length===items.length,"Incomplete RPC observation");
      return response;
    };
    return {head,calls:items=>calls(items,request),code:accounts=>code(accounts,request),
      balance:async keeper=>{
        const [value]=await request([["eth_getBalance",address(keeper),tag]]);
        requireThat(/^0x(0|[1-9a-f][0-9a-f]{0,63})$/i.test(value),"Invalid gas balance");
        return BigInt(value);
      },
      nonces:keeper=>request([tag,"latest","pending"].map(t=>["eth_getTransactionCount",address(keeper),t]))};
  });
  // An older pool sample can only be used for comparison. It cannot replace the
  // fresh view used for scheduling, transaction simulation, balances or nonces.
  async function historical(lag) {
    requireThat(Number.isSafeInteger(lag) && lag>=30 && lag<=300 && head.block>lag,"Invalid sample offset");
    const block=head.block-lag, oldTag=toQuantity(block);
    async function headers() {
      const pair=await both(async url=>{
        const [b]=await read(url,[["eth_getBlockByNumber",oldTag,false]]);
        const age=head.timestamp-Number(b?.timestamp);
        requireThat(Number(b?.number)===block && isHexString(b?.hash,32) &&
          Number.isSafeInteger(age) && age>=lag && age<=lag+15,"Invalid historical Ink block");
        return {block,hash:b.hash,timestamp:Number(b.timestamp)};
      });
      requireThat(pair[0].hash===pair[1].hash && pair[0].timestamp===pair[1].timestamp,"Historical block disagreement");
      return pair[0];
    }
    const sample=await headers();
    return {head:sample,calls:items=>calls(items,checked,oldTag),confirm:async()=>{
      const h=await headers();
      requireThat(h.hash===sample.hash && h.timestamp===sample.timestamp,"Historical block changed");
    }};
  }
  return {head,calls:items=>calls(items),code:accounts=>code(accounts),confirm,nodes,historical};
}

export async function observeInkMine(view,d) {
  const [mine,adapter,vault,gem,keeper]=[d.mine,d.adapter,d.vault,d.gem,d.keeper].map(address);
  requireThat(new Set([mine,adapter,vault,gem,keeper,net.hkt,net.quotron,net.usdc]).size===8,"Overlapping addresses");
  await view.code({[mine]:d.hashes.mine,[adapter]:d.hashes.adapter,[vault]:d.hashes.vault,[gem]:d.hashes.gem});
  const wiring=[
    [mine,"gameToken",gem],[mine,"swapAdapter",adapter],[mine,"prizeVault",vault],[mine,"keeper",keeper],
    [mine,"usdc",net.usdc],[mine,"hkt",net.hkt],[mine,"quotron",net.quotron],
    [adapter,"mine",mine],[adapter,"gem",gem],[adapter,"quote",net.hkt],[vault,"mine",mine],[vault,"quotron",net.quotron]
  ];
  const results=await view.calls(wiring.map(([to,name])=>[to,name+"() view returns(address)"]));
  requireThat(wiring.every(([, ,expected],i)=>results[i][0]===getAddress(expected)),"Wrong mine bindings");
  const [state,[decimals],...amounts]=await view.calls([
    [mine,"upkeep() view returns(uint256,uint64,uint64,bool,bool,bool)"],
    [gem,"decimals() view returns(uint8)"],
    ...Object.values(budgets).map(name=>[mine,name+"() view returns(uint256)"])
  ]);
  requireThat(state[0]===BigInt(view.head.timestamp) && decimals===18n,"Inconsistent mine snapshot");
  const tokens={HKT:net.hkt,QUOTRON:net.quotron,GEM:gem};
  const bounds=await view.calls(Object.values(tokens).flatMap(token=>[
    [mine,"minOutputPerUsdc(address) view returns(uint256)",token],
    [mine,"quoteValidUntil(address) view returns(uint256)",token]
  ]));
  return {mine,adapter,keeper,tokens,upkeep:[...state],processing:state[3],allocating:state[5],
    amounts:Object.fromEntries(Object.keys(budgets).map((k,i)=>[k,amounts[i][0]])),
    live:Object.fromEntries(Object.keys(tokens).map((k,i)=>[k,{rate:bounds[i*2][0],until:bounds[i*2+1][0]}]))};
}

export function checkGemPool(key,gem,poolId) {
  const token=address(gem);
  requireThat(isHexString(poolId,32) && idOf(key)===poolId && key[4]===getAddress(net.openHook) &&
    Number(key[3])===60 && BigInt(key[0])<BigInt(key[1]) &&
    ((key[0]===token && key[1]===net.hkt) || (key[1]===token && key[0]===net.hkt)),"Wrong GEM/HKT pool");
  return key[0]===net.hkt;
}

export async function quoteInkBudgets(view,state,market) {
  const checks=new Map();
  async function hop(router,key,forward,input,pool) {
    requireThat(idOf(key)===pool && uint(input,maxIn),"Invalid swap input or pool");
    if (!checks.has(router)) checks.set(router,view.calls([[router,"poolManager() view returns(address)"]]));
    const [[manager]]=await checks.get(router);
    requireThat(manager===getAddress(router===uniQuoter ? UNI : CAL),"Wrong pool manager");
    const [[out]]=await view.calls([[router,
      "quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) returns(uint256,uint256)",
      [key,forward,input,"0x"]]]);
    requireThat(uint(out,maxIn),"Empty or excessive quote");
    return out;
  }
  async function exact(name,input) {
    if (!input) return {input};
    if (name==="prize") {
      const eth=await hop(uniQuoter,ethKey,false,input,ethPool);
      return {input,eth,out:await hop(calQuoter,prizeKey,true,eth,prizePool)};
    }
    if (name!=="buyback") return {input,out:await hop(uniQuoter,hktKey,true,input,HKT_POOL)};
    requireThat(state.tokens.GEM && uint(market?.launchId) && market?.poolId,"No verified GEM/HKT market");
    const [key]=await view.calls([[net.openFactory,
      "poolKeyOfMarket(uint256,uint256) view returns(address,address,uint24,int24,address)",market.launchId,0]]);
    const forward=checkGemPool(key,state.tokens.GEM,market.poolId);
    const hkt=await hop(uniQuoter,hktKey,true,input,HKT_POOL);
    return {input,hkt,out:await hop(uniQuoter,key,forward,hkt,market.poolId)};
  }
  const rows=await Promise.all(Object.entries(state.amounts).map(async ([name,input])=>{
    try {return [name,await exact(name,input)];}
    catch {return [name,{input,error:name==="buyback" && !market ? "No verified GEM/HKT market" : "Quote unavailable or inconsistent"}];}
  }));
  return Object.fromEntries(rows);
}

// Amounts are raw USDC base units. Omitting deployment selects a labeled fixture,
// never an implicit market or a signing account.
export async function collectInkQuotes({deployment, sample, read=rpc, now=clock}={}) {
  requireThat(!(deployment && sample),"Do not mix fixture budgets and live data");
  const view=await openInkReadView({read,now});
  const state=deployment ? await observeInkMine(view,deployment) : {
    amounts:sample ?? {miner:240000n,motherlode:120000n,prize:240000n,buyback:960000n},
    tokens:{HKT:net.hkt,QUOTRON:net.quotron,GEM:null},processing:false,allocating:false
  };
  requireThat(Object.keys(state.amounts).length===4 && Object.keys(budgets).every(k=>
    state.amounts[k]===0n || uint(state.amounts[k],maxIn)),"Invalid USDC budgets");
  const legs=await quoteInkBudgets(view,state,deployment?.market);
  await view.confirm();
  return {chainId:57073,mode:deployment?"observed":"example",...view.head,...state,legs};
}

// Independent, authenticated net receipts for these exact budgets must be
// supplied by the caller. This tool does not establish the source's authenticity.
export function reviewInkQuotes(snapshot,references={},now=clock()) {
  const s=snapshot;
  requireThat(s.chainId===57073 && Number.isSafeInteger(now) && fresh(s.timestamp,now) &&
    Number.isSafeInteger(s.block) && s.block>0 && isHexString(s.hash,32),"Invalid or stale quote snapshot");
  const decisions={};
  for (const [symbol,names] of Object.entries(groups)) {
    const relevant=names.filter(n=>s.amounts[n]!==0n);
    if (!relevant.length) {decisions[symbol]={status:"idle"};continue;}
    try {
      requireThat(!s.processing,"Processing settlement or refund");
      requireThat(symbol!=="HKT" || !s.allocating,"HKT distribution in progress");
      requireThat(s.tokens[symbol],symbol==="GEM"?"No verified GEM/HKT market":"Missing token");
      const token=address(s.tokens[symbol]);
      requireThat(symbol==="GEM" || token===getAddress(symbol==="HKT"?net.hkt:net.quotron),"Token mismatch");
      let validUntil=s.timestamp+30, rate=0n;
      for (const name of relevant) {
        const {input,out}=s.legs[name], ref=references[name];
        requireThat(uint(input,maxIn) && input===s.amounts[name] && uint(out,maxIn),"Missing size-specific quote");
        requireThat(ref?.token===token && ref.input===input && uint(ref.out,maxIn) &&
          ref.chainId===57073 && ref.independent===true && ref.authenticated===true,"Missing independent reference");
        requireThat(Number.isSafeInteger(ref.observedAt) && ref.observedAt<=now && now-ref.observedAt<=30 &&
          Number.isSafeInteger(ref.validUntil) && ref.validUntil<=ref.observedAt+60,"Stale reference");
        validUntil=Math.min(validUntil,ref.validUntil);
        requireThat(validUntil>now+5,"Insufficient lifetime");
        const difference=ref.out>out ? ref.out-out : out-ref.out;
        requireThat(difference*bps<=ref.out*200n,"Quote deviation exceeds 2%");
        // At most 0.5% below the local quote and 2% below the independent net reference.
        // Both conversions round upward so the mine's integer floor respects both limits.
        const local=ceil(out*9950n,bps), external=ceil(ref.out*9800n,bps);
        const need=ceil((local>external ? local : external)*micro,input);
        if (need>rate) rate=need;
      }
      // One bound is shared across both HKT purchases. Never dilute one leg to make another fill.
      const fits=r=>uint(r) && relevant.every(name=>{
        const {input,out}=s.legs[name];
        return r*input<=maxUint && r*input/micro>0n && r*input/micro<=out;
      });
      requireThat(fits(rate),"No jointly fillable protected rate");
      const live=s.live?.[symbol];
      if (s.mode==="observed") {
        requireThat(live && typeof live.until==="bigint" && typeof live.rate==="bigint","Unknown existing bound");
        if (live.until>=BigInt(s.timestamp) && live.rate>rate) {
          requireThat(fits(live.rate),"Do not loosen a live bound");
          rate=live.rate;
        }
      }
      decisions[symbol]={status:"review",token,minimumPerUsdc:rate,validUntil,
        minimumReceipts:Object.fromEntries(relevant.map(name=>[name,s.amounts[name]*rate/micro]))};
    } catch(error) {
      decisions[symbol]={status:"defer",reason:error.message};
    }
  }
  const unreviewedLive=Object.entries(decisions).filter(([symbol,decision])=>
    decision.status==="defer" && s.live?.[symbol]?.until>=BigInt(s.timestamp)).map(([symbol])=>symbol);
  return {readOnly:true,executable:false,decisions,unreviewedLive};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    requireThat(process.argv.length===2,"Usage: node scripts/ink-quotes.mjs");
    // Some Windows hosts advertise IPv6 DNS records without a usable IPv6 route.
    // Limit this preference to the standalone example.
    setDefaultResultOrder("ipv4first");
    const snapshot=await collectInkQuotes();
    const review=reviewInkQuotes(snapshot);
    console.log(JSON.stringify({snapshot,review},(_,v)=>typeof v==="bigint"?String(v):v,2));
    if (["miner","motherlode","prize"].some(k=>!snapshot.legs[k].out)) process.exitCode=2;
  } catch (error) {
    console.error("No quote. "+error.message);
    process.exitCode=1;
  }
}
