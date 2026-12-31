import {stageMetadata} from "./gem-review.mjs";
// Standalone informational site. No RPC, wallet, signing, deployment or publishing.
import {readFileSync,copyFileSync,mkdirSync,mkdtempSync,writeFileSync,lstatSync} from "node:fs";
import {fileURLToPath,pathToFileURL} from "node:url";
import {join,extname,basename} from "node:path";
import {AbiCoder,getAddress,isHexString,keccak256} from "ethers";

const root=fileURLToPath(new URL("../",import.meta.url));
const net=JSON.parse(readFileSync(join(root,"config/networks.json"),"utf8")).inkMainnet;
const hkt="0xcf010BA185Fd6ee6027b141e2C32614D673f8258";
const openHook="0x8C7bcD647CC0A0fC98bee8574D602Be5BC9b7fFf";
const explorer="https://explorer.inkonchain.com";
const files=["favicon.png","gem-icon.png","hkt-icon.png","ink-logo-white.svg",
  "ibmplexmono.woff2","spacegrotesk.woff2","ibmplexmono-OFL.txt","spacegrotesk-OFL.txt"];
const check=(ok,message)=>{if(!ok) throw Error(message);};
const fields=(object,keys)=>check(object && Object.getPrototypeOf(object)===Object.prototype &&
  Object.keys(object).length===keys.length && keys.every(k=>Object.hasOwn(object,k)),"Unexpected public record fields");
function address(value) {
  check(typeof value==="string" && /^0x[0-9a-fA-F]{40}$/.test(value),"Invalid address");
  try {return getAddress(value);} catch {throw Error("Address checksum mismatch");}
}
function requireWaitingStage(){
  check(net.enabled===false && net.environment==="ink-mainnet" && net.chainId===57073 &&
    net.hkt===hkt && net.openHook===openHook && net.explorer===explorer,"Expected disabled Ink mainnet configuration");
}

// This offline check validates consistency only. Confirm launch logs and mining status independently.
export function validateWaiting(input,now=Date.now()) {
  requireWaitingStage();
  fields(input,["chainId","gem","pool","launchTx","blockNumber","reviewedAt","reviewed","miningOpen"]);
  const {chainId,pool,launchTx,blockNumber,reviewedAt,reviewed,miningOpen}=input;
  check(chainId===57073 && reviewed===true && miningOpen===false,"Only reviewed, mining-closed Ink records are supported");
  check(Number.isSafeInteger(blockNumber) && blockNumber>0,"Missing launch block");
  check(typeof reviewedAt==="string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(reviewedAt) &&
    Date.parse(reviewedAt)>0 && Date.parse(reviewedAt)<=now &&
    new Date(reviewedAt).toISOString()===reviewedAt.replace(/(T\d\d:\d\d:\d\d)Z$/,"$1.000Z"),"Invalid UTC review time");
  const gem=address(input.gem);
  const blocked=[hkt,openHook,net.usdc,net.usdt0,net.quotron,net.stablePool,net.openFactory,net.launchpads,
    "0x3fdd1b1592c50d998a19d881195efe795c631ecb"].map(address);
  check(!blocked.includes(gem) && BigInt(gem)>65535n && !/^0x(.)\1{39}$/i.test(gem),"Expected a distinct issued GEM");
  fields(pool,["currency0","currency1","fee","tickSpacing","hooks","id"]);
  const [currency0,currency1,hooks]=[pool.currency0,pool.currency1,pool.hooks].map(address);
  const {fee,tickSpacing}=pool;
  check(BigInt(currency0)<BigInt(currency1) && [currency0,currency1].includes(gem) &&
    [currency0,currency1].includes(hkt) && hooks===openHook,"Expected sorted GEM/HKT Open pool");
  check(Number.isSafeInteger(fee) && ((fee>=0 && fee<=1000000)||fee===0x800000) &&
    Number.isSafeInteger(tickSpacing) && tickSpacing>=1 && tickSpacing<=32767,"Invalid pool parameters");
  const id=keccak256(AbiCoder.defaultAbiCoder().encode(["address","address","uint24","int24","address"],
    [currency0,currency1,fee,tickSpacing,hooks]));
  check(isHexString(pool.id,32) && pool.id.toLowerCase()===id,"Pool ID mismatch");
  check(isHexString(launchTx,32) && BigInt(launchTx)>0n && !/^0x(.)\1{63}$/i.test(launchTx) &&
    launchTx.toLowerCase()!==id,"Invalid launch transaction hash");
  return {chainId,gem,pool:{currency0,currency1,fee,tickSpacing,hooks,id},launchTx:launchTx.toLowerCase(),
    blockNumber,reviewedAt,reviewed,miningOpen};
}

