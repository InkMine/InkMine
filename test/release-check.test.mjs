import test from "node:test";
import assert from "node:assert/strict";
import {releaseCheck} from "../scripts/release-check.mjs";

test("decision report never enables a launch or implicitly loads local accounts",async()=>{
  let queried=false;
  const run={build:()=>7, market:()=>500, funding:()=>{queried=true;},quotes:()=>"defer"};
  const result=await releaseCheck(false,run);
  assert.equal(result.status,"BLOCKED");
  assert.equal(result.executable,false);
  assert.equal(queried,false);
  assert.deepEqual(result.unavailable,[]);
  assert.equal(result.checks.funding,undefined);
});

test("independent checks continue on failure and do not expose exception contents",async()=>{
  const run={build:()=>7,market:()=>{throw Error("internal detail")},funding:()=>false,quotes:()=>"defer"};
  const result=await releaseCheck(true,run);
  assert.deepEqual(result.unavailable,["market"]);
  assert.equal(result.checks.funding,false);
  assert.equal(result.checks.quotes,"defer");
  assert.equal(result.status,"BLOCKED");
  assert.doesNotMatch(JSON.stringify(result),/internal detail/);
});
