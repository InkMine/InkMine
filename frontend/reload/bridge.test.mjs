import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {EventEmitter} from "node:events";
import * as E from "ethers";
import {connectReload} from "./bridge.mjs";
import {RELEASE} from "./release.mjs";
import {withReloadClient} from "../../scripts/reload-site.mjs";
import {readMiner,checkMinerCode,multicall} from "./snapshot.mjs";
import {action} from "./model.mjs";
import {release,addr,draft,usdc,ether} from "./fixtures.test-data.mjs";

const wallet=addr(7),miner=addr(8),mineCode="0x6101",factoryCode="0x6102";
const keys=["owner","mine","factory","usdc","gem","hkt","quotron"];
const empty=new Uint8Array(32*keys.length+1);
const pins={...release,mineHash:E.keccak256(mineCode),factoryHash:E.keccak256(factoryCode),
  templateHash:E.keccak256(empty),byteLength:empty.length,immutables:Object.fromEntries(keys.map((k,i)=>[k,[i*32]]))};
const runtime=empty.slice();
keys.forEach((k,i)=>runtime.set(E.getBytes(E.zeroPadValue(k==="owner"?wallet:pins[k],32)),i*32));
const minerCode=E.hexlify(runtime);
const hex=E.toQuantity;
const marker=n=>E.zeroPadValue(hex(n),32);
const zero=E.ZeroAddress;

// Use a synthetic deployment and capture just the component's private submit
// callback in an in-memory module. No production override or wallet connection.
const source=readFileSync(new URL("./bridge.mjs",import.meta.url),"utf8")
  .replace('import {RELEASE} from "./release.mjs";',"const RELEASE="+JSON.stringify(pins)+";")
  .replace('import {mountReload} from "./index.mjs";',"const mountReload=(host,options)=>{host.submit=options.submit;return host;};")
  .replaceAll('"./snapshot.mjs"',JSON.stringify(new URL("./snapshot.mjs",import.meta.url).href))
  .replaceAll('"./model.mjs"',JSON.stringify(new URL("./model.mjs",import.meta.url).href));
const tested=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));

const abi=new E.Interface([
  "aggregate3((address,bool,bytes)[]) payable returns((bool,bytes)[])",
  ...keys.map(k=>k+"() view returns(address)"),
  "accountOf(address) view returns(address)","registered(address) view returns(bool)",
  "balanceOf(address) view returns(uint256)","allowance(address,address) view returns(uint256)",
  "streakOf(address) view returns(uint256)","ticketWeight(uint256,address) view returns(uint256)",
  "epochTotalWeight(uint256) view returns(uint256)","gameToken() view returns(address)",
  ...["paused","retired","settling","refunding","roundOpen","jackpotDrawOpen"].map(n=>n+"() view returns(bool)"),
  ...["VERSION","endBlock","jackpotFillEpoch","drawClosesAt","minDeployPerTile","getCurrentBlockTimestamp","surplus"]
    .map(n=>n+"() view returns(uint256)"),
  "currentWindow() view returns(uint256,uint256,uint256)",
  "plan() view returns(uint8[],uint256,uint256,uint256,uint256,bool,uint256)",
  "funds() view returns(uint256,uint256,uint256,uint256,uint256,uint256,uint256)",
  "due() view returns(uint256,uint256,uint256)",
  "approve(address,uint256) returns(bool)","create() returns(address)","start(uint256,uint8[],uint256,uint256,uint256)",
  "topUp(uint256)","claimTokens()","claimHkt()","claimQuotron()","stop()","withdraw()","enterDraw(uint256,uint256)",
  "pause()","resume()","run(uint256,uint256)"
].map(fn=>"function "+fn));

