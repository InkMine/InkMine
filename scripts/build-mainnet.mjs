// Run with --input <public Keeper deployment.json>. No signer, secret config,
// RPC override or route from a development site into the production build.
import {setDefaultResultOrder} from "node:dns";
import {createHash} from "node:crypto";
import {lstatSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,copyFileSync} from "node:fs";
import {fileURLToPath,pathToFileURL} from "node:url";
import {createRequire} from "node:module";
import {join} from "node:path";
import {getAddress,keccak256,parseEther,Interface} from "ethers";
import {openInkReadView,checkGemPool} from "./ink-quotes.mjs";
import {publicDeployment} from "./ink-upkeep.mjs";
import {stageMetadata} from "./gem-review.mjs";
import {buildEmailWallet} from "../web-auth/build.mjs";
import {RELEASE as reloadRelease} from "../frontend/reload/release.mjs";
import {checkReloadSite,checkReloadReceipt,withReloadClient} from "./reload-site.mjs";

const {build} = createRequire(new URL("../web-auth/build.mjs",import.meta.url))("esbuild");
const root=fileURLToPath(new URL("../",import.meta.url));
const src=join(root,"frontend");
const read=name=>readFileSync(join(src,name),"utf8").replaceAll("\r\n","\n");
const net=JSON.parse(readFileSync(join(root,"config/networks.json"))).inkMainnet;
const check=(ok,reason)=>{if (!ok) throw Error(reason);};
const production={
  mine:"0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38",
  vault:"0xd9A4A99ABa6664d71405F893764F678ec297064E",
  adapter:"0x683848727b6CF60adEbF4cf61A4C1E2d4593B569",
  keeper:"0xD7F59904C285779A272C10d4557ED3ed74F8599b",
  gem:"0x950001ef0f9CaCD550BE41016f6cD65b26b7C8C8"
};
// Exact runtimes from the reviewed Ink fork rehearsal. BurnPool embeds its
// deployment timestamp and is validated via the mine binding and asset getters.
const reviewedHashes={
  mine:"0x931ddd8dcd94981b0fe797d1bc3a738db694f5b7fafde0f880b8f2fbcd202786",
  adapter:"0xf45331e460c2ebee8b7b92d474f995d0a83319ad0c166cd00c9b3a6e6892a900",
  vault:"0x9b8dde812e1a77b54ade24c1769bbcfcb104c1d34f4ea5e565aab2a98b8c8b4f",
  autoMiner:"0x1b9f403fef186f90e20dcc0dd288fad7d76e6bc03ec2c0e13e785e3c10b7605a",
  gem:"0x902cf2eba7c913125e2330e8de304e8f0b4d348f4ca795a33c176dff1d3ce8d5"
};
const admin="0xc91c538cbB71C6E1C63361F816F9Ccdb4fD5dD9c";
const dev="0x4B390e80e8863A14b44EAB4B365588f1e4A1d2D4";
const expectedBurnPool="0x3F13837912ba3cd885aD099C3919ad286fe3Dc49";
const expectedVerifier="0x4AE1eF407956C928f21484FCC29E4867130BD194";
const poolId="0xd083fabc5374a84d4cbb7f9711c160e4e7f3a6d7e6416111944ef97d8d30bc10";

// Keep the public RPC request count low. Both nodes execute the same single
// Multicall3 at the pinned block and any failed getter fails the entire check.
async function siteCalls(view,items) {
  const group=items.map(([target,signature,...args])=>{
    const abi=new Interface(["function "+signature]),fn=abi.fragments[0];
    return {abi,fn,call:[target,false,abi.encodeFunctionData(fn,args)]};
  });
  const [[rows]]=await view.calls([["0xcA11bde05977b3631167028862bE2a173976CA11",
    "aggregate3((address,bool,bytes)[]) payable returns((bool,bytes)[])",group.map(x=>x.call)]]);
  check(rows.length===group.length && rows.every(row=>row[0]),"Incomplete site verification");
  return group.map(({abi,fn},i)=>abi.decodeFunctionResult(fn,rows[i][1]));
}

