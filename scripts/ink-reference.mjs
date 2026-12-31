// Read-only candidate. Trust and approval come from the operator, never the response.
import {createHash,createPublicKey,randomBytes,verify} from "node:crypto";
import {readFileSync} from "node:fs";
import {isIP} from "node:net";
import {getAddress,ZeroAddress,ZeroHash,isHexString} from "ethers";
import {HKT_POOL} from "../frontend/ledger.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const ethPool="0x45a5aed4efc11ff55290b5504f357d6204f7027d14de4af56c1c23faecfb2583";
const prizePool="0x2edb48a4d01bf1cccd40410c6ed38efdc955bc8d8e8e73c535b7236611df4a5a";
const domain="InkMine/net-output/v1";
const prelaunchDomain="InkMine/net-output/prelaunch/v1";
export const prelaunchBudgets=Object.freeze({miner:240000n,motherlode:120000n,prize:5000000n,buyback:0n});
const contracts=["mine","adapter","vault","gem","autoMiner"];
const legs=["miner","motherlode","prize","buyback"];
const limit=1n<<127n;
const check=(ok,message)=>{if (!ok) throw Error(message);};
const positive=n=>Number.isSafeInteger(n) && n>0;
const exact=(obj,keys)=>obj && typeof obj==="object" && !Array.isArray(obj) &&
  Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k));

function address(value) {
  check(isHexString(value,20) && value!==ZeroAddress,"Invalid reference address");
  return getAddress(value);
}

function digest(value) {
  check(isHexString(value,32) && value!==ZeroHash,"Expected a nonzero hash");
  return value.toLowerCase();
}

function strictBase64(value,length) {
  check(typeof value==="string" && value.length===Math.ceil(length/3)*4,"Bad base64 size");
  const bytes=Buffer.from(value,"base64");
  check(bytes.length===length && bytes.toString("base64")===value,"Bad base64 encoding");
  return bytes;
}

// Use a field allowlist. Do not disclose local price observations, arbitrary
// caller fields, or operational data such as nonces and pending receipts.
function checkHead(s,now) {
  check(s?.chainId===57073 && net.chainId===57073,"Expected Ink mainnet");
  check(positive(s.block) && positive(s.timestamp) && positive(now) &&
    s.timestamp<=now+3 && now-s.timestamp<=20,"Invalid or stale snapshot");
}

function requestFor({snapshot:s,deployment:d},sourceId,challenge,now) {
  check(s?.mode==="observed" && d && (d.chainId===undefined || d.chainId===57073),
    "Expected an observed Ink deployment");
  checkHead(s,now);
  const deployment=Object.fromEntries([...contracts,"keeper"].map(k=>[k,address(d[k])]));
  check(new Set([...Object.values(deployment),net.usdc,net.hkt,net.quotron]).size===9 &&
    ["mine","adapter","keeper"].every(k=>address(s[k])===deployment[k]) &&
    address(s.tokens?.GEM)===deployment.gem && address(s.tokens.HKT)===net.hkt &&
    address(s.tokens.QUOTRON)===net.quotron,"Deployment or token mismatch");
  for (const field of ["autoMiner","vault"]) {
    if (s[field]!==undefined) check(address(s[field])===deployment[field],"Deployment mismatch");
  }
  deployment.hashes=Object.fromEntries(contracts.map(k=>[k,digest(d.hashes?.[k])]));
  if (d.market!=null) {
    const {launchId,poolId}=d.market;
    check(["string","bigint"].includes(typeof launchId) && /^[1-9]\d{0,77}$/.test(String(launchId)) &&
      BigInt(launchId)<(1n<<256n),"Invalid market ID");
    deployment.market={launchId:String(launchId),poolId:digest(poolId)};
  }
  return {domain,sourceId,challenge,chainId:57073,block:s.block,hash:digest(s.hash),
    timestamp:s.timestamp,deployment,orders:ordersFor(s,deployment)};
}

function prelaunchRequest(s,sourceId,challenge,now) {
  check(s?.mode==="prelaunch" && s.tokens?.GEM===null && s.tokens.HKT===net.hkt &&
    s.tokens.QUOTRON===net.quotron && legs.every(k=>s.amounts?.[k]===prelaunchBudgets[k]),
    "Expected fixed prelaunch samples");
  checkHead(s,now);
  return {domain:prelaunchDomain,sourceId,challenge,chainId:57073,block:s.block,hash:digest(s.hash),
    timestamp:s.timestamp,orders:ordersFor(s)};
}

function ordersFor(s,deployment) {
  check(exact(s.amounts,legs),"Invalid budget keys");
  const orders=[];
  for (const name of legs) {
    const input=s.amounts[name];
    check(typeof input==="bigint" && input>=0n && input<limit,"Invalid USDC budget");
    if (input===0n) continue;
    check(s.legs?.[name]?.input===input,"Local and reference amounts disagree");
    let path=[net.usdc,net.hkt], pools=[HKT_POOL];
    if (name==="buyback") {
      check(deployment?.market,"Missing verified GEM market");
      path.push(deployment.gem);
      pools.push(deployment.market.poolId);
    } else if (name==="prize") {
      path=[net.usdc,ZeroAddress,net.quotron];
      pools=[ethPool,prizePool];
    }
    orders.push({name,input:String(input),path,pools});
  }
  return orders;
}

