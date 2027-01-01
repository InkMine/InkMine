import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {gemQuote, claimKinds, claimMethods, claimButtonLabel} from "../frontend/claim.mjs";

test("only principal pays a fee on new deployments, including the final claimant",()=>{
  const q=gemQuote(120n,100n,5);
  assert.deepEqual(q.split,{unrefined:100n,refined:20n});
  assert.equal(q.fee,10n);
  assert.equal(q.net,110n);
  assert.equal(gemQuote(55n,0n,5).fee,0n);
  assert.equal(gemQuote(9n,10n,5).fee,0n);
  assert.equal(gemQuote(9n,10n,5).split.refined,0n);
});
test("a reconstructed V5 split never reduces its on-chain fee",()=>{
  const split={unrefined:100n,refined:20n};
  const q=gemQuote(120n,null,5,split);
  assert.deepEqual(q.split,split);
  assert.equal(q.fee,12n);
  assert.equal(q.net,108n);
  assert.equal(gemQuote(119n,null,5,split).split,null);
  assert.equal(gemQuote(120n,null,5).net,108n);
  assert.equal(gemQuote(120n,null,4).net,null);
  assert.equal(gemQuote(0n,null,4).net,0n);
});
test("claiming one reward type never includes the other mine claims",()=>{
  const amounts={usdc:5n,gem:7n,hkt:9n};
  assert.deepEqual(claimKinds("all"),["usdc","gem","hkt"]);
  assert.deepEqual(claimMethods("all",amounts),["claimUsdc","claimTokens","claimHkt"]);
  assert.deepEqual(claimMethods("usdc",amounts),["claimUsdc"]);
  assert.deepEqual(claimMethods("gem",amounts),["claimTokens"]);
  assert.deepEqual(claimMethods("hkt",amounts),["claimHkt"]);
  assert.deepEqual(claimMethods("usdc",{usdc:0n,gem:7n,hkt:9n}),[]);
  assert.deepEqual(claimMethods("all",{usdc:5n,gem:0n,hkt:9n}),["claimUsdc","claimHkt"]);
  assert.equal(claimButtonLabel("all"),"Claim rewards");
  assert.equal(claimButtonLabel("usdc"),"Claim USDC");
  assert.throws(()=>claimKinds("quotron"),/Unknown reward/);
});
test("the rewards panel keeps claim-all and lets a player pick one token",()=>{
  const html=readFileSync(new URL("../frontend/index.html",import.meta.url),"utf8");
  assert.match(html,/id="claimKind"/);
  for (const kind of ["all","usdc","gem","hkt"])
    assert.match(html,new RegExp('data-claim="'+kind+'"'));
  assert.match(html,/id="claim"[^>]*>Claim rewards</);
  assert.match(html,/A single choice claims only that token/);
  const app=readFileSync(new URL("../frontend/app.js",import.meta.url),"utf8");
  assert.match(app,/claimMethods\(kind, amounts\)/);
  assert.match(app,/chain\.mine\[method\]\(\)/);
  assert.doesNotMatch(app,/async function claimAll\(/);
});