export async function verifiedSite(input, options) {
  const d=publicDeployment(input);
  check(net.chainId===57073 && net.rpcUrl==="https://rpc-gel.inkonchain.com" &&
    net.rpcUrlSecondary==="https://ink-rpc.publicnode.com" &&
    Object.entries(production).every(([k,v])=>d[k]===v) &&
    Object.entries(reviewedHashes).every(([k,v])=>d.hashes[k]===v) &&
    d.market?.launchId===8n && d.market.poolId===poolId,"Unexpected InkMine deployment");
  await checkReloadReceipt();
  const view=await openInkReadView(options);
  const wiring=[
    [d.mine,"owner",admin],[d.mine,"protocolFeeRecipient",dev],[d.mine,"keeper",d.keeper],
    [d.mine,"gameToken",d.gem],[d.mine,"usdc",net.usdc],[d.mine,"hkt",net.hkt],[d.mine,"quotron",net.quotron],
    [d.mine,"autoMiner",d.autoMiner],[d.mine,"prizeVault",d.vault],[d.mine,"swapAdapter",d.adapter],
    [d.autoMiner,"mine",d.mine],[d.autoMiner,"usdc",net.usdc],[d.adapter,"mine",d.mine],
    [d.adapter,"gem",d.gem],[d.adapter,"quote",net.hkt],[d.vault,"mine",d.mine],[d.vault,"quotron",net.quotron]
  ];
  const [,[ [key],[unlock,withdrawn],[pool],[released],[balance],[creator],[minimum],[burnPool],[verifier],
    [owner],[gem],[usd],[sink],[paused],[retired],[blocks],[timeout],[pending],[decimals],[purchasesPaused],...bindings]]=await Promise.all([
    view.code(Object.fromEntries(Object.entries(reviewedHashes).map(([k,v])=>[d[k],v]))),
    siteCalls(view,[
      [net.openFactory,"poolKeyOfMarket(uint256,uint256) view returns((address,address,uint24,int24,address))",8n,0n],
      [net.openFactory,"openLockOf(uint256) view returns(uint64,bool)",8n],
      [d.mine,"rewardPool() view returns(uint256)"],[d.mine,"gemReleased() view returns(uint256)"],
      [d.gem,"balanceOf(address) view returns(uint256)",d.mine],[d.gem,"creator() view returns(address)"],
      [d.mine,"minDeployPerTile() view returns(uint256)"],[d.mine,"burnPool() view returns(address)"],
      [d.mine,"verifier() view returns(address)"],
      ...["mine","gameToken","usdc","useBurnSink"].map(name=>[expectedBurnPool,name+"() view returns("+(name==="useBurnSink"?"bool":"address")+")"]),
      [d.mine,"paused() view returns(bool)"],[d.mine,"retired() view returns(bool)"],
      [d.mine,"roundBlocks() view returns(uint256)"],[d.mine,"revealTimeout() view returns(uint256)"],
      [d.mine,"adapterReadyAt() view returns(uint256)"],[d.gem,"decimals() view returns(uint8)"],
      [d.mine,"purchasesPaused() view returns(bool)"],
      ...wiring.map(([to,method])=>[to,method+"() view returns(address)"])
    ])
  ]);
  check(!checkGemPool(key,d.gem,poolId) && !unlock && !withdrawn,"Wrong GEM/HKT launch or lock");
  check(wiring.every(([, ,expected],i)=>bindings[i][0]===getAddress(expected)),"Unexpected mainnet contract bindings");
  check(!retired && !pending && blocks===60n && timeout===256n && decimals===18n &&
    creator===dev && minimum===10000n && pool+released===parseEther("90000") &&
    balance>=pool && verifier===expectedVerifier && burnPool===expectedBurnPool,"Unverified roles, funding or configuration");
  check(owner===d.mine && gem===d.gem && usd===getAddress(net.usdc) && !sink,"Unexpected burn pool");
  await checkReloadSite(view,d,net);
  await view.confirm();
  return {environment:"ink-mainnet",chainName:"Ink",chainId:57073,ready:true,version:5,
    rpcUrl:net.rpcUrl,secondary:net.rpcUrlSecondary,explorer:net.explorer,blockTimeSeconds:1,
    allowLocalMiner:false,mock:false,useBurnSink:false,randomness:"drand-quicknet",
    mine:d.mine,mineHash:d.hashes.mine,admin,keeper:d.keeper,autoMiner:d.autoMiner,vault:d.vault,swap:d.adapter,
    gameToken:d.gem,hkt:getAddress(net.hkt),usdc:usd,quotron:getAddress(net.quotron),burnPool,verifier,poolId,
    minimum:minimum.toString(),verifiedAt:view.head.block,pausedAtVerification:paused,purchasesPausedAtVerification:purchasesPaused};
}

