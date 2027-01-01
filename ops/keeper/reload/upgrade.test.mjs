// Offline integration checks only. No subprocess, service change, credential, live state or RPC access.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {id,getAddress,toBeHex} from "ethers";
import {policyFor} from "../production/engine.mjs";
import {createBridge,pinnedSpec,reviewedMine,reviewedRuntime} from "./bridge.mjs";
import {wrapService} from "./compose.mjs";
const source=path=>readFileSync(new URL(path,import.meta.url),"utf8").replaceAll("\r\n","\n");
const address=n=>getAddress(toBeHex(n,20));
const policy=policyFor({chainId:57073,mine:reviewedMine,
 keeper:"0xD7F59904C285779A272C10d4557ED3ed74F8599b",gem:"0x950001ef0f9CaCD550BE41016f6cD65b26b7C8C8",
 adapter:address(2),vault:address(3),autoMiner:address(4),
 hashes:Object.fromEntries(["gem","mine","vault","adapter","autoMiner"].map(k=>[k,id(k)])),
 market:{launchId:"8",poolId:"0xd083fabc5374a84d4cbb7f9711c160e4e7f3a6d7e6416111944ef97d8d30bc10"}});
const spec={chainId:57073,mine:reviewedMine,factory:address(5),factoryHash:reviewedRuntime,reviewed:true};
function harness(){
 const a={spec,now:1000,attempts:0,primary:0,reload:0,unavailable:false,warning:false,revoked:false};
 const run=createBridge({policy,spec,authorized:()=>a.spec,verify:async(p,s)=>{
   assert.deepEqual(p,policy);assert.deepEqual(s,spec);
   a.attempts++;
   if(a.unavailable)throw Error("RPC disagreement");
   if(a.revoked)a.spec=null;
  },
  primary:async()=>{a.primary++;return {status:"idle"};},
  candidate:()=>async({reloadAllowed})=>{
   a.reload++;
   if(a.revokeDuringReview)a.spec=null;
   if(!reloadAllowed())return {status:"idle",reloadWarning:"RELOAD_DISABLED"};
   return a.warning?{status:"idle",reloadWarning:"RELOAD_REVIEW"}:{status:"simulated"};
  }});
 a.run=()=>run({policy,now:()=>a.now});
 return a;
}
test("only the independently reviewed factory runtime and mine can be pinned",()=>{
 assert.deepEqual(pinnedSpec(spec,policy),spec);
 for(const patch of [{factoryHash:id("other")},{reviewed:false},{chainId:1},{mine:address(2)},{factory:address(4)}]){
  assert.throws(()=>pinnedSpec({...spec,...patch},policy));
 }
});
test("missing authorization, kill switch or altered marker keeps the original queue working",async()=>{
 const a=harness();
 for(const invalid of [null,undefined,{...spec,factory:address(9)},{...spec,reviewed:false}]){
  a.spec=invalid;
  assert.equal((await a.run()).reloadEnabled,false);
 }
 assert.deepEqual([a.primary,a.reload,a.attempts],[4,0,0]);
 a.spec=spec;
 assert.equal((await a.run()).reloadEnabled,true);
 assert.equal((await a.run()).reloadEnabled,true);
 a.spec=null;
 assert.equal((await a.run()).reloadEnabled,false);
 a.spec=spec;
 await a.run();
 assert.deepEqual([a.primary,a.reload,a.attempts],[5,3,2]);
});
test("dual-provider failure and mid-verification revocation do not activate reload",async()=>{
 const a=harness();
 a.unavailable=true;
 assert.equal((await a.run()).reloadEnabled,false);
 a.unavailable=false;
 assert.equal((await a.run()).reloadEnabled,false);
 assert.deepEqual([a.primary,a.reload,a.attempts],[2,0,1]);
 a.now+=31;a.revoked=true;
 assert.equal((await a.run()).reloadEnabled,false);
 assert.deepEqual([a.primary,a.reload,a.attempts],[3,0,2]);
});
test("overlap is rejected and a changed deployment forces re-verification",async()=>{
 const a=harness();
 a.warning=true;
 const [res,busy]=await Promise.all([a.run(),a.run()]);
 assert.equal(busy.reason,"BUSY");assert.equal(res.reloadEnabled,false);
 a.warning=false;
 assert.equal((await a.run()).reloadEnabled,false);
 a.now+=30;
 assert.equal((await a.run()).reloadEnabled,true);
 assert.deepEqual([a.primary,a.reload,a.attempts],[1,2,2]);
});
test("revocation at the last authorization check disables reload and requires fresh verification",async()=>{
 const a=harness();
 a.revokeDuringReview=true;
 const cancelled=await a.run();
 assert.equal(cancelled.reloadEnabled,false);
 assert.equal(cancelled.reloadWarning,"RELOAD_DISABLED");
 a.revokeDuringReview=false;a.spec=spec;
 assert.equal((await a.run()).reloadEnabled,true);
 assert.equal(a.attempts,2);
});
test("in-memory wrapper preserves one signer and removes all initialization branches",()=>{
 const original=source("../production/service.mjs");
 const next=wrapService(original,spec);
 assert.equal(next.split("serviceSigner(policy.deployment.keeper)").length,2);
 assert.equal(next.split("eth_sendRawTransaction").length,2);
 assert(!/initializeKeeperJournal|approved-baseline|--initialize|--prepare/.test(next));
 assert(next.includes("reload-authorized.json")&&next.includes("--verify-factory")&&next.includes("--preflight-upgrade"));
 assert(wrapService(original,null).includes("check(reloadPin!==null)"));
 assert.throws(()=>wrapService(original+" ",spec));
});
test("switch preserves the service and journal and requires two interactive approvals",()=>{
 const sh=source("./upgrade.sh"),ps=source("./Upgrade-Vps.ps1");
 assert(!/systemctl (enable|disable|daemon-reload)|systemd-creds|--initialize|--service/.test(sh));
 assert(!/(?:cp|mv|rm|install|touch) [^\n]*\$journal/.test(sh));
 const order=['check_candidate --verify-factory','read -r -p','systemctl stop "$svc"','flock -n 8',
   'check_candidate "--preflight-$mode"','replace_runner "$candidate"\n  [[ $(digest "$runner")','start=$(date +%s)','systemctl start "$svc"\nfor attempt'];
 let offset=0;
 for(const text of order){
  const pos=sh.indexOf(text,offset);
  assert(pos>=offset,text);offset=pos+text.length;
 }
 assert(sh.includes('$(digest "$journal") == "$before"'));
 assert(sh.includes('if [[ $mode == upgrade ]]; then touch "$etc/disable-reload"'));
 assert(ps.includes("StrictHostKeyChecking=yes")&&ps.includes("[switch]$CheckOnly"));
 assert(ps.indexOf("Read-Host")<ps.indexOf("& $ssh")&&ps.indexOf("if ($CheckOnly)")<ps.indexOf("& $ssh"));
});

