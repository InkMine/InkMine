import test from "node:test";
import assert from "node:assert/strict";
import {ethers} from "ethers";
import {loadApr} from "../frontend/apr.mjs";

const DAY = 86400, START = 1700000000;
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

test("new pools wait a full day without extrapolating partial-day rewards", async () => {
  const input = fixture(DAY-1, () => ({totalStakingFundedUsdc:USDC}));
  const r = await loadApr(input);
  assert.equal(r.seconds, DAY-1);
  for (const item of [r.stake, r.burn, r.refine]) {
    assert.equal(item.status,"warming");
    assert.equal(item.apr,null);
    assert.deepEqual(item.points,[]);
  }
  assert.equal(r.stake.rewards,USDC);
  assert.deepEqual(input.blocks,[DAY-1]);
});

test("only released USDC and redistributed GEM count, normalized by actual age", async () => {
  const input = fixture(1.5*DAY, t => ({
    totalStakingFundedUsdc:(t > DAY ? 25n : 10n)*USDC,
    stakingHoldUsdc:8n*USDC, unstreamedStakingUsdc:2n*USDC,
    totalFundedUsdc:(t > DAY ? 17n : 5n)*USDC, heldUsdc:3n*USDC, unstreamedUsdc:2n*USDC,
    totalRefineFeesGem:(t > DAY ? 30n : 15n)*GEM
  }));
  const r = await loadApr(input);
  assert.equal(r.seconds,1.5*DAY);
  assert.equal(r.stake.rewards,15n*USDC);
  assert.equal(r.burn.rewards,12n*USDC);
  assert.equal(r.refine.rewards,30n*GEM);
  assert.equal(r.stake.apr,730);
  assert.ok(Math.abs(r.burn.apr-1460) < 1e-10);
  assert.ok(Math.abs(r.refine.apr-1460/3) < 1e-10);
  assert.deepEqual(r.refine.points,[{time:START+1.5*DAY,apr:365}]);
});

test("the lookback is capped at one week and each day uses its closing pool balance", async () => {
  const input = fixture(9*DAY, t => ({
    totalStakingFundedUsdc:10n**40n + BigInt(t/DAY)*USDC,
    totalStaked:t < 6*DAY ? 2000n*GEM : 1000n*GEM
  }));
  const r = await loadApr(input);
  assert.equal(r.seconds,7*DAY);
  assert.equal(r.asOf,START+9*DAY);
  assert.equal(r.stake.rewards,7n*USDC);
  assert.equal(r.stake.principal,1000n*GEM);
  assert.equal(r.stake.apr,73);
  assert.deepEqual(r.stake.points.map(p=>p.apr),[36.5,36.5,36.5,73,73,73,73]);
  assert.deepEqual(r.stake.points.map(p=>p.time),[3,4,5,6,7,8,9].map(day=>START+day*DAY));
  assert.equal(r.refine.apr,0);
  assert.equal(input.blocks.length,8);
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
  assert.deepEqual(r.refine.points,[{time:START+DAY,apr:0}]);
  assert.ok(input.blocks.every(b=>b===DAY));
});

test("archive gaps and inconsistent block timestamps leave holes instead of invented APRs", async () => {
  const input = fixture(10*DAY, t => {
    if (t===3*DAY) throw Error("historical state pruned");
    return t===7*DAY ? {getCurrentBlockTimestamp:BigInt(START+t+1)} : {};
  });
  const r = await loadApr(input);
  assert.equal(r.burn.status,"unavailable");
  assert.equal(r.burn.apr,null);
  assert.equal(r.burn.rewards,null);
  assert.deepEqual(r.burn.points.map(p=>p.apr),[null,0,0,null,null,0,0]);
});

test("missing daily history does not hide a valid since-launch total", async () => {
  const input = fixture(2.5*DAY, t => {
    if (t < 2.5*DAY) throw Error("no archive");
    return {totalRefineFeesGem:15n*GEM};
  });
  const r = await loadApr(input);
  assert.equal(r.refine.apr,146);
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
