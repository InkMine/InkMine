import test from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";
import { legacyRefineSplit } from "../frontend/refine.mjs";

const iface = new ethers.Interface([
  "event MinerReward(uint256 indexed roundId, address indexed miner, uint256 gem, uint256 motherGem, uint256 motherHkt)",
  "event TokensClaimed(address indexed miner, uint256 payout, uint256 refineFee)",
  "function unrefinedOf(address) view returns (uint256)"
]);
const mine = ethers.getAddress("0x" + "ab".repeat(20));
const account = ethers.getAddress("0x" + "cd".repeat(20));
const other = ethers.getAddress("0x" + "ef".repeat(20));
const hash = n => ethers.zeroPadValue(ethers.toBeHex(n), 32);
function fixture(height = 100) {
  const provider = {
    height, logs:[], reads:[], blocks:[], calls:[], totals:new Map([[account, 100n]]),
    async getBlock(tag) {
      this.blocks.push(tag);
      const number = tag === "latest" ? this.height : tag;
      return {number, hash:hash(number + (this.fork ?? 0))};
    },
    async call(req) {
      this.calls.push(req);
      const [who] = iface.decodeFunctionData("unrefinedOf", req.data);
      return iface.encodeFunctionResult("unrefinedOf", [this.totals.get(who)]);
    },
    async getLogs(filter) {
      this.reads.push(filter);
      const {address, topics, fromBlock, toBlock} = filter;
      return this.logs.filter(log => log.address === address && log.blockNumber >= fromBlock &&
        log.blockNumber <= toBlock && topics.every((t, i) => t == null || t === log.topics[i]));
    }
  };
  function emit(name, blockNumber, index, args) {
    const event = iface.encodeEventLog(name, args);
    provider.logs.push({address:mine, blockNumber, index, ...event});
  }
  const reward = (b,i,gem,mother=0n,who=account) => emit("MinerReward", b,i,[b,who,gem,mother,789n]);
  const claim = (b,i,who=account) => emit("TokensClaimed", b,i,[who,998n,2n]);
  const read = (options = {}) => legacyRefineSplit({
    ethers, provider, mine, account, gross:provider.totals.get(account), fromBlock:10, ...options
  });
  return {provider, read, reward, claim};
}

test("filters by indexed miner and uses the last claim's block and log index", async () => {
  const {provider, read, reward, claim} = fixture(10000);
  reward(9999, 3, 20n, 3n);
  reward(9999, 0, 51n);
  claim(9999, 2);
  claim(9998, 5);
  reward(10000, 0, 8n, 2n);
  reward(10000, 1, 555n, 0n, other);
  claim(10000, 2, other);
  assert.deepEqual(await read({fromBlock:null}), {unrefined:33n, refined:67n});
  assert.equal(provider.reads.length, 2);
  const wallet = ethers.zeroPadValue(account, 32);
  assert.deepEqual(provider.reads.map(f => f.topics), [
    [iface.getEvent("TokensClaimed").topicHash, wallet],
    [iface.getEvent("MinerReward").topicHash, null, wallet]
  ]);
  assert.ok(provider.reads.every(f => f.address === mine && f.fromBlock === 9051 && f.toBlock === 10000));
  assert.equal(provider.calls[0].blockTag, 10000);
  assert.equal(provider.calls[0].to, mine);
});

test("trusted bound is inclusive, unknown bound requires a claim, older mines stay unknown", async () => {
  const {read, reward} = fixture();
  reward(9, 0, 255n);
  reward(10, 0, 38n);
  assert.deepEqual(await read(), {unrefined:38n, refined:62n});
  assert.equal(await read({fromBlock:undefined}), null);
  assert.equal(await read({fromBlock:null}), null);
  assert.equal(await read({fromBlock:101}), null);
  assert.equal(await read({fromBlock:-1}), null);
  assert.equal(await fixture().read(), null);
});

test("keeps bigint precision and caps nominal principal at backed gross for rounding", async () => {
  const {provider, read, reward} = fixture();
  const principal = 2n ** 82n + 5n;
  provider.totals.set(account, principal - 1n);
  reward(90, 1, principal - 20n, 20n);
  assert.deepEqual(await read(), {unrefined:principal - 1n, refined:0n});
  provider.height++;
  provider.totals.set(account, principal + 1n);
  assert.deepEqual(await read(), {unrefined:principal, refined:1n});
});

