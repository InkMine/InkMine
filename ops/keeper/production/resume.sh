#!/usr/bin/env bash
# Interactive recovery after REVIEWED and before the first START.
set +x
set -euo pipefail
umask 077
ulimit -c 0
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
unset NODE_OPTIONS NODE_PATH NODE_EXTRA_CA_CERTS NODE_TLS_REJECT_UNAUTHORIZED NODE_DEBUG SSLKEYLOGFILE
[[ $EUID == 0 && -t 0 && -t 1 ]] || exit 1
svc=inkmine-settlement
opt=/opt/$svc
etc=/etc/$svc
state=/var/lib/$svc
cd "$opt"
guard() { echo "Setup stopped. $*" >&2; exit 1; }
[[ -f "$state/journal/keeper-state.json" && ! -e "$state/journal/keeper-next.json" ]] || guard "Inspect the checkpoint."
package=
for dir in /root/inkmine-settlement-*; do
  [[ -d $dir && ! -L $dir && -f $dir/SHA256SUMS ]] || continue
  if (cd "$dir" && echo '9d379e7b0ada7217890b39be3bccb1053f492f897c890e7b50e497027685d28b  SHA256SUMS' | sha256sum --status -c - && sha256sum --strict -c SHA256SUMS); then
    package=$dir
    break
  fi