function operatorPolicy(policy,prelaunch) {
  check(exact(policy,["endpoint","sourceId","publicKey","independenceReviewed"]) &&
    policy.independenceReviewed === !prelaunch && typeof policy.sourceId==="string" &&
    /^[a-z0-9][a-z0-9._-]{0,63}$/.test(policy.sourceId),
    prelaunch?"Expected a prelaunch operator":"Independent source approval required");
  const url=new URL(policy.endpoint);
  check(typeof policy.endpoint==="string" && url.protocol==="https:" &&
    !url.username && !url.password && !url.port && !url.search && !url.hash &&
    !isIP(url.hostname) && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname) &&
    !/\.(localhost|local|internal|home|arpa)$/.test(url.hostname),"Expected a pinned public HTTPS endpoint");
  const der=strictBase64(policy.publicKey,44);
  const key=createPublicKey({key:der,format:"der",type:"spki"});
  check(key.asymmetricKeyType==="ed25519" && key.export({format:"der",type:"spki"}).equals(der) &&
    !der.subarray(-32).equals(Buffer.alloc(32)),"Expected an Ed25519 public key");
  return {endpoint:url.href,key,sourceId:policy.sourceId};
}

async function fetchEnvelope(endpoint,payload,fetchImpl) {
  const url=new URL(endpoint);
  url.searchParams.set("request",payload.toString("base64url"));
  const response=await fetchImpl(url.href,{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",
    headers:{accept:"application/json"},signal:AbortSignal.timeout(4500)});
  const max=8192;
  check(response.status===200 && !response.redirected && (!response.url || response.url===url.href) &&
    /^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type")) &&
    Number(response.headers.get("content-length")??0)<=max,"Invalid HTTPS reference response");
  const chunks=[];
  let total=0;
  for await(const chunk of response.body) {
    total+=chunk.length;
    check(total<=max,"Reference too large");
    chunks.push(chunk);
  }
  const bytes=Buffer.concat(chunks);
  const envelope=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  // Enforce one compact encoding. Reject duplicated fields and ambiguous numbers.
  check(exact(envelope,["quote","signature"]) && bytes.equals(Buffer.from(JSON.stringify(envelope))),
    "Expected a compact signed envelope");
  return envelope;
}

function authenticate({quote,signature},request,payload,key,now) {
  check(exact(quote,["requestHash","observedAt","validUntil","outputs"]) &&
    quote.requestHash===createHash("sha256").update(payload).digest("hex"),"Wrong request or replayed reference");
  const signed=Buffer.from(request.domain+"\n"+JSON.stringify(quote));
  check(verify(null,signed,key,strictBase64(signature,64)),"Invalid reference signature");
  const {observedAt,validUntil,outputs}=quote;
  check(positive(observedAt) && positive(validUntil) && observedAt<=now && now-observedAt<=30 &&
    observedAt>=request.timestamp-3 && validUntil<=observedAt+60 &&
    validUntil>now+5,"Expired or invalid reference time");
  check(Array.isArray(outputs) && outputs.length===request.orders.length,"Incomplete reference");
  const result={};
  for (const [i,order] of request.orders.entries()) {
    const row=outputs[i];
    check(exact(row,["name","out"]) && row.name===order.name && typeof row.out==="string" &&
      /^[1-9]\d{0,38}$/.test(row.out) && BigInt(row.out)<limit,"Invalid order or reference amount");
    // Diagnostic values must never satisfy reviewInkQuotes' reference type.
    result[order.name]=request.domain===prelaunchDomain ? row.out : Object.freeze({
      token:order.path.at(-1),input:BigInt(order.input),out:BigInt(row.out),chainId:57073,
      observedAt,validUntil,authenticated:true,independent:true
    });
  }
  if (request.domain===prelaunchDomain)
    return Object.freeze({observedAt,validUntil,outputs:Object.freeze(result)});
  return Object.freeze(result);
}

function client(policy,{now=()=>Math.floor(Date.now()/1000),fetchImpl=globalThis.fetch}={},build) {
  const {endpoint,key,sourceId}=operatorPolicy(policy,build===prelaunchRequest);
  return async context=>{
    const challenge=randomBytes(32).toString("base64url");
    const request=build(context,sourceId,challenge,now());
    if (!request.orders.length) return Object.freeze({});
    const payload=Buffer.from(JSON.stringify(request));
    const envelope=await fetchEnvelope(endpoint,payload,fetchImpl);
    const at=now();
    check(JSON.stringify(build(context,sourceId,challenge,at))===payload.toString("utf8"),
      "Reference context changed in flight");
    return authenticate(envelope,request,payload,key,at);
  };
}

// Authenticity follows from verification against the pinned key. Independence
// is the operator's explicit, separately reviewed policy.
export function createInkReferenceClient(policy,options) {
  return client(policy,options,requestFor);
}

// A separate domain and output format for connectivity checks before launch.
export function createInkPrelaunchProbe(policy,options) {
  return client(policy,options,prelaunchRequest);
}