function fixture(changes={}) {
  const now=Math.floor(Date.now()/1000);
  const f={now,block:45,accountOf:miner,accounts:[wallet],walletNetwork:"0xdef1",chain:"0xdef1",
    registered:true,owner:wallet,round:51n,allowance:0n,cash:0n,minerCode,current:true,
    board:{stale:false,busy:false,tiles:[4,0],perTile:usdc},txs:[],events:[],notices:[],reads:[],locks:0,updates:0,...changes};
  function aggregate({to,data},tag) {
    assert.equal(to,multicall);
    const [calls]=abi.decodeFunctionData("aggregate3",data);
    const values={...pins,owner:f.owner,VERSION:1n,accountOf:f.accountOf,registered:f.registered,
      balanceOf:10n*usdc,currentWindow:[f.round,BigInt(f.now+55),4n],endBlock:100n,jackpotFillEpoch:3n,
      drawClosesAt:0n,minDeployPerTile:10000n,gameToken:pins.gem,getCurrentBlockTimestamp:BigInt(f.now),
      paused:false,retired:false,settling:false,refunding:false,roundOpen:false,jackpotDrawOpen:false,
      plan:[[],0n,50n,0n,0n,false,7n],funds:[f.cash,500000n,12n*ether,10n*ether,3n*ether,usdc,ether],
      due:[0n,0n,7n],surplus:0n,streakOf:1n,ticketWeight:0n,epochTotalWeight:2n*usdc,allowance:f.allowance};
    return abi.encodeFunctionResult("aggregate3",[calls.map(([target,allowFailure,bytes])=>{
      const decoded=abi.parseTransaction({data:bytes});
      assert.equal(allowFailure,false);
      const v=values[decoded.name];
      if(decoded.name==="allowance")assert.deepEqual([...decoded.args],[wallet,miner]);
      if(decoded.name==="accountOf")assert.equal(decoded.args[0],wallet);
      if(decoded.name==="registered")assert.equal(decoded.args[0],miner);
      if(decoded.name==="plan")assert.equal(target,miner);
      assert.equal(tag,hex(f.block));
      return [true,abi.encodeFunctionResult(decoded.name,Array.isArray(v)?v:[v])];
    })]);
  }
  const header=()=>({number:hex(f.block),timestamp:hex(f.now),hash:marker(f.block),transactions:[f.hash]});
  const rpc={async send(method,[arg,tag]) {
    f.reads.push([method,tag]);
    if(method==="eth_chainId")return f.chain;
    if(method==="eth_getBlockByNumber"){
      if (arg!=="latest" && f.reorg)return {...header(),hash:marker(9999)};
      return header();
    }
    if(method==="eth_getCode") {
      assert.equal(tag,hex(f.block));
      return arg===pins.factory?f.factoryCode??factoryCode:arg===pins.mine?mineCode:f.minerCode;
    }
    if(method==="eth_call") {
      if(arg.to===multicall)return aggregate(arg,tag);
      const decoded=abi.parseTransaction(arg);
      assert.equal(arg.from,wallet);assert.equal(arg.value,"0x0");assert.equal(tag,hex(f.block));
      f.events.push("simulate:"+decoded.name);
      if(f.failedMethod===decoded.name)throw Error("execution reverted");
      if(decoded.name==="approve")return abi.encodeFunctionResult("approve",[true]);
      if(decoded.name==="create")return abi.encodeFunctionResult("create",[miner]);
      return "0x";
    }
    if(method==="eth_getTransactionReceipt") {
      assert.equal(arg,f.hash);
      return {...f.actual,transactionIndex:"0x0",status:f.status??"0x1",transactionHash:f.hash};
    }
    if(method==="eth_getTransactionByHash")return f.wrongInput?{...f.actual,input:"0x00"}:f.actual;
    throw Error("Unexpected public RPC "+method);
  }};
  const injected=new EventEmitter();
  injected.request=async({method,params})=>{
    if(method==="eth_chainId")return f.walletNetwork;
    if(method==="eth_accounts")return f.accounts;
    if(method==="eth_getBlockByNumber")return f.wrongWalletBlock?{...header(),hash:marker(8888)}:header();
    assert.equal(method,"eth_sendTransaction");
    const [tx]=params;
    assert.equal(tx.from,wallet);assert.equal(tx.value,"0x0");assert.equal(tx.chainId,"0xdef1");
    const parsed=abi.parseTransaction(tx);
    const name=parsed.name;
    f.events.push("wallet:"+name);f.txs.push({tx,name,args:[...parsed.args]});
    if(name==="approve") {
      assert.equal(tx.to,pins.usdc);assert.equal(parsed.args[0],miner);
      f.allowance=parsed.args[1];f.afterApproval?.(f);
    } else if(name==="create") {
      assert.equal(tx.to,pins.factory);f.accountOf=miner;
    } else {
      assert.equal(tx.to,miner);f.allowance=0n;
    }
    f.block++;f.hash=marker(10000+f.block);
    f.actual={...tx,hash:f.hash,input:tx.data,blockHash:header().hash,blockNumber:header().number};
    return f.hash;
  };
  const host={update(s){f.snapshot=s;f.updates++;return Boolean(s);},destroy(){f.destroyed=true;}};
  f.rpc=rpc;f.injected=injected;
  f.controller=tested.connectReload(host,{E,rpc,injected,account:wallet,isCurrent:()=>f.current,
    board:()=>f.board,notice:msg=>f.notices.push(msg),acquire:()=>{
      assert.equal(f.locks,0);f.locks++;f.board.busy=true;
      return ()=>{f.locks--;f.board.busy=false;};
    }});
  f.intent=(name="start",fields={})=>action(pins,f.snapshot,{...draft,...fields},name);
  f.submit=(intent,assertCurrent=()=>{})=>host.submit(intent,{assertCurrent});
  return f;
}

