import test from "node:test";
import assert from "node:assert/strict";
import {gemQuote} from "../frontend/claim.mjs";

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
