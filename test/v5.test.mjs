import test from "node:test";
import assert from "node:assert/strict";
import {ethers as E} from "ethers";
import {describeHistory, proofRoll} from "../frontend/fairness.mjs";
import {walletPicker} from "../frontend/wallet.mjs";

test("empty windows 47 through 50 explain why Explore ends at 46 while Mine shows 51",()=>{
  const s={roundId:"51",lastPlayed:46};
  assert.equal(describeHistory(s),"Last played #46 settled · #47–50 empty · #51 open");
  assert.match(describeHistory({...s,paused:true}), /Maintenance/);
  assert.doesNotMatch(describeHistory({...s,paused:true}),/open/);
  assert.match(describeHistory({...s,active:true,lastPlayed:51,awaiting:true}), /awaiting proof/);
  assert.match(describeHistory({...s,active:true,lastPlayed:51,processing:true}), /settling/);
  assert.match(describeHistory({...s,lastVoid:true}), /refunded/);
});
test("Motherlode replay uses the exact Quicknet verification output and separate domains",()=>{
  const address="0x0000000000000000000000000000000000000012";
  const random=E.id("verified-test-value");
  const seed=E.keccak256(E.concat([random,E.toBeHex(763373,32),E.zeroPadValue(address,32),E.toBeHex(46,32)]));
  const tile=E.id("INKGRID_TILE"), mother=E.id("INKGRID_MOTHERLODE");
  const digest=E.keccak256(E.concat([seed,mother]));
  const value=proofRoll(E,random,763373,address,46,tile,mother);
  assert.deepEqual(value,{digest,tile:Number(BigInt(E.keccak256(E.concat([seed,tile])))%25n),roll:Number(BigInt(digest)%625n)});
  assert.notEqual(proofRoll(E,random,763373,address,47,tile,mother).digest,value.digest);
});
test("injected wallet selection never requests accounts automatically and detaches listeners",async()=>{
  const events=new Set();
  const provider={request(){throw Error("Unexpected request");},on(name){events.add(name)},removeListener(name){events.delete(name)}};
  global.window=Object.assign(new EventTarget(),{ethereum:provider});
  try{
    const picker=walletPicker(null);
    const choice=await picker.pick();
    assert.equal(choice.provider,provider);
    picker.watch(choice,()=>{});
    assert.equal(events.size,3);
    await picker.disconnect();
    assert.equal(events.size,0);
  } finally {delete global.window;}
});
