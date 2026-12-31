import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import * as E from "ethers";
import {mainnetBrowser,mainnetHtml,verifiedSite} from "../scripts/build-mainnet.mjs";
import {connectEmbedded} from "../web-auth/session.mjs";
import {withReloadClient} from "../scripts/reload-site.mjs";
import {RELEASE} from "../frontend/reload/release.mjs";

const address=n=>E.getAddress("0x"+String(n).repeat(40));
const code="0x6001",account=address(9);
const d={environment:"ink-mainnet",ready:true,allowLocalMiner:false,useBurnSink:false,mock:false,
  chainId:57073,mine:address(1),usdc:address(2),gameToken:address(3),admin:address(4),
  burnPool:address(5),autoMiner:address(6),mineHash:E.keccak256(code)};

test("an unpinned miner never reaches the site and connection changes detach the future miner",async()=>{
  const js=await mainnetBrowser(d,[]);
  if(RELEASE===null)assert.doesNotMatch(js,/Auto-reload|attachReload|reloadController|ReloadMinerFactory/);
  const source=readFileSync(new URL("../frontend/app.js",import.meta.url),"utf8").replaceAll("\r\n","\n");
  const wired=withReloadClient(source);
  assert.match(wired,/detachReload\(\);\s+chain=next;\s+reloadProvider=choice.provider/);
  assert.match(wired,/function resetSession\(\) \{\s+detachReload\(\)/);
  assert.match(wired,/connectionVersion\+\+;\s+state = null;\s+if\(reloadProvider\)attachReload/);
  assert.throws(()=>withReloadClient(source.replace("chain=next;","chain=null;")),/Review Auto-reload/);
  const {transform}=await import("esbuild");
  await transform(wired,{format:"esm",target:"es2022"});
});

test("mainnet build refuses test or unreviewed inputs before contacting RPCs",async()=>{
  const hash=d.mineHash, manifest={chainId:57073,keeper:address(7),mine:d.mine,vault:address(8),
    autoMiner:d.autoMiner,gem:d.gameToken,adapter:address(4),hashes:{mine:hash,gem:hash,adapter:hash,vault:hash,autoMiner:hash}};
  let reads=0;
  for (const input of [manifest,{...manifest,chainId:763373},{...manifest,privateKey:"forbidden"}]) {
    await assert.rejects(verifiedSite(input,{read:()=>{reads++;}}),/manifest|Unexpected InkMine/);
  }
  assert.equal(reads,0);
});

test("production keeps game controls, disclosures and dynamic pricing without dev routes",async()=>{
  const html=mainnetHtml("application.js");
  assert.doesNotMatch(html,/sepolia|faucet|test assets|resetSeason|resetDialog|V5 (charges|Power)|900,000|\barchives\b/i);
  for (const id of ["toast","purchaseNote","purchaseStatus","purchaseDetail","maintNote","connectBtn",
    "accountLine","maintenance","gemQuote","walletDialog","stakeApr","burnApr","refineApr"])
    assert.equal(html.split('id="'+id+'"').length,2,"Expected exactly one "+id);
  for (const content of ["100,000","90,000","10,000","0.0375 GEM","15,000","10% fee applies only",
    "valid onchain quotes","Mining and USDC claims are separate","50 USDC or 30","5 USDC or 10",
    "5% trading fee","0.01 USDC","application.js"]) assert.ok(html.includes(content),content);
  const js=await mainnetBrowser(d,[]);
  for(const needle of ["getSlot0","purchasesPaused","ink-privy.js","0xd083fabc","57073","Ink mainnet"])
    assert.ok(js.includes(needle),needle);
  assert.doesNotMatch(js,/763373|sepolia|tokensPerUsdc|config\.json|faucet|deployments\/|ANVIL_KEY|registryABI|InkGridMine\.json/i);
});

test("embedded mainnet wallet refuses stale chain or wrong account", async()=>{
  let chain="0xdef1",user=account;
  const provider={request:({method})=>method==="eth_chainId"?chain:[user]};
  const wallet={address:account,switchChain:async id=>assert.equal(id,57073),getEthereumProvider:async()=>provider};
  assert.deepEqual(await connectEmbedded(wallet,57073),{address:account,provider});
  chain="0x1";
  await assert.rejects(connectEmbedded(wallet,57073),/Expected Ink mainnet/);
  chain="0xdef1";user=address(1);
  await assert.rejects(connectEmbedded(wallet,57073),/changed/);
});

test("every signature rechecks the chain, mine, account, token and allowance",async t=>{
  const source=readFileSync(new URL("../frontend/mainnet.mjs",import.meta.url),"utf8")
    .replace("INK_PUBLIC_DEPLOYMENT",JSON.stringify(d)).replace("INK_PUBLIC_ABI",'["function setPaused(bool)"]');
  const {guardedWallet,checkRuntime}=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
  globalThis.window={ethers:E};t.after(()=>{delete globalThis.window;});
  let network="0xdef1",from=account,runtime=code;
  const forwarded=[];
  const wallet=guardedWallet({request:async p=>{
    if(p.method==="eth_chainId") return network;
    if(p.method==="eth_getCode") return runtime;
    if(p.method==="eth_accounts") return [from];
    if(p.method==="eth_sendTransaction") {forwarded.push(p.params[0]);return "fixture";}
    throw Error("Unexpected request");
  }});
  const encode=(spender,amount)=>new E.Interface(["function approve(address,uint256)"]).encodeFunctionData("approve",[spender,amount]);
  const send=(change={})=>wallet.request({method:"eth_sendTransaction",params:[
    {to:d.usdc,from:account,data:encode(d.mine,10000n),...change}
  ]});
  assert.equal(await send(),"fixture");
  assert.equal(forwarded[0].chainId,"0xdef1");
  for (const change of [{to:d.admin},{chainId:"0x1"},{value:"0x1"},{data:encode(d.mine,E.MaxUint256)},
    {data:encode(d.burnPool,1n)},{to:d.gameToken,data:encode(d.autoMiner,1n)}]) await assert.rejects(send(change));
  network="0x1";await assert.rejects(send(),/changed/);
  network="0xdef1";from=d.admin;await assert.rejects(send(),/changed/);
  from=account;runtime="0x";await assert.rejects(send(),/changed/);
  await assert.rejects(checkRuntime({getCode:async()=>runtime,send:async()=>network}),/Wrong network/);
  assert.equal(forwarded.length,1);
});
