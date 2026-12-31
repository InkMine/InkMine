import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,unlinkSync,rmdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {checkGemMetadata,gemScenario,stageMetadata} from "../scripts/gem-review.mjs";

test("zero HKT is the rehearsal with no approval, no dev buy and separate mining consent",()=>{
  const r=gemScenario();
  assert.equal(r.pair,"GEM/HKT");
  assert.equal(r.quoteSeedRaw,"0");
  assert.equal(r.minQuoteSeedRaw,"0");
  assert.equal(r.devBuyQuoteIn,"0");
  assert.equal(r.hktApprovalRequired,false);
  assert.equal(r.launchFeeStillRequired,true);
  assert.equal(r.combinedFeeBps,500);
  assert.deepEqual(r.feeBps,{basePreview:100,hook:400,autoBurn:100,deepen:100,creator:200});
  assert.equal(r.requireVerifiedSellDepth,true);
  assert.equal(r.miningStartsPaused,true);
  assert.deepEqual(r.sellChecksGem,["0.9","4.5","9"]);
  assert.ok(!r.executable && !r.authorizeIssuance && !r.openMining);
  const plan=JSON.parse(readFileSync(new URL("../config/gem-rehearsal.json",import.meta.url)));
  for(const patch of [{quoteSeedRaw:"1"},{devBuyQuoteIn:"100"},{combinedFeeBps:400},
    {requireVerifiedSellDepth:false},{metadataCandidate:"https://example.com/gem.json"},{approve:true}])
    assert.throws(()=>gemScenario(undefined,{...plan,...patch}));
});

test("staged content matches only the intended JSON and PNG with exact bytes and no redirects",async t=>{
  const folder=mkdtempSync(join(tmpdir(),"gem-review-")),file=join(folder,"gem-metadata.json");
  t.after(()=>{unlinkSync(file);rmdirSync(folder);});
  const plan=gemScenario();
  assert.equal(stageMetadata(folder),plan.metadataSha256);
  assert.throws(()=>stageMetadata(folder));
  const json=readFileSync(file),icon=readFileSync(new URL("../frontend/assets/gem-icon.png",import.meta.url));
  const check=(options={})=>checkGemMetadata(async (url,init)=>{
    assert.equal(init.redirect,"error");
    assert.equal(init.credentials,"omit");
    if(url===JSON.parse(json).image)
      return new Response(options.badIcon?Buffer.alloc(1):icon,{headers:{"content-type":"image/png"}});
    assert.equal(url,plan.metadataCandidate);
    return new Response(options.substitute??json,{status:options.status??200,
      headers:{"content-type":options.mime??"application/json; charset=utf-8"}});
  });
  const good=await check();
  assert.ok(good.contentVerified && !good.executable && !good.authorizeIssuance && !good.openMining);
  for(const failure of [{badIcon:true},{status:404},{status:302},{mime:"text/html"},
    {substitute:json.subarray(0,json.length-1)},{substitute:Buffer.concat([json,Buffer.from(" ")])}])
    assert.equal((await check(failure)).contentVerified,false);
  const offline=await checkGemMetadata(async()=>{throw Error("untrusted");});
  assert.ok(!offline.contentVerified && !JSON.stringify(offline).includes("untrusted"));
});
