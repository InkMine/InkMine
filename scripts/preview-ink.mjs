// Local, read-only review. Nothing in this module is imported by the public site.
import {readFileSync} from "node:fs";
import {createServer} from "node:http";
import {pathToFileURL} from "node:url";
import {inspect, rpc, readWithRetry} from "./check-ink.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const targets=["https://rpc-gel.inkonchain.com","https://rpc-qnd.inkonchain.com"];
const assets={
  USDC:["0x2D270e6886d130D724215A266106e6832161EAEd",6],
  HKT:["0xcf010BA185Fd6ee6027b141e2C32614D673f8258",18],
  QUOTRON:["0xfe858a0Dd13DB45Cc11E89902B44e139865e2012",18]
};
const routes={
  miningAndMotherlode:["USDC","HKT"],
  buyback:["USDC","HKT","GEM"],
  prizeVault:["USDC","ETH","QUOTRON"]
};
const matchRoutes=value=>Object.entries(routes).every(([name,path])=>
  JSON.stringify(value?.[name])===JSON.stringify(path));
const expect=(ok,message)=>{if(!ok) throw Error(message);};

export function verifyPreviewConfig(config) {
  expect(config.environment==="ink-mainnet" && config.chainId===57073 && config.enabled===false &&
    !config.mock && !config.allowLocalMiner && !config.ready && !config.deploymentFile &&
    !config.gameToken && !config.mine && !config.vault,"Expected disabled Ink mainnet configuration");
  expect(config.rpcUrl===targets[0] && config.rpcUrlSecondary===targets[1],"Unexpected Ink RPC");
  expect(matchRoutes(config.routes),"Unexpected purchase routes");
  for(const [symbol,[address]] of Object.entries(assets))
    expect(config[symbol.toLowerCase()]===address,"Unexpected "+symbol+" address");
}

// Fail closed. Confirm block identity and time on both providers after the
// single-provider preflight. Agreement on the block is not an independent price oracle.
export async function previewSnapshot({preflight=inspect,read=rpc,clock=Date.now}={}) {
  verifyPreviewConfig(net);
  const data=await preflight();
  expect(data.chainId===57073 && data.status==="BLOCKED" && data.mode==="read-only" &&
    data.policy?.pair==="GEM/HKT" && data.policy.quoteToken===net.hkt &&
    matchRoutes(data.policy.routes) && data.hookit?.pairs?.HKT===true,"Unexpected launch state");
  for(const [symbol,[address,decimals]] of Object.entries(assets)){
    const asset=data.tokens?.[symbol];
    expect(asset?.address===address && asset.decimals===decimals,"Asset mismatch for "+symbol);
  }
  const {block,blockHash,time,hktSpotUSDC,indicativeFromOneUSDC:quote}=data;
  const ms=Date.parse(time);
  expect(Number.isSafeInteger(block) && block>0 && /^0x[0-9a-f]{64}$/i.test(blockHash) &&
    BigInt(blockHash)>0n && Number.isSafeInteger(ms),"Invalid block");
  expect(Number.isFinite(hktSpotUSDC) && hktSpotUSDC>0 && quote?.GEM===null &&
    [quote.HKT,quote.viaETH,quote.QUOTRON].every(n=>typeof n==="string" &&
      /^\d{1,40}(?:\.\d{1,18})?$/.test(n) && Number(n)>0),"Unavailable or unverified market values");
  const tag="0x"+block.toString(16);
  await Promise.all(targets.map(async url=>{
    let reply;
    try { reply=await readWithRetry(read,url,[["eth_chainId"],["eth_getBlockByNumber",tag,false]]); }
    catch { throw Error(new URL(url).hostname+" could not confirm the snapshot block"); }
    const [chain,anchor]=reply;
    expect(BigInt(chain)===57073n && anchor?.hash===blockHash && Number(anchor.number)===block &&
      Number(anchor.timestamp)*1000===ms,"RPC block disagreement");
  }));
  const age=clock()-ms;
  expect(age>=-10_000 && age<=180_000,"Stale block or local clock");
  // Only these public values enter the renderer. Do not serialize config,
  // wallet addresses, RPC data, test deployments or a draft GEM valuation.
  return {
    status:"BLOCKED",mode:"read-only",chainId:57073,block,blockHash,time:new Date(ms).toISOString(),
    hktSpotUSDC,quotronForOneUSDC:quote.QUOTRON,gemSpotUSDC:null,prizeVaultBalance:null,
    gemStatus:"No verified GEM/HKT market",miningStatus:"No verified mine",routes,
    releaseChecks:[
      "Verify production GEM, pool key, mine and vault on Ink.",
      "Verify keeper quotes, prize funding, settlement and pause recovery.",
      "Build a separate production frontend with a verified deployment manifest and no test controls.",
      "Test wallet network checks, approvals, claims and recovery before authorizing a release."
    ]
  };
}