function section(text,start,end,replace="") {
  const a=text.indexOf(start),b=text.indexOf(end,a+start.length);
  check(a>=0 && b>a && text.lastIndexOf(start)===a,"Review production template near "+start);
  return text.slice(0,a)+replace+text.slice(b);
}

export function mainnetHtml(script) {
  let html=read("index.html");
  html=html.replace(/<div id="archiveNote"[^>]*>.*?<\/div>/,
    '<aside id="purchaseNote" role="status"><b id="purchaseStatus">Checking purchase status</b> '+
    '<span id="purchaseDetail">HKT rewards, GEM buybacks and QUOTRON purchases may be paused.</span> '+
    'Mining and USDC claims are separate. <a href="#about/fees">Details ↗</a></aside>')
    .replace('</head>','<style>#purchaseNote{margin:0 0 16px;padding:12px 16px;border:1px solid #6f522f;border-radius:14px;'+
      'background:#2b2118;color:#f3dab9;font-size:14px;line-height:1.55}#purchaseNote b{display:inline-block;margin-right:8px;color:#ffc574}'+
      '#purchaseNote a{color:#ffe4bf;text-decoration:underline;white-space:nowrap}</style></head>');
  html=section(html,'<span id="archives"','<a href="#about" class="guideLink">','<button id="maintenance" hidden>Pause</button>');
  html=section(html,'<dialog id="resetDialog"','<p id="toast"');
  html=section(html,'<span class="histogram"','<div class="arena">',
    '<span class="histogram" aria-hidden="true">'+[40,23,14,9,6,4].map(h=>'<i style="height:'+h+'px"></i>').join("")+'</span></a>\n');
  html=section(html,'<p>Connect a wallet on Ink Sepolia.','<ol><li>Select one or more tiles.',
    '<p><b>Ink mainnet · Real assets</b> Connect a wallet with ETH for gas and USDC for entries. The minimum is 0.01 USDC per tile. Even a winning tile returns less USDC than you deployed. Tokens can lose value and may be difficult to sell.</p>'+
    '<p>Check the <a href="'+net.explorer+'/address/'+production.mine+'" target="_blank" rel="noopener">mine contract ↗</a> and <a href="'+net.explorer+'/token/'+production.gem+'" target="_blank" rel="noopener">GEM token ↗</a> before approving.</p>'+
    '<p><a href="https://x.com/MineOnInk" target="_blank" rel="noopener">@MineOnInk ↗</a> &nbsp; <a href="https://github.com/InkMine/InkMine" target="_blank" rel="noopener">GitHub ↗</a></p>\n');
  html=section(html,"These splits apply from V4","Fee rounding is calculated",
    "The GEM buyback goes through HKT. QUOTRON purchases go through ETH. Initial purchase thresholds are 50 USDC or 30 settled rounds for GEM and 5 USDC or 10 settled rounds for QUOTRON. The owner can adjust these settings. Quotes and liquidity can delay execution. "+
    '</p><div class="example"><b>When purchases are paused</b><p>The mine retains USDC budgets for HKT rewards, Motherlode HKT, GEM buybacks and QUOTRON. Purchases require valid onchain quotes and price protection. There is no guaranteed execution time or exchange rate. Pending budgets are not claimable tokens. Mining, USDC claims and the Stake and Burn pools operate separately.</p></div><p>');
  html=section(html,'<article id="help-emission">','<article id="help-refining">',read("mainnet-emission.html"));
  html=section(html,'<p><b>Live V5</b>',"<p><b>Refine APR</b>",
    '<p>The 10% fee applies only to Unrefined GEM. You pay 1 GEM and receive 9 unrefined plus all 2 refined, for 11 GEM in your wallet.</p></div>'+
    '<p>Other pending GEM holders share the fee in proportion to their shares. If none remain, the fee goes to the protocol fee recipient.</p>\n');
  html=html.replace(/<button [^>]*id="faucet"[^>]*>.*?<\/button>/,"")
    .replace(/ After a test reset[^<]+/,"").replace(/ Positions stay in their original season\.[^<]+/,"")
    .replace(/ Older seasons use[^<]+/,"").replace("Keep test ETH","Keep ETH")
    .replace("current test USDC","current estimated USDC").replace("Test quotes are simulated.","Charts use the current spot estimate for GEM, even for past intervals. Only activity from this mine counts. Spot estimates exclude fees and price impact.")
    .replace(" in this season","").replace("V5 charges 10% on the combined GEM balance.","Only Unrefined GEM pays a 10% fee.")
    .replace("V5 Power","Power").replace("Test assets only","Real assets")
    .replaceAll("test USDC","USDC est.").replace("Test USDC","USDC · Ink")
    .replace('<span id="gemQuote">','<a id="gemQuote" href="https://dexscreener.com/ink/'+poolId+'" target="_blank" rel="noopener">')
    .replace('USDC · Ink</small></span>','USDC · Ink</small></a>')
    .replace('id="emailNotices" hidden','id="emailNotices"')
    .replaceAll("./app.js?v=10","./"+script);
  check(!/Sepolia|\btest\b|faucet|resetSeason|resetDialog|\.\/app\.js|V5 charges|900,000/i.test(html),"Legacy site controls or copy still present");
  if(reloadRelease)html=html.replace("</head>","<style>"+read("reload/reload.css")+"</style></head>")
    .replace("<h3>AutoMiner</h3>","<h3>AutoMiner</h3><p><b>Auto-reload</b> creates a separate miner with its own Power, streak and rewards. Choose your tiles, USDC per tile and a limit of 1–1,000 entries. The first entry runs immediately. Later entries reuse this miner’s settled USDC and balance. Only manual deposits can debit your wallet. A prepaid plan continues separately until stopped.</p><p>If funds fall short, the miner skips that window. Top up to continue. Pause keeps the plan. Stop returns available USDC and cancels future entries. Use Withdraw for refunds credited later. You can run a due entry yourself if the Keeper misses it.</p>");
  return html;
}

