// In-memory wallet, no keys, no remote RPCs. Run with --out to exercise the compiled artifact.
import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtempSync,rmSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {chromium} from "playwright";
import {keccak256,id} from "ethers";
import {deploymentController,deployPage} from "./reload-deploy.mjs";
const out=resolve(process.argv[2]==="--out"?process.argv[3]:"out-reload");
const compiled={skip:!existsSync(join(out,"ReloadMiner.sol","ReloadMinerFactory.json"))&&"Pass --out with compiled artifacts"};
const hash=id("new-factory-test");
const fixed={chainId:57073,deployer:"0x1e0a08cE4EC49C55113E133830e1A485bD01A711",nonce:10,
  mine:"0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38",predictedFactory:"0xcA9e8A93cB7e88421bb7CeB2cE2682020A9CA6A5",
  dataHash:"0xbc0614cb2f837bada89bf7b6dbb4c5df1d7763c18605a533a669dc8c95743e5a"};
function harness(t){
  const folder=mkdtempSync(join(tmpdir(),"ink-operator-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const live={...fixed,head:{block:2},mode:"simulation",fees:{coversEstimate:true,combinedEth:"0.00002",gas:"3300000"}};
  let now=1000;
  const create=()=>deploymentController({folder,out,clock:()=>now,simulate:async()=>live,confirm:async h=>{
    assert.equal(h,hash);
    return {mode:"verified",dataHash:fixed.dataHash,receipt:{hash,block:7},manifest:{...fixed,factory:fixed.predictedFactory}};
  }});
  return {act:create(),create,live,expire:()=>{now+=121000}};
}
test("creation refuses overridable data, stale approval, nonce drift, insufficient funds and bad receipts",async t=>{
  const {act,live,expire}=harness(t);
  await assert.rejects(act("/review",{value:"0x1"}));
  const draft=await act("/review",{});
  expire();
  await assert.rejects(act("/lock",{id:draft.id}),/expired/);
  const next=await act("/review",{});
  live.nonce=11;
  await assert.rejects(act("/lock",{id:next.id}),/nonce/);
  live.nonce=10;
  live.fees.coversEstimate=false;
  await assert.rejects(act("/review",{}));
  await assert.rejects(act("/verify",{hash:id("unknown")}));
  assert.equal((await act("/status",{})).locked,false);
});
test("a restart never clears an ambiguous submission and successful manual verification disables signing",compiled,async t=>{
  const {act,create}=harness(t);
  const {id}=await act("/review",{});
  await act("/lock",{id});
  const other=create();
  await assert.rejects(other("/review",{}));
  await assert.rejects(other("/rejected",{id}));
  assert.equal((await other("/verify",{hash})).done.hash,hash);
  await assert.rejects(act("/review",{}));
});
test("loopback browser checks creation bytes, rejects cross-origin calls and prompts for only one zero-value creation",compiled,async t=>{
  const {act}=harness(t);
  const server=createServer(deployPage(act));
  await new Promise((ok,fail)=>server.once("error",fail).listen(0,"127.0.0.1",ok));
  t.after(()=>server.close());
  const port=server.address().port;
  const bad=await fetch("http://127.0.0.1:"+port+"/status",{method:"POST",headers:{origin:"https://example.org"}});
  assert.equal(bad.status,403);
  const browser=await chromium.launch({headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(6500);
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!=="http://127.0.0.1:47176")return route.abort();
    // Use a private ephemeral port and keep the production Host/Origin checks intact.
    return route.fetch({url:"http://127.0.0.1:"+port+url.pathname,headers:{...route.request().headers(),host:url.host}})
      .then(response=>route.fulfill({response}));
  });
  await page.addInitScript(address=>{
    window.sent=[];
    window.ethereum={request:async({method,params})=>{
      if(method==="eth_accounts"||method==="eth_requestAccounts")return [address];
      if(method==="eth_chainId")return "0xdef1";
      if(method==="eth_getTransactionCount")return "0xa";
      if(method==="eth_sendTransaction"){window.sent.push(params[0]);return window.fakeHash}
      throw Error(method);
    }};
  },fixed.deployer);
  await page.goto("http://127.0.0.1:47176/");
  await page.evaluate(h=>{window.fakeHash=h},hash);
  await page.click("#review");
  await page.waitForSelector("#agree:enabled");
  assert(await page.isDisabled("#send"));
  await page.check("#agree");
  await page.click("#send");
  await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("已核实"));
  const sent=await page.evaluate(()=>window.sent);
  assert.equal(sent.length,1);
  const {data,...request}=sent[0];
  assert.equal(keccak256(data),fixed.dataHash);
  assert.deepEqual(request,{from:fixed.deployer,chainId:"0xdef1",nonce:"0xa",value:"0x0"});
  await page.reload();
  await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("已核实"));
  assert(await page.isDisabled("#review"));
  assert.equal((await act("/status",{})).done.hash,hash);
});
