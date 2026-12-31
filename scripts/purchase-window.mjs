// The opening contract derives both counters from settled games and the mine's budget stamps. This local policy is a deployment check.
import {readFileSync} from "node:fs";
import {isDeepStrictEqual as same} from "node:util";
import {isAddress,ZeroAddress} from "ethers";

const valid=ok=>{if (!ok) throw Error("Invalid purchase policy or status");};
const exact=(obj,keys)=>obj && same(Object.keys(obj).sort(),keys.sort());
const keys=["GEM","QUOTRON"];

export function purchasePolicy(input) {
  valid(exact(input,["mode",...keys]) && input.mode==="rehearsal");
  return Object.fromEntries(keys.map(token=>{
    const rule=input[token];
    valid(exact(rule,["thresholdUsdc","settledRounds"]));
    const {thresholdUsdc,settledRounds}=rule;
    // Whole USDC may be JSON integers. Fractions must be decimal strings.
    valid((Number.isSafeInteger(thresholdUsdc) || typeof thresholdUsdc==="string") &&
      /^(0|[1-9][0-9]{0,4})(\.[0-9]{1,6})?$/.test(String(thresholdUsdc)));
    const [whole,fraction=""]=String(thresholdUsdc).split(".");
    const threshold=BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,"0"));
    valid(threshold>=10000n && threshold<=10000000000n && Number.isSafeInteger(settledRounds) &&
      settledRounds>=1 && settledRounds<=1440);
    return [token,{threshold,required:settledRounds}];
  }));
}

// Keep settlement and refund review available even if the local policy is
// missing or malformed. No purchase can pass that state.
let policy;
function localPolicy() {
  try {
    return policy??=purchasePolicy(JSON.parse(readFileSync(new URL("../config/buy-policy.json",import.meta.url))));
  } catch { throw Error("Invalid local purchase policy"); }
}

export function purchaseSchedule(state) {
  const rules=localPolicy();
  const values=state.purchaseStatus;
  valid(isAddress(state.opening) && state.opening!==ZeroAddress && state.opening!==state.mine &&
    Array.isArray(values) && values.length===6 &&
    values.every(v=>typeof v==="bigint" && v>=0n && v<(1n<<256n)));
  const result={};
  for (const [i,token] of keys.entries()) {
    const [threshold,required,count]=values.slice(i*3,i*3+3);
    if (threshold!==rules[token].threshold || required!==BigInt(rules[token].required))
      throw Error("On-chain purchase policy mismatch");
    const pending=state.amounts[i===0?"buyback":"prize"];
    valid(typeof pending==="bigint" && pending>=0n && Number.isSafeInteger(Number(count)));
    const reason=!pending?"idle":pending>=threshold?"amount":count>=required?"rounds":"accumulating";
    result[token]={eligible:reason==="amount" || reason==="rounds",reason,
      pendingRaw:String(pending),thresholdRaw:String(threshold),
      requiredRounds:Number(required),settledRounds:Number(count)};
  }
  return result;
}
