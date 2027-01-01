// Optional offline Chromium regression. All requests terminate in this process.
// No server, network, browser wallet, or on-disk production bundle.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import {chromium} from "playwright";
import {release} from "./fixtures.test-data.mjs";

test("reload card, keyboard review, stale quotes, wallet replacement and claim controls",async()=>{
  const read=name=>readFileSync(new URL(name,import.meta.url),"utf8");
  const browser=await chromium.launch({headless:true,...(existsSync(chromium.executablePath())?{executablePath:chromium.executablePath()}:{})});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(3500);
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",async route=>{
      const u=new URL(route.request().url()),name=u.pathname.slice(1);
      if (u.origin!=="https://offline.invalid" || !["","release.mjs","index.mjs","model.mjs","fixtures.test-data.mjs","reload.css"].includes(name)) {
        errors.push("Unexpected URL "+u.href);return route.abort();
      }
      if (!name) return route.fulfill({contentType:"text/html",body:
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">'+
        '<meta http-equiv="Content-Security-Policy" content="default-src &apos;self&apos;; connect-src &apos;none&apos;; style-src &apos;self&apos; &apos;unsafe-inline&apos;">'+
        '<link rel="stylesheet" href="./reload.css"><title>Offline fixture</title></head>'+
        '<body style="background:#0d0c14"><aside style="width:100%;max-width:390px;margin:auto"><div id="component" hidden></div></aside></body></html>'});
      let body=read(name);
      if (name==="release.mjs") body="export const RELEASE=null;";
      if (name==="index.mjs" && u.search==="?fixture")
        body=body.replace('import {RELEASE} from "./release.mjs";', "const RELEASE = Object.freeze("+JSON.stringify(release)+");");
      return route.fulfill({contentType:name.endsWith(".css")?"text/css":"application/javascript",body});
    });
    await page.goto("https://offline.invalid/");
    // Exercise the host's sidebar/button/dialog rules too. Strip asset URLs so
    // even a missing local font cannot create a real network dependency.
    const styles=["styles.css","rates.css","stake.css","explore.css","v5.css"].map(name=>read("../"+name));
    await page.addStyleTag({content:styles.join("\n").replace(/url\([^)]+\)/g,"none")+"\n"+read("reload.css")});
    await page.evaluate(async()=>{
      const {snapshot}=await import("./fixtures.test-data.mjs");
      const {mountReload}=await import("./index.mjs");
      const host=document.querySelector("#component");
      const offline=mountReload(host,{submit:async()=>{throw Error("dormant");}});
      if (offline.update(snapshot("running")) || !host.hidden || host.childNodes.length) throw Error("Unsafe default");
      const fixture=await import("./index.mjs?fixture");
      window.requests=[];
      window.ui=fixture.mountReload(host,{submit:async(intent,{assertCurrent})=>{
        assertCurrent();
        requests.push({method:intent.method,args:intent.args.map(String),approval:String(intent.approval?.amount)});
        return {status:1,blockNumber:Number(window.state.block+1n)};
      }});
      window.show=(stage,change={})=>{
        const next=snapshot(stage);
        next.block=(window.state?.block||33n)+1n;
        window.state=Object.assign(next,change);
        return ui.update(window.state);
      };
      window.show("create");
    });
    const el=key=>page.locator('[data-el="'+key+'"]');
    const input=key=>page.locator('[data-field="'+key+'"]');
    const call=key=>page.locator('[data-call="'+key+'"]');
    const show=stage=>page.evaluate(stage=>window.show(stage),stage);
    const confirm=async method=>{
      await call(method).click();
      assert.equal(await page.locator("dialog").isVisible(),true);
      assert.equal(await el("cancel").evaluate(n=>n===document.activeElement),true);
      await el("confirm").click();
    };
    assert.equal(await el("enable").getAttribute("aria-checked"),"false");
    assert.equal(await call("create").isVisible(),false);
    await el("enable").click();
    await call("create").click();
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(()=>requests.length),0);
    await confirm("create");
    assert.equal(await call("create").isDisabled(),true);
    await show("new");
    assert.equal(await el("enable").getAttribute("aria-checked"),"true");
    assert.equal(await call("start").isDisabled(),true);
    await el("minimum").click();
    assert.equal(await input("deposit").inputValue(),"1.5");
    await input("rounds").fill("1001");
    assert.equal(await call("start").isDisabled(),true);
    await input("rounds").fill("40");
    assert.equal(await el("limit").textContent(),"80 USDC");
    assert.equal(await el("coverage").textContent(),"1 / 40 entries");
    await call("start").click();
    assert.match(await el("approval").textContent(),/1.5 USDC/);
    await page.evaluate(()=>{ui.update({...state,round:52n});});
    assert.equal(await page.locator("dialog").isVisible(),false);
    assert.equal(await page.evaluate(()=>requests.length),1);
    await show("new");
    await confirm("start");
    const result=await page.evaluate(()=>requests.at(-1));
    assert.deepEqual(result,{method:"start",args:["51","0,4","1000000","40","1500000"],approval:"1500000"});
    await show("running");
    assert.match(await el("count").textContent(),/7 \/ 40 rounds/);
    assert.equal(await call("run").isVisible(),true);
    assert.equal(await call("withdraw").isVisible(),false);
    assert.equal(await call("claimTokens").textContent(),"Claim 11 GEM");
    assert.equal(await el("fee").textContent(),"1 GEM");
    assert.equal(await el("entered").textContent(),"1 / 3");
    assert.equal(await call("enterDraw").isDisabled(),true);
    await input("power").fill("1.5");
    assert.match(await el("powerInfo").textContent(),/55.555555%/);
    await call("enterDraw").click();
    await page.evaluate(()=>ui.update({...state,epoch:10n}));
    assert.equal(await page.locator("dialog").isVisible(),false);
    await confirm("enterDraw");
    assert.deepEqual(await page.evaluate(()=>requests.at(-1).args),["10","1500000"]);
    await show("low");
    assert.match(await el("next").textContent(),/Short by 1.5 USDC/);
    await el("shortfall").click();
    assert.equal(await input("topUp").inputValue(),"1.5");
    assert.equal(await page.evaluate(()=>requests.at(-1).method),"enterDraw");
    await input("topUp").fill("2.25");
    await confirm("topUp");
    assert.equal(await page.evaluate(()=>requests.at(-1).approval),"2250000");
    await show("running");
    await confirm("pause");
    await show("paused");
    assert.equal(await call("resume").isEnabled(),true);
    assert.equal(await call("withdraw").isVisible(),true);
    await call("stop").click();
    await page.evaluate(()=>ui.update({...state,stale:true}));
    assert.equal(await page.locator("dialog").isVisible(),false);
    assert.equal(await call("stop").isDisabled(),true);
    await show("paused");
    await confirm("stop");
    await show("new");
    await confirm("withdraw");
    for(const method of ["claimTokens","claimHkt","claimQuotron"]){
      await show("new");await confirm(method);
    }
    await show("running");
    for(const width of [320,390,1440]){
      await page.setViewportSize({width,height:844});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    }
    await call("pause").click();
    await page.evaluate(()=>ui.update({...state,wallet:state.factory}));
    assert.equal(await page.locator("#component").isVisible(),false);
    assert.equal(await page.locator("dialog").isVisible(),false);
    await page.evaluate(()=>ui.destroy());
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
});