test("an unpinned production release is dormant even when passed fake options",{skip:!!RELEASE},async()=>{
  const host={};const ui=connectReload(host,{release:pins});
  assert.equal(host.hidden,true);assert.equal(await ui.refresh(),false);assert.equal(ui.sync(),false);ui.destroy();
});
test("read the same block and reject any forged deployment, stale head or inconsistent binding",async()=>{
  const f=fixture();
  const s=await readMiner(E,f.rpc,pins,wallet);
  assert.equal(s.block,45n);assert.equal(s.miner.owner,wallet);
  assert.equal(f.reads.filter(([key])=>key==="eth_call").length,2);
  assert.equal(s.miner.runtimeHash,E.keccak256(minerCode));
  for(const patch of [{chain:"0x1"},{factoryCode:"0x6000"},{reorg:true},{minerCode:"0x"},
    {registered:false},{owner:addr(9)},{now:f.now-28}]) {
    await assert.rejects(readMiner(E,fixture(patch).rpc,pins,wallet));
  }
  const other=runtime.slice();other[31]=0x11;
  assert.throws(()=>checkMinerCode(E,pins,wallet,other),/immutable/);
  other[31]=0x77;other[other.length-1]=0xab;
  assert.throws(()=>checkMinerCode(E,pins,wallet,other),/runtime/);
});
test("simulate, approve exactly, re-read, simulate and send only the confirmed entry",async()=>{
  const f=fixture();assert.equal(await f.controller.refresh(),true);
  let checks=0;
  const r=await f.submit(f.intent(),()=>checks++);
  assert.equal(r.status,1);assert.equal(r.blockNumber,47);assert.ok(checks>=5);
  assert.deepEqual(f.events,["simulate:approve","wallet:approve","simulate:start","wallet:start"]);
  assert.deepEqual(f.txs[0].args,[miner,2500000n]);
  assert.deepEqual([...f.txs[1].args[1]],[0n,4n]);assert.equal(f.allowance,0n);
  assert.equal(f.locks,0);
});
test("no extra approval with exact allowance, prepaid cash, creation, rewards or Power",async()=>{
  for(const [patch,method,fields] of [[{allowance:2500000n},"start"],[{cash:3n*usdc},"start",{deposit:"0"}],
    [{accountOf:zero},"create"],[{},"claimTokens"],[{},"claimHkt"],[{},"claimQuotron"],[{},"enterDraw"],[{},"withdraw"]]){
    const f=fixture(patch);assert.ok(await f.controller.refresh());
    await f.submit(f.intent(method,fields));
    assert.deepEqual(f.events,["simulate:"+method,"wallet:"+method]);
    assert.equal(f.snapshot.miner.address,miner);
  }
});
test("no send on altered intent, provider mismatch, stale review or simulation revert",async()=>{
  const f=fixture();await f.controller.refresh();
  const a=f.intent();
  for(const patch of [{to:addr(9)},{chainId:1},{from:addr(1)},{method:"transfer"},
    {approval:{...a.approval,spender:pins.factory}},{approval:{...a.approval,amount:E.MaxUint256}},
    {args:[51n,[0,4],2n*usdc,40n,2500000n]}]){
    await assert.rejects(f.submit({...a,...patch}));
  }
  assert.equal(f.txs.length,0);
  for (const patch of [{wrongWalletBlock:true},{accounts:[addr(6)]},{walletNetwork:"0x1"},{failedMethod:"approve"}]) {
    const session=fixture(patch);await session.controller.refresh();
    await assert.rejects(session.submit(session.intent()));assert.equal(session.txs.length,0);
  }
});
test("after approval, reject a changed round, board, owner, allowance, wallet or session",async()=>{
  for(const change of [f=>f.round++,f=>f.board.perTile++,f=>f.owner=addr(9),f=>f.allowance--,
    f=>f.accounts=[addr(2)],f=>f.failedMethod="start",f=>f.current=false,f=>f.injected.emit("chainChanged","0x1")]){
    const f=fixture({afterApproval:change});await f.controller.refresh();
    await assert.rejects(f.submit(f.intent()));
    assert.deepEqual(f.txs.map(t=>t.name),["approve"]);assert.equal(f.locks,0);
  }
});
test("a failed or mismatched receipt cannot be treated as permission to deposit",async()=>{
  for (const patch of [{wrongInput:true},{status:"0x0"}]) {
    const f=fixture(patch);await f.controller.refresh();
    await assert.rejects(f.submit(f.intent()));assert.equal(f.txs.length,1);
    assert.ok(f.notices.length);
    if(patch.wrongInput) {
      assert.equal(await f.controller.refresh(),false);
      assert.equal(f.snapshot,null);
    }
    f.controller.destroy();assert.equal(f.injected.listenerCount("accountsChanged"),0);
  }
});