done
[[ -n $package ]] || guard "Original package unavailable."
cmp "$package/runner.cjs" "$opt/runner.cjs"
cmp "$package/manifest.json" "$etc/manifest.json"
cmp "$package/$svc.service" "/etc/systemd/system/$svc.service"
synced() {
  systemctl is-active --quiet systemd-timesyncd.service || systemctl is-active --quiet chrony.service || return 1
  [[ $(timedatectl show -p NTPSynchronized --value 2>/dev/null) == yes ]] && return 0
  local stamp=/run/systemd/timesync/synchronized age
  [[ -f $stamp ]] || return 1
  age=$(($(date +%s)-$(stat -c %Y "$stamp")))
  ((age>=0 && age<3600))
}
watch_heartbeat() {
  synced || guard "Check the time service before opening."
  local prev_at=0 prev_block=0 at block pair i
  echo "Checking two successive paused heartbeats. Keep this window open."
  for i in {1..10}; do
    if ! systemctl is-active --quiet "$svc" || ! systemctl is-enabled --quiet "$svc"; then
      systemctl show "$svc" -p ActiveState -p SubState -p Result -p ExecMainStatus
      guard "Service inactive or disabled. Keep the stored credential and journal."
    fi
    if pair=$(runuser -u "$svc" -- /usr/bin/node -e '
      const fs=require("node:fs");
      try{
        const [h,b]=process.argv.slice(1).map(f=>JSON.parse(fs.readFileSync(f,"utf8")));
        const age=Math.floor(Date.now()/1000)-h.at;
        if(h.status!=="idle"||h.action!=="idle"||h.paused!==true||h.purchasesEnabled!==true||
          !Number.isSafeInteger(h.at)||age<0||age>35||!Number.isSafeInteger(h.block)||h.block<=b.block||
          h.nonce!==b.nextNonce||h.round!=="0")process.exit(1);
        console.log(h.at,h.block);
        console.error(JSON.stringify({status:h.status,paused:h.paused,block:h.block,nonce:h.nonce,
          purchasesEnabled:h.purchasesEnabled,lowBalance:h.lowBalance}));
      }catch{process.exit(1)}
    ' "$state/health.json" "$etc/approved-baseline.json"); then
      read -r at block <<< "$pair"
      if ((prev_at && at>prev_at && block>prev_block)); then
        synced || guard "Check the time service before opening."
        echo "Two advancing heartbeats confirmed. Mining remains paused."
        return 0
      fi
      prev_at=$at
      prev_block=$block
      sleep 12
    fi
    sleep 3
  done
  guard "No advancing paused heartbeats. Review the service. Do not reinstall."
}
if systemctl is-active --quiet "$svc" || systemctl is-enabled --quiet "$svc" 2>/dev/null; then
  echo "Existing service. Read-only heartbeat check."
  watch_heartbeat
  exit 0
fi
[[ ! -e "$etc/keeper.cred" && ! -e "$etc/keeper.next" ]] || guard "A credential already exists. Preserve it and check service status."
runner() { runuser -u "$svc" -- /usr/bin/flock -n -F "$state/service.lock" /usr/bin/node "$opt/runner.cjs" "$@"; }
runuser -u "$svc" -- /usr/bin/node -e '
const fs=require("node:fs");
const [baseline,entry]=process.argv.slice(1).map(f=>JSON.parse(fs.readFileSync(f,"utf8")));
const s=entry.state;
if(!s || s.keeper!==baseline.keeper||s.chainId!==57073||s.block!==baseline.block||s.hash!==baseline.hash||
  s.nextNonce!==baseline.nextNonce||s.pending!==null||s.last!==null)throw Error("Not an unused reviewed checkpoint");
console.log("Preserving reviewed checkpoint",s.block,s.nextNonce,s.keeper);
' "$etc/approved-baseline.json" "$state/journal/keeper-state.json"
diagnose() {
  runuser -u "$svc" -- /usr/bin/node -e '
  require("node:dns").setDefaultResultOrder("ipv4first");
  const s=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8")).state;
  const tag="0x"+s.block.toString(16);
  Promise.all(["gel","qnd"].map(async name=>{
    const calls=[["eth_chainId"],["eth_getBlockByNumber",tag,false],["eth_getBlockByNumber","latest",false],
      ...[tag,"latest","pending"].map(t=>["eth_getTransactionCount",s.keeper,t])];
    const response=await fetch("https://rpc-"+name+".inkonchain.com",{method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),
      headers:{"Content-Type":"application/json"},body:JSON.stringify(calls.map(([method,...params],id)=>({jsonrpc:"2.0",method,id,params})))});
    if(!response.ok)throw Error("HTTP "+response.status);
    const items=await response.json();
    const [chain,base,head,...counts]=calls.map((_,id)=>items.find(r=>r.id===id)?.result);
    if(Number(chain)!==57073||!head?.hash||base?.hash!==s.hash||!counts.every(n=>Number(n)===s.nextNonce))throw Error("Check network, nonce or checkpoint");
    const lag=Date.now()/1000-Number(head.timestamp);
    console.log(name,"checkpoint OK, nonce",s.nextNonce,"local time minus block time (s)",lag.toFixed(2));
    if(!Number.isFinite(lag))throw Error("Invalid block timestamp");
    if((lag<0||lag>10)&&!process.exitCode)process.exitCode=2;
  })).catch(e=>{console.error(e.message);process.exitCode=1});
  ' "$state/journal/keeper-state.json"
}
clock_status() {
  timedatectl show -p NTP -p NTPSynchronized || true
  systemctl show systemd-timesyncd.service -p LoadState -p ActiveState -p SubState -p Result || true
}
clock_status
if ! synced; then
  echo "SYNC starts the installed time service and tries Cloudflare time if the default servers fail."
  read -r -p 'Type SYNC or use RETRY for read-only checks > ' answer
  if [[ $answer == SYNC ]]; then
    if systemctl is-active --quiet chrony && command -v chronyc >/dev/null; then
      chronyc online
      chronyc burst 4/4
      sleep 5
      chronyc makestep
    else
      systemctl daemon-reload
      systemctl enable --now systemd-timesyncd.service || clock_status
      for i in {1..15}; do
        if synced; then break; fi
        sleep 1
      done
      if ! synced && systemctl is-active --quiet systemd-timesyncd; then
        conf=/run/systemd/timesyncd.conf.d
        install -d -m 0755 "$conf"
        if [[ ! -e "$conf/95-inkmine.conf" ]]; then
          (set -C; printf '%s\n' '[Time]' 'NTP=time.cloudflare.com' > "$conf/95-inkmine.conf")
          chmod 0644 "$conf/95-inkmine.conf"
        fi
        systemctl restart systemd-timesyncd.service || clock_status
        for i in {1..50}; do
          if synced; then break; fi
          sleep 1
        done
      fi
    fi
    clock_status
    if ! synced; then
      journalctl -u systemd-timesyncd.service --no-pager -n 6 || true
    fi
  elif [[ $answer != RETRY ]]; then exit 1; fi
fi
synced || guard "Time sync unavailable. Check NTP connectivity. Preserve the checkpoint."
for try in 1 2 3 4; do
  sleep 3
  echo "Checking both nodes and existing checkpoint (attempt $try)"
  if diagnose && runner --check; then
    sleep 3
    if ! synced || ! diagnose; then continue; fi
    cd "$package"
    bash install.sh
    watch_heartbeat
    exit 0
  fi
done
guard 'No matching paused heartbeat. Retain the original journal. Check networking and time sync.'
