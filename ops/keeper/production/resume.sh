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
if systemctl is-active --quiet "$svc" || systemctl is-enabled --quiet "$svc" 2>/dev/null; then
  guard "A service already exists. Do not reinstall."
fi
[[ ! -e "$etc/keeper.cred" && ! -e "$etc/keeper.next" ]] || guard "A credential already exists."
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
    if(lag< -1 || lag>12)process.exitCode=2;
  })).catch(e=>{console.error(e.message);process.exitCode=1});
  ' "$state/journal/keeper-state.json"
}
timedatectl show -p NTP -p NTPSynchronized || true
if ! diagnose || [[ $(timedatectl show -p NTPSynchronized --value 2>/dev/null) != yes ]]; then
  echo "Clock sync needed or RPC data unavailable. SYNC enables network time, installing systemd-timesyncd only if missing."
  read -r -p 'Type SYNC to synchronize the host clock, or RETRY for read-only checks > ' answer
  if [[ $answer == SYNC ]]; then
    if systemctl is-active --quiet chrony && command -v chronyc >/dev/null; then
      chronyc online
      chronyc burst 4/4
      sleep 5
      chronyc makestep
    else
      if ! timedatectl set-ntp true; then
        export DEBIAN_FRONTEND=noninteractive
        apt-get -o Acquire::Retries=1 update
        apt-get --no-remove --no-install-recommends -y install systemd-timesyncd
        timedatectl set-ntp true
      fi
      if systemctl is-active --quiet systemd-timesyncd; then systemctl restart systemd-timesyncd; fi
    fi
    for i in {1..45}; do
      if [[ $(timedatectl show -p NTPSynchronized --value) == yes ]]; then break; fi
      sleep 1
    done
    timedatectl show -p NTP -p NTPSynchronized
  elif [[ $answer != RETRY ]]; then exit 1; fi
fi
for try in 1 2 3 4; do
  sleep 3
  echo "Checking both nodes and existing checkpoint (attempt $try)"
  if diagnose && runner --check; then
    sleep 3
    cd "$package"
    exec bash install.sh
  fi
done
guard 'No matching paused heartbeat. Retain the original journal. Check networking and time sync.'