test("browser joins the real panel and bridge with an entirely local EIP-1193 fixture",async t=>{
  const {chromium}=await import("playwright");
  const browser=await chromium.launch({headless:true,executablePath:chromium.executablePath()});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(5500);
  const f=fixture({accountOf:zero}),errors=[];
  const read=name=>readFileSync(new URL(name,import.meta.url),"utf8").replaceAll("\r\n","\n");
  const source=withReloadClient(read("../app.js"));
  const deploy=read("../index.html").match(/<aside>[\s\S]*?<\/aside>/)[0].replace(/<img[^>]*>/g,"");
  const hostCode=source.slice(source.indexOf("import {connectReload}"),source.indexOf("function render() {"))
    .replace('"./reload/bridge.mjs"','"./bridge.mjs"');
  const integration=`
    const $=id=>document.getElementById(id), E=window.ethers, connectionVersion=1;
    const selected=new Set([4,0]), perTile=()=>1000000n;
    const chain={account:"${wallet}"},state={account:chain.account};
    const publicRead=(_,call)=>call({send:window.mockRead});
    const toast=msg=>window.notifications.push(msg);
    let autoMode=false,busy=false,stale=false,connecting=false;
    const refreshChain=async()=>{},markFailure=()=>{throw Error("refresh failed")};
    ${hostCode}
    function render() {
      $("autoSetup").hidden=!autoMode;
      reloadController?.sync();
    }
    $("autoMode").onclick=()=>{autoMode=true;render()};
    $("manualMode").onclick=()=>{autoMode=false;render()};
    window.notifications=[];
    attachReload(chain,{request:window.mockWallet});
    window.controller=reloadController;
    window.hasPrepaid=()=>{state.plan={remaining:3n};render()};
  `;
  page.on("pageerror",e=>errors.push(e.message));
  await page.exposeFunction("mockRead",(method,args)=>f.rpc.send(method,args));
  await page.exposeFunction("mockWallet",payload=>f.injected.request(payload));
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    const file=url.pathname.slice(1);
    if(url.origin!=="https://offline.invalid" || !["","integration.mjs","bridge.mjs","snapshot.mjs","model.mjs","index.mjs","release.mjs","reload.css","ethers.js"].includes(file)){
      errors.push("Unexpected request");return route.abort();
    }
    if(!file) return route.fulfill({contentType:"text/html",body:
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">'+
      '<link rel="stylesheet" href="./reload.css"><div class="mine-layout">'+deploy+'</div><script src="./ethers.js"></script>'});
    let body=file==="integration.mjs"?integration:read(file==="ethers.js"?"../vendor/ethers.umd.min.js":file);
    if(file==="release.mjs")body="export const RELEASE = Object.freeze("+JSON.stringify(pins)+");";
    return route.fulfill({body,contentType:file.endsWith(".css")?"text/css":"application/javascript"});
  });
  await page.goto("https://offline.invalid/");
  await page.addStyleTag({content:["../styles.css","../v5.css","reload.css"].map(read).join("\n").replace(/url\([^)]+\)/g,"none")});
  const loaded=await page.evaluate(async()=>{await import("./integration.mjs");return controller.refresh();});
  assert.equal(loaded,true);
  assert.equal(await page.locator(".ir-slot").isVisible(),false);
  await page.click("#autoMode");
  assert.equal(await page.locator("#autoSetup").isVisible(),true);
  assert.equal(await page.locator("#deploy").isVisible(),true);
  await page.click('[role="switch"]');
  assert.equal(await page.locator("#deploy").isVisible(),false);
  assert.equal(await page.locator("#autoSetup").isVisible(),false);
  await page.click('[data-call="create"]');
  await page.click('[data-el="confirm"]');
  await page.waitForSelector('[data-el="minimum"]');
  assert.deepEqual(f.events,["simulate:create","wallet:create"]);
  f.reorg=true;
  assert.equal(await page.evaluate(()=>controller.refresh()),false);
  assert.equal(await page.locator('[data-el="minimum"]').isDisabled(),true);
  assert.equal(await page.locator("#deploy").isVisible(),false);
  f.reorg=false;
  assert.equal(await page.evaluate(()=>controller.refresh()),true);
  await page.click('[data-el="minimum"]');
  await page.click('[data-call="start"]');
  assert.equal(f.events.length,2);
  await page.click('[data-el="confirm"]');
  await page.waitForFunction(()=>document.querySelector('[data-el="message"]').textContent.startsWith("Confirmed"));
  assert.deepEqual(f.events,["simulate:create","wallet:create","simulate:approve","wallet:approve","simulate:start","wallet:start"]);
  assert.deepEqual(f.txs[1].args,[miner,1500000n]);
  assert.deepEqual(await page.evaluate(()=>window.notifications),[]);
  await page.click("#manualMode");
  assert.equal(await page.locator("#deploy").isVisible(),true);
  await page.click('[data-el="manage"]');
  assert.equal(await page.locator('[data-call="claimTokens"]').isVisible(),true);
  assert.equal(await page.locator('[data-call="start"]').isVisible(),false);
  await page.evaluate(()=>hasPrepaid());
  await page.click('[role="switch"]');
  assert.equal(await page.locator('[data-el="separate"]').isVisible(),true);
  assert.equal(await page.locator("#deploy").isVisible(),true);
  await page.evaluate(()=>controller.destroy());
  assert.equal(await page.locator(".ir-slot").isVisible(),false);
  assert.deepEqual(errors,[]);
});