export async function mainnetBrowser(d,abi) {
  // Replace entire development-only sections. Untrusted config globals, local
  // signing fixtures and the Sepolia registry are excluded from this bundle.
  let app=read("app.js").replace("const MAINNET = null;",
    'import {loadDeployment,chooseSeason,assertPlayableDeployment,checkRuntime,guardedWallet,mineABI} from "./mainnet.mjs";');
  app=section(app,"async function loadDeployment()","let publicRPC,");
  app=section(app,"async function chooseSeason(d)","function calibrate(");
  app=section(app,"async function loadRuntimeConfig()","async function connectInjected(");
  app=section(app,'  "function faucet()",','];\nconst GEM_ABI');
  app=section(app,'  if (!deployment.mine || deployment.ready === false) deployment =','    deployment = await chooseSeason(deployment);');
  app=app.replaceAll('await (await fetch("./abi/InkGridMine.json?v=7")).json()','mineABI')
    .replace('MAINNET?.secondary ?? "https://rpc-qnd-sepolia.inkonchain.com"','d.secondary').replaceAll('MAINNET.minimum','"10000"')
    .replaceAll('MAINNET.poolId',JSON.stringify(poolId))
    .replaceAll('deployment.chainName || "Ink Sepolia"','deployment.chainName')
    .replace(',"resetDialog"','').replace(', faucet: !used','');
  if(reloadRelease)app=withReloadClient(app);
  const {outputFiles:[output]}=await build({
    absWorkingDir:src,stdin:{contents:app,sourcefile:"app.js",resolveDir:src},
    define:{MAINNET:"true",INK_PUBLIC_DEPLOYMENT:JSON.stringify(d),INK_PUBLIC_ABI:JSON.stringify(abi)},
    write:false,format:"esm",platform:"browser",target:"es2022",bundle:true,minifySyntax:true,
    plugins:[{name:"mainnet-login",setup(b){
      b.onLoad({filter:/[\\/]wallet\.mjs$/},()=>({contents:read("wallet.mjs")
        .replace('(deployment?.environment === "ink-sepolia" && deployment.chainId === 763373) ||','')
        .replace('import("./privy.js")','import("./ink-privy.js")'),resolveDir:src}));
      b.onResolve({filter:/^\.\/ink-privy\.js$/},()=>({path:"./ink-privy.js",external:true}));
    }}]
  });
  check(output.text.includes(d.mineHash) && output.text.includes("ink-privy.js") &&
    !/anvil-local|connectLocal|INKMINE_CONFIG|deployments\/|InkGridMine\.json|tokensPerUsdc|resetSeason|faucet|Test assets only|sepolia|763373/i.test(output.text),
    "Mainnet bundle isolation failed");
  return output.text;
}

