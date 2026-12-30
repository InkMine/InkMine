import test from "node:test";
import assert from "node:assert/strict";
import {ethers} from "ethers";
import {loadApr, APR_REFRESH_MS} from "../frontend/apr.mjs";

const DAY = 86400, START = 1700000000;
const INTERVAL = 4*3600;
const GEM = 10n**18n, USDC = 10n**6n;
const mine = {target:ethers.getAddress(ethers.toBeHex(1,20))};
const pool = {target:ethers.getAddress(ethers.toBeHex(2,20))};
const multicall = "0xcA11bde05977b3631167028862bE2a173976CA11";
const aggregate = new ethers.Interface([
  "function aggregate3((address,bool,bytes)[]) payable returns ((bool,bytes)[])"
]);
const defaults = {
  totalStaked:1000n*GEM, totalStakingFundedUsdc:0n, stakingHoldUsdc:0n, unstreamedStakingUsdc:0n,
  totalUnrefined:1500n*GEM, totalRefineFeesGem:0n, totalBurned:400n*GEM,
  totalFundedUsdc:0n, heldUsdc:0n, unstreamedUsdc:0n, startedAt:BigInt(START),
  getCurrentBlockTimestamp:0n
};
const views = new ethers.Interface(Object.keys(defaults).map(n=>"function "+n+"() view returns(uint256)"));
const onPool = ["totalBurned","totalFundedUsdc","heldUsdc","unstreamedUsdc","startedAt"];

// Exercise the real ethers encoders, including the nested Multicall results.
function fixture(age, state = () => ({}), chainId = 763373) {
  const blocks = [];
  const rpc = {
    send: async method => {
      assert.equal(method, "eth_chainId");
      return ethers.toQuantity(chainId);
    },
    getBlock: async tag => {
      const number = tag === "latest" ? age : tag;
      return {number, timestamp:START + number};
    },
    call: async ({to, data, blockTag}) => {
      assert.ok(Number.isSafeInteger(blockTag));
      blocks.push(blockTag);
      const fields = {...defaults, getCurrentBlockTimestamp:BigInt(START+blockTag), ...state(blockTag)};
      function read(address, calldata) {
        const {name} = views.getFunction(calldata);
        const target = onPool.includes(name) ? pool.target :
          name === "getCurrentBlockTimestamp" ? multicall : mine.target;
        assert.equal(address, target);
        return views.encodeFunctionResult(name, [fields[name]]);
      }
      if (chainId === 31337) return read(to,data);
      assert.equal(to,multicall);
      const [calls] = aggregate.decodeFunctionData("aggregate3",data);
      const results = calls.map(([address,,calldata])=>[true,read(address,calldata)]);
      return aggregate.encodeFunctionResult("aggregate3",[results]);
    }
  };
  return {ethers,rpc,mine,pool,chainId,gemRate:2n*GEM,blocks};
}

test("the first positive second counts, with no chart reads before there are two intervals", async () => {
  assert.equal(APR_REFRESH_MS,1800000);
  const input = fixture(1, () => ({totalStakingFundedUsdc:1n}));
  const r = await loadApr(input);
  assert.equal(r.seconds,1);
  for (const item of [r.stake, r.burn, r.refine]) {
    assert.equal(item.status,"ready");
    assert.deepEqual(item.points,[]);
  }
  assert.equal(r.stake.rewards,1n);
  assert.ok(Math.abs(r.stake.apr-6.3072) < 1e-10);
  assert.equal(r.burn.apr,0);
  assert.equal(r.refine.apr,0);
  assert.deepEqual(input.blocks,[1]);
});

test("the deployment block itself does not divide by zero", async () => {
  const r = await loadApr(fixture(0));
  assert.equal(r.seconds,0);
  assert.equal(r.stake.apr,null);
  assert.equal(r.stake.status,"new");
});