test("zero balance is free, concurrent reads share one scan, cache is per wallet and mine", async () => {
  const {read, reward, provider} = fixture();
  assert.deepEqual(await read({gross:0n}), {unrefined:0n, refined:0n});
  assert.deepEqual(provider.blocks, []);
  reward(99, 0, 31n);
  reward(99, 1, 41n, 0n, other);
  provider.totals.set(other, 100n);
  const result = {unrefined:31n, refined:69n};
  assert.deepEqual(await Promise.all([read(), read(), read({gross:5n})]), [result, result, null]);
  assert.deepEqual(await read(), result);
  assert.equal(provider.reads.length, 2);
  assert.equal(provider.calls.length, 1);
  assert.deepEqual(await read({account:other}), {unrefined:41n, refined:59n});
  assert.equal(await read({mine:other}), null);
});

test("backfills bounded non-overlapping pages across refreshes, then follows new claims", async () => {
  const {provider, read, reward, claim} = fixture(6000);
  reward(25, 0, 55n);
  claim(1000, 0);
  reward(1000, 1, 12n);
  reward(2200, 0, 4n);
  reward(2201, 0, 1n);
  reward(6000, 0, 3n);
  assert.equal(await read(), null);
  assert.equal(provider.reads.length, 8);
  provider.height = 6004;
  reward(6004, 1, 7n);
  assert.deepEqual(await read(), {unrefined:27n, refined:73n});
  assert.deepEqual(provider.reads.filter((_, i) => i%2 === 0).map(f => [f.fromBlock, f.toBlock]), [
    [5051,6000],[4101,5050],[3151,4100],[2201,3150],[6001,6004],[1251,2200],[301,1250],[10,300]
  ]);
  provider.height++;
  claim(6005, 1);
  reward(6005, 3, 11n);
  assert.deepEqual(await read(), {unrefined:11n, refined:89n});
  assert.equal(provider.reads.length, 18);
});

test("RPC failure, removed/duplicate logs and a mismatched wallet batch never produce a split", async () => {
  const {read, reward, provider} = fixture();
  reward(99, 0, 5n);
  const getLogs = provider.getLogs;
  provider.getLogs = async () => { throw Error("offline"); };
  assert.equal(await read(), null);
  provider.getLogs = getLogs;
  provider.logs[0].removed = true;
  assert.equal(await read(), null);
  provider.logs[0].removed = false;
  provider.logs.push(provider.logs[0]);
  assert.equal(await read(), null);
  provider.logs.pop();
  assert.equal(await read({gross:99n}), null);
  assert.deepEqual(await read(), {unrefined:5n, refined:95n});
});

test("retry after a failed older page reuses only the previously verified suffix", async () => {
  const {read, reward, provider} = fixture(6000);
  reward(11, 0, 15n);
  reward(2199, 0, 1n);
  reward(6000, 0, 10n);
  assert.equal(await read(), null);
  provider.height++;
  reward(6001, 0, 7n);
  const getLogs = provider.getLogs;
  provider.getLogs = async function (filter) {
    if (filter.fromBlock === 301) throw Error("timeout");
    return getLogs.call(this, filter);
  };
  assert.equal(await read(), null);
  provider.getLogs = getLogs;
  provider.reads = [];
  provider.height++;
  assert.deepEqual(await read(), {unrefined:33n, refined:67n});
  assert.equal(provider.reads[0].fromBlock, 6001);
  assert.ok(provider.reads.every(f => f.toBlock <= 2200 || f.fromBlock >= 6001));
});

test("unknown start stays pending until a new claim gives a provable boundary", async () => {
  const {read, reward, claim, provider} = fixture();
  reward(80, 0, 51n);
  assert.equal(await read({fromBlock:null}), null);
  assert.equal(await read({fromBlock:null}), null);
  assert.equal(provider.reads.length, 2);
  provider.height++;
  claim(101, 0);
  reward(101, 1, 15n);
  assert.deepEqual(await read({fromBlock:null}), {unrefined:15n, refined:85n});
  assert.equal(provider.reads[2].fromBlock, 101);
});

test("rejects changed block hashes during a scan and invalidates orphaned cache", async () => {
  const {provider, read, reward} = fixture();
  reward(99, 0, 8n);
  const getBlock = provider.getBlock;
  provider.getBlock = async tag => tag === "latest" ? getBlock.call(provider, tag) : {number:tag, hash:hash(999)};
  assert.equal(await read(), null);
  provider.getBlock = getBlock;
  assert.deepEqual(await read(), {unrefined:8n, refined:92n});
  provider.logs = [];
  provider.fork = 100;
  provider.height++;
  reward(100, 1, 54n);
  assert.equal(await read(), null);
  assert.deepEqual(await read(), {unrefined:54n, refined:46n});
});
