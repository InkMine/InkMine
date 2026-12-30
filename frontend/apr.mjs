const DAY = 86400;
const INTERVAL = 4 * 3600;
export const APR_REFRESH_MS = 30 * 60 * 1000;
const MULTICALL = "0xcA11bde05977b3631167028862bE2a173976CA11";

// Split-pool mines only. Read all three denominators and cumulative counters
// at the same block. Neither a wallet nor individual claim history is needed.
function snapshotReader({ethers, rpc, mine, pool, chainId}) {
  const calls = [];
  function add(target, names) {
    const abi = names.map(name => "function "+name+"() view returns(uint256)");
    const contract = new ethers.Contract(target, abi, rpc);
    for (const name of names) calls.push([contract, name]);
  }
  add(mine.target, ["totalStaked", "totalStakingFundedUsdc", "stakingHoldUsdc",
    "unstreamedStakingUsdc", "totalUnrefined", "totalRefineFeesGem"]);
  add(pool.target, ["totalBurned", "totalFundedUsdc", "heldUsdc", "unstreamedUsdc", "startedAt"]);
  const local = Number(chainId) === 31337;
  if (!local) add(MULTICALL, ["getCurrentBlockTimestamp"]);
  const batch = !local && new ethers.Contract(MULTICALL, [
    "function aggregate3((address,bool,bytes)[]) payable returns ((bool,bytes)[])"
  ], rpc);
  const encoded = !local && calls.map(([c,name]) => [c.target, false, c.interface.encodeFunctionData(name)]);

  return async function read(blockTag, time) {
    let values;
    if (local) {
      if ((await rpc.getBlock(blockTag))?.timestamp !== time) throw Error("Missing block at sample time");
      values = await Promise.all(calls.map(([c,name]) => c[name]({blockTag})));
    } else {
      const results = await batch.aggregate3.staticCall(encoded, {blockTag});
      values = calls.map(([c,name], i) => c.interface.decodeFunctionResult(name, results[i][1])[0]);
      if (Number(values.pop()) !== time) throw Error("Unexpected sample timestamp");
    }
    const [staked, stakeFunds, stakeHeld, stakePending, unrefined, fees,
      burned, burnFunds, burnHeld, burnPending, startedAt] = values;
    // Held funds and the unvested part of each 24h stream have not earned
    // anything yet. Claims do not reduce these cumulative vested amounts.
    return {
      startedAt: Number(startedAt),
      stake: {principal:staked, vested:stakeFunds-stakeHeld-stakePending},
      burn: {principal:burned, vested:burnFunds-burnHeld-burnPending},
      refine: {principal:unrefined, vested:fees}
    };
  };
}

function period(kind, before, after, seconds, gemRate) {
  const principal = after?.[kind].principal ?? null;
  const start = before?.[kind].vested, end = after?.[kind].vested;
  const rewards = start != null && start >= 0n && end >= start ? end-start : null;
  const result = {principal, rewards, apr:null};
  if (rewards == null) return {...result, status:"unavailable"};
  if (principal === 0n) return {...result, status:"empty"};
  if (!seconds) return {...result, status:"new"};
  const inGem = kind === "refine";
  if (!inGem && !(gemRate > 0n)) return {...result, status:"no-quote"};
  // Both GEM and the test swap quote use token wei. USDC has 6 decimals.
  // Keep differences and products exact until the final display ratio.
  const numerator = rewards * (inGem ? 1n : gemRate) * BigInt(365 * DAY * 100);
  const denominator = principal * (inGem ? 1n : 1000000n) * BigInt(seconds);
  return {...result, status:"ready", apr:Number(numerator)/Number(denominator)};
}

// Headline: trailing 24h or the exact time since launch, using current balances.
// Points: up to six complete 4h intervals with each closing pool size.
// Both use the supplied current test quote. Times are Unix seconds, APR is %.
export async function loadApr(options) {
  const {rpc, chainId, gemRate} = options;
  const [network, head] = await Promise.all([rpc.send("eth_chainId", []), rpc.getBlock("latest")]);
  if (Number(network) !== Number(chainId) || !head) throw Error("APR network unavailable");
  const read = snapshotReader(options);
  const asOf = head.timestamp;
  const now = await read(head.number, asOf);
  const age = asOf - now.startedAt;
  if (!Number.isSafeInteger(age) || age < 0) throw Error("Invalid APR start time");
  const seconds = Math.min(age, DAY);
  const launch = {stake:{vested:0n}, burn:{vested:0n}, refine:{vested:0n}};
  // Ink produces one block per second. Never silently use a newer block when
  // archive state is missing or a local time jump broke this correspondence.
  // Before two points are possible, the headline needs only the current state.
  const buckets = seconds < 2*INTERVAL ? 0 : Math.floor(seconds/INTERVAL);
  const history = await Promise.all(Array.from({length:buckets}, async (_, i) => {
    const offset = (i+1)*INTERVAL;
    if (offset === age) return launch;
    if (offset > head.number) return null;
    try {
      const sample = await read(head.number-offset, asOf-offset);
      return sample.startedAt === now.startedAt ? sample : null;
    } catch {
      return null;
    }
  }));
  const baseline = age <= DAY ? launch : history.at(-1);
  const samples = [now, ...history];
  const report = {asOf, seconds};
  for (const kind of ["stake", "burn", "refine"]) {
    const points = history.map((before, i) => ({
      time: asOf-i*INTERVAL,
      apr: period(kind, before, samples[i], INTERVAL, gemRate).apr
    })).reverse();
    report[kind] = {...period(kind, baseline, now, seconds, gemRate), points};
  }
  return report;
}