const files=["styles.css","rates.css","stake.css","explore.css","v5.css","vendor/ethers.umd.min.js",
  ...["eth-icon.png","favicon.png","gem-icon.png","hkt-icon.png","ibmplexmono-OFL.txt","ibmplexmono.woff2",
    "ink-avatar-purple.svg","ink-logo-white.svg","inkmine-icon.png","power.svg","quotron-icon.png",
    "spacegrotesk-OFL.txt","spacegrotesk.woff2","usdc-icon.png","usdc.svg"].map(n=>"assets/"+n)];

async function stage(input) {
  const d=await verifiedSite(input);
  const artifact=JSON.parse(readFileSync(join(root,"out/InkMainnetMine.sol/InkMainnetMine.json")));
  check(keccak256(artifact.bytecode.object)==="0x768444a1e76872a15342c3f65f7ebd660b3d8a527b0639d60ff38d509248fd5e","Rebuild the reviewed contracts");
  const js=await mainnetBrowser(d,artifact.abi);
  const script="ink-"+createHash("sha256").update(js).digest("hex").slice(0,16)+".js";
  const html=mainnetHtml(script);
  const dir=mkdtempSync(join(root,"out/mainnet-site-"));
  for(const folder of ["assets","vendor"]) mkdirSync(join(dir,folder));
  for(const file of files) {
    check(lstatSync(join(src,file)).isFile(),"Expected regular public asset");
    copyFileSync(join(src,file),join(dir,file));
  }
  stageMetadata(join(dir,"assets"));
  await buildEmailWallet(join(dir,"ink-privy.js"),{mainnet:true});
  writeFileSync(join(dir,script),js);
  const sources=[html,js,...files.filter(name=>name.endsWith(".css")).map(read)];
  for (const source of sources) {
    for(const [,file] of source.matchAll(/(?:src=|href=|url\(|import\()["']\.\/([\w./-]+\.[a-z0-9]+)(?:[?#][^"']*)?["']/gi)) {
      check(!file.includes("..") && lstatSync(join(dir,file)).isFile(),"Missing public asset "+file);
    }
  }
  writeFileSync(join(dir,"index.html"),html);
  console.log(JSON.stringify({dir,script,chainId:d.chainId,mine:d.mine,block:d.verifiedAt,paused:d.pausedAtVerification}));
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  setDefaultResultOrder("ipv4first");
  const [, ,flag,input]=process.argv;
  check(process.argv.length===4 && flag==="--input" && /\.json$/i.test(input),"Expected --input <public deployment.json>");
  const stat=lstatSync(input);
  check(stat.isFile() && stat.size<=16384,"Expected a small public manifest");
  await stage(JSON.parse(readFileSync(input,"utf8").replace(/^\uFEFF/,"")));
}
