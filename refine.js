// V5 emits the amounts actually credited after sub-share dust has been removed.
// Earlier mines without MinerReward cannot prove a positive balance's breakdown.
const ABI = [
  "event MinerReward(uint256 indexed roundId, address indexed miner, uint256 gem, uint256 motherGem, uint256 motherHkt)",
  "event TokensClaimed(address indexed miner, uint256 payout, uint256 refineFee)",
  "function unrefinedOf(address) view returns (uint256)"
];
const PAGE = 950;
const PAGES_PER_REFRESH = 4;
const LOOKBACK = 7 * 86400; // Blocks. Older positions need a proven boundary or stay unknown.
const caches = new WeakMap();

async function page(provider, mine, iface, account, fromBlock, toBlock) {
  const seen = new Set();
  async function read(name, values) {
    const topics = iface.encodeFilterTopics(name, values);
    const logs = await provider.getLogs({address:mine, topics, fromBlock, toBlock});
    return logs.map(log => {
      const block = log.blockNumber, index = log.index ?? log.logIndex;
      const id = block + ":" + index;
      if (log.removed || log.address.toLowerCase() !== mine.toLowerCase() ||
          !Number.isSafeInteger(block) || block < fromBlock || block > toBlock ||
          !Number.isSafeInteger(index) || index < 0 || seen.has(id)) throw Error("Invalid reward history");
      seen.add(id);
      const args = iface.decodeEventLog(name, log.data, log.topics);
      if (args.miner !== account) throw Error("Unexpected miner");
      return {block, index, amount:name === "TokensClaimed" ? null : args.gem + args.motherGem};
    });
  }
  const [claims, rewards] = await Promise.all([
    read("TokensClaimed", [account]), read("MinerReward", [null, account])
  ]);
  // Log index orders transactions in the same block, even when the RPC returns
  // the two sets out of order. Each successful claim clears the entire position.
  const events = claims.concat(rewards).sort((a,b) => b.block - a.block || b.index - a.index);
  let principal = 0n;
  for (const event of events) {
    if (event.amount === null) return {principal, complete:true};
    principal += event.amount;
  }
  return {principal, complete:false};
}

function split({principal, complete, gross}) {
  if (!complete || !principal) return null;
  // Share conversion rounds down. Cap the nominal basis to the backed balance.
  const unrefined = principal < gross ? principal : gross;
  return {unrefined, refined:gross - unrefined};
}

async function recover(entry, {ethers, provider, mine, account, gross, fromBlock}) {
  const head = await provider.getBlock("latest");
  if (!Number.isSafeInteger(head?.number) || head.number < (fromBlock ?? 0) ||
      !ethers.isHexString(head.hash, 32)) return null;
  const high = head.number;
  const floor = Math.max(fromBlock ?? 0, high - LOOKBACK + 1);
  const iface = new ethers.Interface(ABI);
  // The cache covers a contiguous suffix only. Long absences restart the scan.
  const gap = high - entry.history?.high;
  const previous = gap >= 0 && gap <= PAGE ? entry.history : null;
  let low, principal, complete, pages = PAGES_PER_REFRESH;
  if (previous?.high === high) {
    if (previous.hash !== head.hash) {
      delete entry.history;
      return null;
    }
    if (previous.gross !== gross) return null;
    if (previous.complete || previous.low <= floor) return split(previous);
    ({low, principal, complete} = previous);
  } else {
    // Check the wallet's gross balance and cached anchor while loading the
    // newest page. A recent claim saves all older requests.
    low = previous ? previous.high + 1 : Math.max(floor, high - PAGE + 1);
    const data = iface.encodeFunctionData("unrefinedOf", [account]);
    const [raw, anchor, latest] = await Promise.all([
      provider.call({to:mine, data, blockTag:high}),
      previous && provider.getBlock(previous.high),
      page(provider, mine, iface, account, low, high)
    ]);
    pages--;
    if (previous && anchor?.hash !== previous.hash) {
      delete entry.history;
      return null;
    }
    const [observed] = iface.decodeFunctionResult("unrefinedOf", raw);
    if (observed !== gross) return null;
    principal = latest.principal;
    complete = latest.complete || low === fromBlock;
    if (previous && !complete) {
      low = previous.low;
      principal += previous.principal;
      complete = previous.complete;
    }
  }

  if (!complete) {
    const older = [];
    for (let end = low - 1; end >= floor && pages-- > 0; end -= PAGE) {
      const start = Math.max(floor, end - PAGE + 1);
      older.push(page(provider, mine, iface, account, start, end).then(result => ({...result, start})));
    }
    for (const result of await Promise.all(older)) {
      principal += result.principal;
      low = result.start;
      complete = result.complete || low === fromBlock;
      if (complete) break;
    }
  }

  // Do not commit a mixed-fork or partially failed scan.
  if ((await provider.getBlock(high))?.hash !== head.hash) return null;
  entry.history = {low, high, hash:head.hash, principal, complete, gross};
  return split(entry.history);
}

// fromBlock must be a trusted inclusive deployment bound. Without one, only
// TokensClaimed proves where to stop. A null result can be retried next poll.
export async function legacyRefineSplit({ethers, provider, mine, account, gross, fromBlock = null}) {
  try {
    if (typeof gross !== "bigint" || gross < 0n) return null;
    if (!gross) return {unrefined:0n, refined:0n};
    if (fromBlock != null && (!Number.isSafeInteger(fromBlock) || fromBlock < 0)) return null;
    mine = ethers.getAddress(mine);
    account = ethers.getAddress(account);
    if (!caches.has(provider)) caches.set(provider, new Map());
    const cache = caches.get(provider);
    const key = [mine, account, fromBlock].join("/");
    const entry = cache.get(key) ?? {};
    if (entry.pending) return entry.gross === gross ? await entry.pending : null;
    if (cache.size >= 32 && !cache.has(key)) cache.delete(cache.keys().next().value);
    cache.set(key, entry);
    entry.gross = gross;
    entry.pending = recover(entry, {ethers, provider, mine, account, gross, fromBlock});
    try { return await entry.pending; }
    finally { delete entry.pending; }
  } catch {
    return null;
  }
}