test("only released USDC and redistributed GEM count, normalized by actual age", async () => {
  const input = fixture(DAY/4, () => ({
    totalStakingFundedUsdc:25n*USDC,
    stakingHoldUsdc:8n*USDC, unstreamedStakingUsdc:2n*USDC,
    totalFundedUsdc:17n*USDC, heldUsdc:3n*USDC, unstreamedUsdc:2n*USDC,
    totalRefineFeesGem:30n*GEM
  }));
  const r = await loadApr(input);
  assert.equal(r.seconds,DAY/4);
  assert.equal(r.stake.rewards,15n*USDC);
  assert.equal(r.burn.rewards,12n*USDC);
  assert.equal(r.refine.rewards,30n*GEM);
  assert.ok(Math.abs(r.stake.apr-4380) < 1e-10);
  assert.ok(Math.abs(r.burn.apr-8760) < 1e-10);
  assert.ok(Math.abs(r.refine.apr-2920) < 1e-10);
  assert.deepEqual(input.blocks,[DAY/4]);
});

test("only the past 24h count and each 4h interval uses its closing pool balance", async () => {
  const input = fixture(9*INTERVAL, t => ({
    totalStakingFundedUsdc:10n**40n + BigInt(t/INTERVAL)*USDC,
    totalStaked:t < 6*INTERVAL ? 2000n*GEM : 1000n*GEM
  }));
  const r = await loadApr(input);
  assert.equal(r.seconds,DAY);
  assert.equal(r.asOf,START+9*INTERVAL);
  assert.equal(r.stake.rewards,6n*USDC);
  assert.equal(r.stake.principal,1000n*GEM);
  assert.ok(Math.abs(r.stake.apr-438) < 1e-10);
  assert.deepEqual(r.stake.points.map(p=>Math.round(p.apr)),[219,219,438,438,438,438]);
  assert.deepEqual(r.stake.points.map(p=>p.time),[4,5,6,7,8,9].map(i=>START+i*INTERVAL));
  assert.equal(r.refine.apr,0);
  assert.equal(input.blocks.length,7);
});

test("missing quotes, empty positions and true zero yield are distinct on Anvil", async () => {
  const input = fixture(DAY, () => ({totalBurned:0n,heldUsdc:USDC,totalFundedUsdc:USDC}),31337);
  const r = await loadApr({...input,gemRate:0n});
  assert.equal(r.stake.status,"no-quote");
  assert.equal(r.stake.apr,null);
  assert.equal(r.burn.status,"empty");
  assert.equal(r.burn.apr,null);
  assert.equal(r.refine.status,"ready");
  assert.equal(r.refine.apr,0);
  assert.deepEqual(r.refine.points.map(p=>p.apr),[0,0,0,0,0,0]);
  assert.deepEqual(new Set(input.blocks),new Set([1,2,3,4,5,6].map(i=>i*INTERVAL)));
});

test("archive gaps and inconsistent block timestamps leave holes instead of invented APRs", async () => {
  const input = fixture(10*INTERVAL, t => {
    if (t===4*INTERVAL) throw Error("historical state pruned");
    return t===7*INTERVAL ? {getCurrentBlockTimestamp:BigInt(START+t+1)} : {};
  });
  const r = await loadApr(input);
  assert.equal(r.burn.status,"unavailable");
  assert.equal(r.burn.apr,null);
  assert.equal(r.burn.rewards,null);
  assert.deepEqual(r.burn.points.map(p=>p.apr),[null,0,null,null,0,0]);
});

test("missing chart data does not hide a valid since-launch total", async () => {
  const input = fixture(2.5*INTERVAL, t => {
    if (t < 2.5*INTERVAL) throw Error("no archive");
    return {totalRefineFeesGem:15n*GEM};
  });
  const r = await loadApr(input);
  assert.ok(Math.abs(r.refine.apr-876) < 1e-10);
  assert.deepEqual(r.refine.points.map(p=>p.apr),[null,null]);
});

test("declining counters never produce a negative yield and do not affect other pools", async () => {
  const input = fixture(8*DAY, t => ({totalStakingFundedUsdc:t < 8*DAY ? 1n : 0n}));
  const r = await loadApr(input);
  assert.equal(r.stake.status,"unavailable");
  assert.equal(r.stake.apr,null);
  assert.equal(r.stake.points.at(-1).apr,null);
  assert.equal(r.refine.status,"ready");
  assert.equal(r.burn.status,"ready");
});

test("refuse another network or an unreadable head so the caller can retry", async () => {
  await assert.rejects(loadApr({...fixture(DAY),chainId:31337}),/network unavailable/);
  await assert.rejects(loadApr(fixture(DAY, () => {throw Error("head unavailable");})), /head unavailable/);
});