const approvedFiles=new Map([
  ["/styles.css","text/css"],["/preview-ink/preview.css","text/css"],
  ...["favicon","hkt-icon","quotron-icon","gem-icon"].map(n=>["/assets/"+n+".png","image/png"]),
  ["/assets/ink-logo-white.svg","image/svg+xml"],
  ...["spacegrotesk","ibmplexmono"].map(n=>["/assets/"+n+".woff2","font/woff2"])
]);
const icon=symbol=>'<img src="/assets/'+symbol+'-icon.png" width="32" height="32" alt="">';
const digits=n=>Number(n).toLocaleString("en-US",{maximumSignificantDigits:9});
function page(data) {
  const when=data ? new Date(data.time).toISOString().replace("T"," ").replace(".000Z"," UTC") : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>InkMine · Mainnet preview</title>
<link rel="icon" href="/assets/favicon.png">
<link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/preview-ink/preview.css"></head>
<body class="preview">
<header><div class="top"><div class="identity"><span class="brand"><img src="/assets/favicon.png" alt="">InkMine</span>
<span class="onInk"><img src="/assets/ink-logo-white.svg" alt="Ink"></span></div>
<span class="flag">Local preview · Read only</span></div></header>
<main>
<h1>Ink mainnet <span>57073</span></h1>
<p>Mining is closed. This review page cannot connect a wallet or submit transactions.</p>
${data ? `<section class="box"><h2>Market snapshot</h2>
<dl><div><dt>${icon("hkt")} HKT <small>Spot price</small></dt><dd>${digits(data.hktSpotUSDC)} USDC</dd></div>
<div><dt>${icon("quotron")} QUOTRON <small>Estimated output per 1 USDC</small></dt>
<dd>${digits(data.quotronForOneUSDC)} QUOTRON</dd></div>
<div><dt>${icon("gem")} GEM <small>Awaiting a verified GEM/HKT market</small></dt><dd>Unavailable</dd></div></dl>
<p>QUOTRON uses USDC → ETH → QUOTRON. The estimate combines two pool quotes. The vault balance is unavailable until deployment is verified.</p></section>
<section class="anchor"><h2>Block #${Number(data.block).toLocaleString("en-US")}</h2>
<time>${when}</time><code>${/^0x[0-9a-f]{64}$/i.test(data.blockHash)?data.blockHash:""}</code>
<p>Both RPCs agree on the block. Reload for a new snapshot.</p></section>` :
`<section class="box"><h2>Market data withheld</h2><p>Check the local preflight, chain ID, block time and both RPCs. Reload to retry.</p></section>`}
</main></body></html>`;
}

// This server has no filesystem router, script bundle, wallet bridge or RPC proxy.
export function servePreview(snapshot=previewSnapshot) {
  let pending;
  const server=createServer(async(req,res)=>{
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'none'; connect-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    res.setHeader("X-Content-Type-Options","nosniff");
    const send=(status,type,body)=>{res.writeHead(status,{"Content-Type":type});res.end(body);};
    if(req.headers.host!=="127.0.0.1:"+server.address()?.port) return send(403,"text/plain","Local preview only");
    if(!["GET","HEAD"].includes(req.method)) return send(405,"text/plain","Read only");
    if(approvedFiles.has(req.url)) {
      try {return send(200,approvedFiles.get(req.url),readFileSync(new URL("../frontend"+req.url,import.meta.url)));}
      catch { return send(404,"text/plain","Missing asset"); }
    }
    if(req.url!=="/") return send(404,"text/plain","Unknown preview page");
    try {
      pending??=snapshot().finally(()=>{pending=null;});
      send(200,"text/html; charset=utf-8",page(await pending));
    } catch {send(503,"text/html; charset=utf-8",page(null));}
  });
  return server.listen(0,"127.0.0.1");
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [flag,...extra]=process.argv.slice(2);
  try {
    expect(!extra.length && (flag===undefined || ["--serve","--strict"].includes(flag)),
      "Usage: node scripts/preview-ink.mjs [--serve | --strict]");
    verifyPreviewConfig(net);
    if(flag==="--serve") {
      const server=servePreview();
      server.on("listening",()=>console.log("Read-only Ink preview on http://127.0.0.1:"+server.address().port+"/"));
    } else {
      console.log(JSON.stringify(await previewSnapshot(),null,2));
      if(flag==="--strict") process.exitCode=2;
    }
  } catch(error) {
    console.error("Ink preview unavailable. "+error.message.slice(0,250));
    process.exitCode=1;
  }
}
