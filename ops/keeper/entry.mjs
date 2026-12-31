import {readFileSync} from "node:fs";
import {setDefaultResultOrder} from "node:dns";
import {inspect,service} from "./runtime.mjs";
import {evaluateInkAlerts} from "../../scripts/ink-alerts.mjs";
import {purchasePolicy,purchaseSchedule} from "../../scripts/purchase-window.mjs";

async function main() {
  const [flag,...extra]=process.argv.slice(2);
  if (extra.length) throw Error();
  setDefaultResultOrder("ipv4first");
  if(flag==="--self-test"){
    // Build assertions run locally before network access. Zero balances need no trade.
    const {GEM,QUOTRON}=purchasePolicy(JSON.parse(readFileSync(new URL("../../config/buy-policy.json",import.meta.url))));
    const state={mine:"0x"+"01".repeat(20),opening:"0x"+"02".repeat(20),
      amounts:{buyback:0n,prize:0n},purchaseStatus:[GEM.threshold,BigInt(GEM.required),0n,QUOTRON.threshold,BigInt(QUOTRON.required),0n]};
    const policy=purchaseSchedule(state);
    const sample={mode:"prelaunch",networkHealthy:false,quicknetHealthy:true};
    const first=evaluateInkAlerts(sample);
    const again=evaluateInkAlerts({...sample,networkHealthy:true},first.state);
    if(policy.GEM.eligible || policy.QUOTRON.eligible || first.status!=="critical" ||
        again.status!=="ok" || again.events[0]?.kind!=="recovered")throw Error();
    console.log("InkMine Keeper read-only self-test OK");
    return;
  }
  if(flag==="--probe"){
    const {health}=await inspect({config:{}});
    console.log(JSON.stringify(health));
    if(health.status!=="ok") process.exitCode=2;
    return;
  }
  if (flag!=="--service" || process.platform!=="linux" || process.getuid()===0) throw Error();
  process.umask(0o077);
  const stopped=new AbortController();
  for(const name of ["SIGTERM","SIGINT"]) process.once(name,()=>stopped.abort());
  await service({signal:stopped.signal});
}

main().catch(()=>{console.error("Keeper stopped. Verify the approved package and service configuration.");process.exitCode=1;});
