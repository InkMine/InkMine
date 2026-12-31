// Offline verification of the release template. No RPC, keys or broadcasting.
import {readFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";
import * as E from "ethers";
import {CANDIDATE} from "./release.mjs";
import {checkMinerCode} from "./snapshot.mjs";

const out=process.argv[2]?resolve(process.argv[2]):fileURLToPath(new URL("../../out/",import.meta.url));
const load=name=>JSON.parse(readFileSync(join(out,"ReloadMiner.sol",name+".json"),"utf8"));
const miner=load("ReloadMiner"),factory=load("ReloadMinerFactory");
const hash=E.keccak256(readFileSync(new URL("../../src/reload/ReloadMiner.sol",import.meta.url)));
for(const artifact of [factory,miner]) {
  const source=Object.entries(artifact.metadata.sources).find(([path])=>path.endsWith("reload/ReloadMiner.sol"));
  assert.equal(source?.[1].keccak256,hash,"Source does not match artifact");
}
const bytes=E.getBytes(miner.deployedBytecode.object);
assert.equal(bytes.length,CANDIDATE.byteLength);
assert.equal(E.keccak256(bytes),CANDIDATE.templateHash,"Re-review miner template");
const groups=Object.values(miner.deployedBytecode.immutableReferences);
const names=Object.keys(CANDIDATE.immutables);
assert.equal(groups.length,names.length);
const sample={...CANDIDATE,factory:"0x"+"66".repeat(20),owner:"0x"+"77".repeat(20)};
for(const [i,group] of groups.entries()) {
  const key=names[i];
  assert.deepEqual(group.map(r=>r.start),CANDIDATE.immutables[key],key);
  for(const {start,length} of group) {
    assert.equal(length,32);
    bytes.set(E.getBytes(E.zeroPadValue(sample[key],32)),start);
  }
}
assert.equal(checkMinerCode(E,sample,sample.owner,bytes),E.keccak256(bytes));
const runtime=E.getBytes(factory.deployedBytecode.object);
const slots=Object.values(factory.deployedBytecode.immutableReferences);
assert.equal(slots.length,1);
for(const {start,length} of slots[0]) {
  assert.equal(length,32);
  runtime.set(E.getBytes(E.zeroPadValue(CANDIDATE.mine,32)),start);
}
assert.equal(E.keccak256(runtime),CANDIDATE.factoryHash,"Re-review factory template");
const checked=new E.Interface(miner.abi);
for(const method of ["plan()","funds()","due()","surplus()","start(uint256,uint8[],uint256,uint256,uint256)",
  "topUp(uint256)","pause()","resume()","stop()","withdraw()","run(uint256,uint256)","claimTokens()","claimHkt()",
  "claimQuotron()","enterDraw(uint256,uint256)"]) assert.ok(checked.hasFunction(method),method);
console.log("Verified offline factory hash and "+groups.flat().length+" immutable references across "+names.length+" miner bindings.");