test("the installed heartbeat must match the switch mode, start time and approved factory",()=>{
 const sh=source("./upgrade.sh");
 const entry=sh.match(/\/usr\/bin\/node -e '([^']+)' "\$state\/health\.json" "\$start" "\$mode" "\$marker"; then/);
 assert(entry,"Heartbeat command must pass both mode and authorization path");
 const health={at:41,block:40,status:"idle",nonce:8};
 const reload={...health,reloadEnabled:true,reloadFactory:spec.factory};
 function check(mode,report){
  const logs=[];
  runInNewContext(entry[1],{
   require:name=>{
    assert.equal(name,"fs");
    return {readFileSync:path=>JSON.stringify(path==="health"?report:spec)};
   },
   process:{argv:["node","health","40",mode,"marker"],exit:()=>{throw Error("Rejected");}},
   console:{log:line=>logs.push(JSON.parse(line))}
  });
  return logs[0];
 }
 assert.equal(check("upgrade",reload).factory,spec.factory);
 assert.equal(check("rollback",health).reload,false);
 for(const [mode,report] of [["rollback",reload],["upgrade",health],["upgrade",{...reload,at:39}],
  ["upgrade",{...reload,reloadFactory:address(8)}],["upgrade",{...reload,reloadEnabled:false}],[undefined,health]]){
  assert.throws(()=>check(mode,report),/Rejected/);
 }
});