function render(record) {
  const link=(route,label)=>'<a href="'+explorer+route+'" target="_blank" rel="noopener noreferrer">'+label+' <span aria-hidden="true">↗</span></a>';
  const row=(title,value,action="")=>'<div class="row"><dt>'+title+'</dt><dd><code>'+(value||"Pending review")+'</code>'+action+'</dd></div>';
  const template=readFileSync(join(root,"frontend/waiting/index.html"),"utf8");
  const values={
    title:record?"GEM issued · Mining closed":"Offline preview · No launch confirmed",
    status:record?"GEM issued":"Offline preview",
    heading:record?"GEM is on Ink.":"GEM on Ink",
    intro:record?"The token has been issued. Mining will open separately. No opening date has been set.":
      "This is an offline layout preview. No token launch or mining date is confirmed here.",
    label:record?"Official launch record":"Sample layout · No launch record",
    details:row("GEM contract",record?.gem,record?link("/address/"+record.gem,"View GEM"):"")+
      row("HKT contract",hkt,record?link("/address/"+hkt,"View HKT"):"")+
      row("Pool ID",record?.pool.id)+row("Launch transaction",record?.launchTx,
        record?link("/tx/"+record.launchTx,"View receipt"):""),
    timing:record?'Issued in '+link("/block/"+record.blockNumber,"block "+record.blockNumber.toLocaleString("en-US"))+
      ' · Reviewed <time datetime="'+record.reviewedAt+'">'+record.reviewedAt.slice(0,19).replace("T"," ")+' UTC</time>':
      "No GEM contract, pool ID or transaction has been supplied."
  };
  return template.replace(/{{(\w+)}}/g,(_,key)=>{check(Object.hasOwn(values,key),"Unknown field");return values[key];});
}

export function waitingPage(input) {
  requireWaitingStage();
  return render(input===null?null:validateWaiting(input));
}

function loadRecord(file){
  check(extname(file)===".json" && !basename(file).startsWith("."),"Expected a public .json record");
  const info=lstatSync(file);
  check(info.isFile() && info.size<=8192,"Expected a small public file");
  return parseWaitingRecord(readFileSync(file,"utf8"));
}

export function parseWaitingRecord(text){
  try {
    const raw=text.replace(/^\uFEFF/,"");
    // All valid string fields are plain ASCII identifiers or timestamps. Reject
    // duplicate keys and escaped field names before reading any record values.
    const keys=[...raw.matchAll(/"([^"]+)"\s*:/g)].map(m=>m[1]);
    if(raw.includes("\\") || new Set(keys).size!==keys.length) throw Error();
    const result=JSON.parse(raw);
    if(!result) throw Error();
    return result;
  }catch{throw Error("Invalid public JSON record");}
}

export function buildWaiting(args) {
  const demo=args.length===1 && args[0]==="--demo";
  check(demo || (args.length===2 && args[0]==="--input" && args[1].length>0),
    "Usage: node scripts/build-waiting.mjs --demo | --input <reviewed-launch.json>");
  const html=waitingPage(demo?null:loadRecord(args[1]));
  const out=join(root,"out");
  mkdirSync(out,{recursive:true});
  check(lstatSync(out).isDirectory(),"Expected a local output directory");
  const folder=mkdtempSync(join(out,demo?"waiting-demo-":"waiting-review-"));
  mkdirSync(join(folder,"assets"));
  stageMetadata(join(folder,"assets"));
  for(const name of files)copyFileSync(join(root,"frontend/assets",name),join(folder,"assets",name));
  copyFileSync(join(root,"frontend/waiting/waiting.css"),join(folder,"waiting.css"));
  writeFileSync(join(folder,"index.html"),html);
  return {mode:demo?"OFFLINE DEMO":"REVIEW ONLY",miningOpen:false,published:false,folder,
    preview:pathToFileURL(join(folder,"index.html")).href};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(buildWaiting(process.argv.slice(2)),null,2));}
  catch(error){console.error(error.code?"Waiting build failed. Check input and asset files.":error.message);process.exitCode=1;}
}
