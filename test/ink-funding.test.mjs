import test from "node:test";
import assert from "node:assert/strict";
import {AbiCoder,toBeHex} from "ethers";
import {funding} from "../scripts/ink-funding.mjs";

const accounts={launcher:toBeHex(101,20),owner:toBeHex(102,20),keeper:toBeHex(103,20),feeRecipient:toBeHex(104,20)};
const time=123456000;
const abi=AbiCoder.defaultAbiCoder();
const uint=n=>abi.encode(["uint256"],[n]);
function fixture({differentData=false,fork=false,attempt=false,stale=false}={}) {
  const urls=new Set();
  let retried=false;
  return async (url,calls)=>{
    urls.add(url);
    assert.ok(urls.size<=2);
    const secondary=url!==[...urls][0];
    if (attempt && !retried) {retried=true;throw new TypeError("fetch failed");}
    return calls.map(([method,first,second],i)=>{
      if (method==="eth_chainId") return "0xdef1";
      if (method==="eth_getBlockByNumber") return {
        number:first==="latest"?"0x70":"0x6e",
        timestamp:stale?"0x1234":"0x1e240",hash:toBeHex(fork && secondary ? 2 : 1,32)};
      assert.equal(second,"0x6e");
      if (method==="eth_getBalance") return first===accounts.keeper?"0x0":"0x2";
      assert.equal(method,"eth_call");
      if (i===1) return uint(differentData && secondary ? 3 : 2);
      if (i===2) return abi.encode(["uint160","int24","uint24","uint24"],[2n**96n,0,0,0]);
      if (i===4) return uint(150000000n);
      return uint(i===11?1:0);
    });
  };
}
test("funding report uses both RPCs, redacts roles and separates gas from the factory fee",async()=>{
  const result=await funding(accounts,fixture({attempt:true}),time);
  assert.equal(result.block,110);
  assert.equal(result.status,"BLOCKED");
  assert.equal(result.roles.deployer.coversExampleSeed,true);
  assert.equal(result.roles.dev.coversExampleSeed,false);
  assert.equal(result.roles.dev.zeroFactoryAllowance,false);
  assert.equal(result.roles.dev.coversLaunchFeeBeforeGas,true);
  assert.equal(result.roles.keeper.hasEth,false);
  for (const a of Object.values(accounts)) assert.ok(!JSON.stringify(result).includes(a));
});
test("funding report fails closed on stale data, block or balance disagreement and missing roles",async()=>{
  await assert.rejects(funding(accounts,fixture({differentData:true}),time),/data mismatch/);
  await assert.rejects(funding(accounts,fixture({fork:true}),time),/block mismatch/);
  await assert.rejects(funding(accounts,fixture({stale:true}),time),/stale/);
  await assert.rejects(funding({...accounts,owner:null},fixture(),time),/Four/);
});
