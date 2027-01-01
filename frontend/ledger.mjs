// USDC (6 decimals) is currency0, HKT (18 decimals) is currency1.
// A public Uniswap v4 pool id is not a signing credential.
export const HKT_POOL = "0xf0b0751f8b4cc7778bd8238a1eeb50537137a82b0c78161b4a812c6a2216dbed";
export const STATE_VIEW = "0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990";
export function hktPrice(sqrtPrice) {
  if (sqrtPrice <= 0n) throw Error("No active market");
  return 1e12 * (2 ** 96 / Number(sqrtPrice)) ** 2;
}

// Keep the progress display below one until the full threshold is actually met.
export function quotron(value, cap = false) {
  const unit = 10n ** 18n;
  if (cap && value > unit) value = unit;
  return (value / unit) + "." + String(value % unit / 10n ** 12n).padStart(6, "0");
}

export function rewardQuote(gem, hkt, gemRate, hktRate) {
  if (!gemRate || !hktRate) return null;
  const payout = balance => balance * 8000n / 10000n;
  return Number(payout(gem)) / Number(gemRate) + Number(payout(hkt)) / Number(hktRate);
}

// The contract alone advances the window, including idle windows.
export function phase(clock, now) {
  const left = clock.processing ? 0 : Math.max(0, clock.end - now);
  return {left, seconds:Math.ceil(left/1000), status:clock.processing ? "Settling" :
    left > 0 ? "Open" : "Confirming"};
}

// A local countdown reaching zero does not prove that a funded round closed.
// Only use facts from the same on-chain snapshot for settlement actions.
export function roundSettlement(s, due) {
  if (!s?.active || s.archive || s.stale) return null;
  const button = name => s.account ? name : "Connect to settle";
  if (s.processing) return {
    status: s.refunding ? "Refunding" : "Settling",
    label: s.refunding ? "Refunds in progress" : "Settlement in progress",
    guide: s.refunding ? "Finish refunds, then claim rewards." : "Process the next batch.",
    button: button("Continue settlement")
  };
  if (!s.awaiting || !s.mineBeacon || !Number.isSafeInteger(due) ||
      !Number.isSafeInteger(s.now) || !Number.isSafeInteger(s.timeout) || s.timeout < 0) return null;
  if (s.now < due) return {
    status: "Quicknet", label: "Quicknet due in " + (due - s.now) + "s",
    guide: "Entries closed · Waiting for beacon #" + s.mineBeacon
  };
  // The final second is inclusive in _verify. No proof has been verified yet.
  const left = due + s.timeout - s.now;
  if (left >= 0) return {
    status: "Proof due", label: "Awaiting proof submission",
    guide: left ? "Anyone can submit the proof · " + left + "s left" : "Proof window closing",
    button: button("Submit Quicknet proof #" + s.mineBeacon)
  };
  return {
    status: "Refund due", label: "Proof expired · Refund available",
    guide: "Void the round, then use Claim rewards.",
    button: button("Void & refund round")
  };
}

export function earnings(row, settled, swap) {
  if (row.voided) return {gem:0n,hkt:0n};
  if (!settled) return {};
  const gem = settled.roundReward + settled.motherlodePaid;
  if (!row.budget) return {gem,hkt:settled.motherlodeHktPaid};
  if (!row.allocated || !swap || swap.usdcSpent < row.budget) return {gem};
  return {gem,hkt:settled.motherlodeHktPaid + swap.hktBought * row.budget / swap.usdcSpent};
}

// Locate settlement by the scheduled beacon, then use only the mined event and
// its block timestamp. Windows with no participation never produce ledger rows.
export async function enrichRows(rpc, mine, rows, beaconTime) {
  const pending = rows.filter(r=>!r.time || r.hkt == null);
  if (!pending.length) return;
  const tip = await rpc.getBlock("latest");
  const types = ["RoundSettled","RoundVoided","HktBought"].map(n=>mine.interface.getEvent(n).topicHash);
  const groups = [];
  for (const row of pending.slice().sort((a,b)=>Number(a.beacon)-Number(b.beacon))) {
    const block = Math.max(0,tip.number - (tip.timestamp - beaconTime(row.beacon)));
    const from = Math.max(0,block - 12);
    const to = Math.min(tip.number,block + 520);
    const group = groups.at(-1);
    if (group && to - group.from < 950) {
      group.to = to;
      group.rows.push(row);
    } else groups.push({from,to,rows:[row]});
  }
  async function load(group) {
    const logs = await rpc.getLogs({address:mine.target,topics:[types],fromBlock:group.from,toBlock:group.to});
    const events = logs.map(log=>({log,...mine.interface.parseLog(log)}));
    await Promise.all(group.rows.map(async row=>{
      const index = events.findIndex(e=>e.name === (row.voided ? "RoundVoided" : "RoundSettled") && Number(e.args.roundId) === row.id);
      if (index < 0) return;
      const result = events[index];
      // The mine buys the entire pending HKT budget. In the mock adapter
      // each micro-USDC maps to an exact integer number of token base units.
      const swap = events.slice(index+1).find(e=>e.name === "HktBought");
      Object.assign(row,earnings(row,result.args,swap?.args));
      row.tx = result.log.transactionHash;
      row.time = (await rpc.getBlock(result.log.blockNumber)).timestamp;
    }));
  }
  for (let i=0;i<groups.length;i+=3) await Promise.all(groups.slice(i,i+3).map(load));
}
