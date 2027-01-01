// Offline regression harness. Evaluate only the embedded JS validators and isolated Bash
// branches. No caller environment, SSH, real sleep, installer, user account or network.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {runInNewContext} from "node:vm";

const file=name=>readFileSync(new URL(name,import.meta.url),"utf8").replaceAll("\r\n","\n");
const source=file("./resume.sh");
function fragment(start,stop){
 const at=source.indexOf(start);
 const end=stop===undefined?source.length:source.indexOf(stop,at+start.length);
 assert(at>=0&&end>at,"Recovery branch changed: "+start);
 return source.slice(at,end);
}
function embedded(start,stop){
 const snippet=fragment(start,stop).match(/\/usr\/bin\/node -e '([\s\S]*?)'\s+"\$state\//);
 assert(snippet,"Missing embedded validator: "+start);
 return snippet[1];
}
const healthScript=embedded("if pair=$(runuser","then\n      read -r at block");
const diagnoseScript=embedded("diagnose() {","clock_status() {");
const now=1800000000;
const baseline={nextNonce:7,block:100,hash:"0x"+"ab".repeat(32)};
const good={paused:true,status:"idle",action:"idle",round:"0",purchasesEnabled:true,
 nonce:7,block:120,at:now-15,lowBalance:false};
const next={...good,block:135,at:now};
const silent={log(){},error(){}};
function fakeContext(files,control){
 return {
  Date:{now:()=>now*1000},console:silent,process:control,
  require:name=>{
   if(name==="node:dns")return {setDefaultResultOrder(){}};
   assert.equal(name,"node:fs");
   return {readFileSync:path=>{
    assert(Object.hasOwn(files,path),"Unexpected fixture read");
    return JSON.stringify(files[path]);
   }};
  }
 };
}
function pair(row){
 const halt=Symbol("exit");
 const context=fakeContext({row,baseline},{argv:["node","row","baseline"],exit:n=>{
  assert.equal(n,1);throw halt;
 }});
 let output="";
 context.console={...silent,log:(a,b)=>{output=a+" "+b;}};
 try{runInNewContext(healthScript,context,{timeout:500});}
 catch(e){if(e===halt)return "";throw e;}
 assert.match(output,/^\d+ \d+$/);
 return output;
}
async function diagnostic({lag=1,drift=false,nonce=7,missing=false,offline=false}={}){
 const control={argv:["node","entry"],exitCode:0};
 const context=fakeContext({entry:{state:baseline}},control);
 context.AbortSignal={timeout:()=>null};
 const seen=[];
 context.fetch=async(url,request)=>{
  seen.push(url);
  if(offline)throw Error("Synthetic network failure");
  const second=url==="https://ink-rpc.publicnode.com";
  const data=JSON.parse(request.body).map(({method,id,params})=>{
   let result;
   if(method==="eth_chainId")result="0x"+(57073).toString(16);
   else if(method==="eth_getBlockByNumber")result=params[0]==="latest"?
    {hash:baseline.hash,timestamp:missing?undefined:now-lag-(second&&drift?12:0)}:{hash:baseline.hash};
   else if(method==="eth_getTransactionCount")result="0x"+(second?nonce:7).toString(16);
   else throw Error("Unexpected RPC");
   return {id,result};
  });
  return {ok:true,json:async()=>data.reverse()};
 };
 await runInNewContext(diagnoseScript,context,{timeout:500});
 assert.deepEqual(seen,["https://rpc-gel.inkonchain.com","https://ink-rpc.publicnode.com"]);
 return control.exitCode;
}

// The original Bash loop consumes stdout from a runuser subprocess. Instead return only
// the validated pairs above, indexed by the loop's local counter. Absolute commands in
// the embedded program are ordinary function arguments and never executable here.
const watch=fragment("watch_heartbeat() {",'[[ ! -e "$etc/keeper.cred"');
const sync=fragment("synced() {","watch_heartbeat() {")
 .replace('[[ -f $stamp ]]','[[ $stampExists == yes ]]');
const afterClock=fragment('synced || guard "Time sync unavailable.');
const shell=process.platform==="win32"?"C:\\Program Files\\Git\\bin\\bash.exe":"/bin/bash";
function simulate({rows=[good,next],active=true,enabled=true,clock="timesyncd",ntp=true,
 stampAge=null,loseClock=false,checkFails=false,secondFails=false}={}){
 assert(["timesyncd","chrony","off"].includes(clock));
 assert(stampAge===null||Number.isSafeInteger(stampAge));
 const pairs=rows.map(pair);
 const script=[
  "set -euo pipefail","PATH=/__inkmine_no_external_tools__",
  "svc=inkmine-settlement state=fake-state etc=fake-config package=fake-package legacy=before installed=after journal_hash=original",
  'digest() { echo original; }',
  "active="+Number(active),"enabled="+Number(enabled),"clock="+clock,
  "stampExists="+(stampAge===null?"no":"yes"),"stampTime="+(now-(stampAge??0)),
  "reads=0","checks=0","rows=("+pairs.map(value=>"'"+value+"'").join(" ")+")",
  'guard() { echo "GUARD $*"; exit 1; }',
  'sleep() { :; }',
  'date() { echo '+now+'; }',
  'stat() { echo "$stampTime"; }',
  'timedatectl() { echo '+(ntp?"yes":"no")+'; }',
  'systemctl() {',
  '  if [[ "$1" == is-active && "$3" == systemd-timesyncd.service ]]; then checks=$((checks+1)); fi',
  '  case "$1" in',
  '    is-active) case "$3" in',
  '      "$svc") ((active==1)) ;;',
  '      systemd-timesyncd.service) [[ $clock == timesyncd ]]'+(loseClock?' && ((checks<2))':'')+' ;;',
  '      chrony.service) [[ $clock == chrony ]] ;;',
  '      *) exit 97 ;; esac ;;',
  '    is-enabled) ((enabled==1)) ;;',
  '    show) : ;;',
  '    *) exit 98 ;; esac',
  '}',
  'runuser() {',
  '  [[ "$1" == -u && "$2" == "$svc" && "$4" == /usr/bin/node && "$5" == -e ]] || exit 96',
  '  local n=$((i-1))',
  '  if ((n>=${#rows[@]})); then n=$((${#rows[@]}-1)); fi',
  '  local row="${rows[n]}"',
  '  [[ -n $row ]] || return 1',
  '  printf "%s\\n" "$row"',
  '}',
  'diagnose() { reads=$((reads+1)); echo "PROBE $reads"; '+(secondFails?'((reads%2==1))':':')+'; }',
  'runner() { [[ $1 == --check ]] || exit 95; echo PRECHECK; '+(checkFails?'return 1':':')+'; }',
  'cd() { [[ $1 == fake-package ]] || exit 94; }',
  'bash() { [[ $1 == install.sh ]] || exit 93; echo INSTALL_STUB; active=1; enabled=1; }',
  sync,watch,afterClock
 ].join("\n");
 assert(!/^\s*(?:exec|ssh|scp|\/usr\/bin\/node|sudo|install|rm)\b/m.test(script));
 const result=spawnSync(shell,["--noprofile","--norc","-c",script],{
  windowsHide:true,timeout:12000,encoding:"utf8",env:{SystemRoot:process.env.SystemRoot??"",PATH:""}
 });
 if(result.error)throw result.error;
 assert([0,1].includes(result.status),result.stderr+" "+result.stdout);
 assert.equal(result.stderr.trim(),"");
 return {ok:result.status===0,log:result.stdout};
}

test("PowerShell pins the normalized helper and requests local consent before SSH",()=>{
 const ps=file("./Install-Vps.ps1");
 const digest=createHash("sha256").update(source).digest("hex").toUpperCase();
 assert(ps.includes("$sha -ne '"+digest+"'"));
 const branch=ps.slice(ps.indexOf("if ($Resume) {"));
 assert(branch.indexOf("if ($CheckOnly)")>=0&&branch.indexOf("if ($CheckOnly)")<branch.indexOf("Read-Host"));
 assert(branch.indexOf("Read-Host")<branch.indexOf("& $ssh"));
 assert(!source.includes("timedatectl set-ntp"));
 assert(source.includes("systemctl enable --now systemd-timesyncd.service"));
});

test("the RPC switch verifies both packages and the paused checkpoint before replacing the runner",()=>{
 const block=fragment("migrate_rpc() {","runner() {");
 const order=["== SWITCH","flock -n 8","journal_hash","sed 's/rpc-qnd","verify_package","--self-test",
  "flock -n 7","--check","journal_hash","mv -T","update_probe"];
 let cursor=-1;
 for(const item of order){
  const next=block.indexOf(item,cursor+1);
  assert(next>cursor,"Missing or out of order: "+item);
  cursor=next;
 }
 assert(!/--initialize|--prepare|--service|systemd-creds|--acknowledge-revert/.test(block));
 assert(block.includes("if ((attempt==3)); then guard"));
 const ps=file("./Install-Vps.ps1"),probe=file("../../../scripts/probe-ink.mjs");
 const hash=createHash("sha256").update(probe).digest("hex");
 assert(source.includes(hash)&&ps.includes(hash.toUpperCase()));
 assert(probe.includes("ink-rpc.publicnode.com"));
 assert(source.includes("ink-rpc.publicnode.com"));
 const combined=source.replace("__INK_PROBE_BASE64__",Buffer.from(probe).toString("base64"));
 const syntax=spawnSync(shell,["--noprofile","--norc","-n"],{
   input:combined,encoding:"utf8",windowsHide:true,timeout:8000,env:{SystemRoot:process.env.SystemRoot??"",PATH:""}
 });
 assert.equal(syntax.status,0,syntax.stderr);
});

test("two distinct healthy paused heartbeats confirm an existing installation without reinstalling",()=>{
 const report=simulate();
 assert(report.ok,report.log);
 assert.match(report.log,/Existing service.*Read-only/);
 assert.match(report.log,/Two advancing heartbeats confirmed/);
 assert.doesNotMatch(report.log,/PRECHECK|INSTALL_STUB|PROBE/);
});
test("one valid observation is insufficient if either the timestamp or block stops advancing",()=>{
 for(const second of [good,{...next,block:good.block},{...next,at:good.at},{...next,block:good.block-1}]){
  const report=simulate({rows:[good,second]});
  assert(!report.ok,report.log);
  assert.match(report.log,/No advancing paused heartbeats/);
  assert.doesNotMatch(report.log,/INSTALL_STUB/);
 }
});
test("stale, future, mismatched, open or purchase-disabled observations fail the real JS validator",()=>{
 assert.equal(pair({...next,at:now-35}),(now-35)+" "+next.block);
 for(const patch of [{at:now-36},{at:now+1},{at:"now"},{block:100},{block:1.5},{nonce:6},{paused:false},
    {status:"hold"},{action:"resolve"},{round:"1"},{purchasesEnabled:false},{purchasesEnabled:undefined}]){
  assert.equal(pair({...next,...patch}),"");
 }
 for(const second of [{...next,at:now-36},{...next,purchasesEnabled:false}]){
  const report=simulate({rows:[good,second]});
  assert(!report.ok,report.log);
 }
});
test("active-only and enabled-only services stop for review without installer access",()=>{
 for(const input of [{active:true,enabled:false},{active:false,enabled:true}]){
  const report=simulate(input);
  assert(!report.ok,report.log);
  assert.match(report.log,/Service inactive or disabled/);
  assert.doesNotMatch(report.log,/INSTALL_STUB|PRECHECK|PROBE/);
 }
});
test("existing service requires a live clock before polling and before confirmation",()=>{
 for(const input of [{clock:"off",ntp:true,stampAge:5},{loseClock:true}]){
  const report=simulate(input);
  assert(!report.ok,report.log);
  assert.match(report.log,/Check the time service/);
  assert.doesNotMatch(report.log,/INSTALL_STUB|Two advancing heartbeats confirmed/);
  assert.equal(report.log.includes("Checking two successive"),Boolean(input.loseClock));
 }
});
test("before installation an inactive clock or old marker always fails closed",()=>{
 for(const input of [{clock:"off",ntp:true,stampAge:5},{ntp:false,stampAge:3600},{ntp:false,stampAge:-1},{ntp:false}]){
  const report=simulate({active:false,enabled:false,...input});
  assert(!report.ok,report.log);
  assert.match(report.log,/Time sync unavailable/);
  assert.doesNotMatch(report.log,/INSTALL_STUB|PRECHECK|PROBE/);
 }
});
test("successful time and RPC checks must precede installation and two newer heartbeats",()=>{
 for(const input of [{clock:"chrony"},{ntp:false,stampAge:3599}]){
  const report=simulate({active:false,enabled:false,...input});
  assert(report.ok,report.log);
  assert.match(report.log,/PROBE 1\s+PRECHECK\s+PROBE 2\s+INSTALL_STUB\s+Checking two successive/);
  assert.equal(report.log.match(/INSTALL_STUB/g).length,1);
 }
 for(const input of [{checkFails:true},{secondFails:true}]){
  const report=simulate({active:false,enabled:false,...input});
  assert(!report.ok,report.log);
  assert.doesNotMatch(report.log,/INSTALL_STUB/);
 }
});
test("mocked two-node diagnostics reject drift, missing timestamps and wrong nonces without fetching",async()=>{
 assert.equal(await diagnostic(),0);
 assert.equal(await diagnostic({lag:10}),0);
 assert.equal(await diagnostic({lag:-1}),2);
 assert.equal(await diagnostic({drift:true}),2);
 assert.equal(await diagnostic({nonce:9}),1);
 assert.equal(await diagnostic({missing:true}),1);
 assert.equal(await diagnostic({offline:true}),1);
});
