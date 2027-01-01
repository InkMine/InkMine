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
digest() { sha256sum -- "$1" | cut -d ' ' -f 1; }
verify_package() {
  local f
  [[ -d $1 && ! -L $1 && $(stat -c %u "$1") == 0 ]] || return 1
  for f in SHA256SUMS runner.cjs manifest.json install.sh "$svc.service"; do
    [[ -f $1/$f && ! -L $1/$f && $(stat -c %u "$1/$f") == 0 ]] || return 1
  done
  [[ $(digest "$1/SHA256SUMS") == "$2" ]] && (cd "$1" && sha256sum --strict -c SHA256SUMS)
}
legacy=ec644cba71f7c32253bf6d6a4eabbb0bd9afaefed37e0a8dc0c7f057f281aaec
fixed=a454b33cb2c4afc866e10c57c1e587f13b66b6a7168c357993ca20daa50f62c7
migrated_id=0863d95730e89957efc30a4400d40bc5c9f3fec2322f996f6836b015a8d35e04
[[ -f "$opt/runner.cjs" && ! -L "$opt/runner.cjs" && ! -L "$state/journal/keeper-state.json" ]] || guard "Check installation layout."
installed=$(digest "$opt/runner.cjs")
case "$installed" in
  "$legacy") expected=9d379e7b0ada7217890b39be3bccb1053f492f897c890e7b50e497027685d28b ;;
  "$fixed") expected=$migrated_id ;;
  84054b56952e5b929cbc2695d5dae4d948bf22b8cec16802295a81a5c6c3f178) expected=9317b3f401eb84747dabbf8ec120ebe73d067f2049eb89e43d4a98feffb7ea92 ;;
  *) guard "Unrecognized runner. No change made." ;;
esac
package=
for dir in /root/inkmine-settlement-*; do
  if verify_package "$dir" "$expected"; then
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
  [[ $installed != "$legacy" ]] || guard "Existing QuickNode service. Do not reinstall."
  watch_heartbeat
  exit 0
fi
[[ ! -e "$etc/keeper.cred" && ! -e "$etc/keeper.next" ]] || guard "A credential already exists. Preserve it and check service status."
journal_hash=$(digest "$state/journal/keeper-state.json")
# Upgrade only the unused launch checkpoint. No new nonce baseline, credentials or signing.
update_probe() {
  local path=/usr/local/lib/inkmine-probe/scripts/probe-ink.mjs candidate
  [[ -f $path && ! -L $path && $(stat -c %u "$path") == 0 ]] || return 1
  case "$(digest "$path")" in
    30c55719793ad653d3a7caaf80ac1988dbe953b5095b1db0acfbf2680e8f1ccc) return 0 ;;
    25bbb2763bf219ccd8e4e78a55d9769c562d9374ee719a790f64ec029ca33f66) ;;
    *) return 1 ;;
  esac
  candidate=$(mktemp "$path.XXXXXXXX.mjs") || return 1
  base64 -d > "$candidate" <<'INK_PROBE_END' || return 1
__INK_PROBE_BASE64__
INK_PROBE_END
  [[ $(digest "$candidate") == 30c55719793ad653d3a7caaf80ac1988dbe953b5095b1db0acfbf2680e8f1ccc ]] || return 1
  /usr/bin/node --check "$candidate" && chmod 0644 "$candidate" && mv -T "$candidate" "$path"
}
migrate_rpc() {
  local staged candidate
  if [[ $installed != "$legacy" ]]; then return 0; fi
  echo "This changes only the secondary RPC from QuickNode to PublicNode for the paused Keeper and matching read-only probe."
  echo "The original package is retained. The checkpoint and signer policy stay unchanged."
  read -r -p 'Type SWITCH to verify and apply the RPC change > ' confirm
  [[ $confirm == SWITCH ]] || guard 'Cancelled.'
  exec 8>/run/inkmine-settlement-setup.lock
  flock -n 8 || guard "Another setup is running."
  [[ ! -e "$etc/keeper.cred" && ! -e "$etc/keeper.next" && ! -e "$state/journal/keeper-next.json" ]] || guard "Installation changed."
  if systemctl is-active --quiet "$svc" || systemctl is-enabled --quiet "$svc" 2>/dev/null; then guard "Already configured."; fi
  [[ $(digest "$opt/runner.cjs") == "$legacy" && $(digest "$state/journal/keeper-state.json") == "$journal_hash" ]] || guard "Existing state changed."
  staged=$(mktemp -d /root/inkmine-settlement-XXXXXXXX)
  for name in install.sh "$svc.service" manifest.json; do
    install -m 0600 "$package/$name" "$staged/$name"
  done
  # The pinned input and output differ only in the RPC hostname.
  LC_ALL=C sed 's/rpc-qnd\.inkonchain\.com/ink-rpc.publicnode.com/g' "$package/runner.cjs" > "$staged/runner.cjs"
  sed "s/^$legacy  runner.cjs$/$fixed  runner.cjs/" "$package/SHA256SUMS" > "$staged/SHA256SUMS"
  verify_package "$staged" "$migrated_id" || guard "Prepared package failed verification."
  candidate=$(mktemp "$opt/.candidate-XXXXXXXX.cjs")
  install -m 0644 -o root -g root "$staged/runner.cjs" "$candidate"
  [[ $(digest "$candidate") == "$fixed" ]] || guard "Staged runner mismatch."
  runuser -u "$svc" -- /usr/bin/node "$candidate" --self-test
  # A single service lock protects both the preflight and atomic replacement.
  [[ -f "$state/service.lock" && ! -L "$state/service.lock" ]] || guard "Missing service lock."
  exec 7<"$state/service.lock"
  flock -n 7 || guard "The Keeper is busy."
  for attempt in 1 2 3; do
    if runuser -u "$svc" -- /usr/bin/node "$candidate" --check; then break; fi
    if ((attempt==3)); then guard "New endpoints did not pass. Original runner retained."; fi
    sleep 5
  done
  [[ $(digest "$state/journal/keeper-state.json") == "$journal_hash" && $(digest "$opt/runner.cjs") == "$legacy" ]] || guard "Review the checkpoint."
  mv -T "$candidate" "$opt/runner.cjs"
  package=$staged
  if update_probe; then echo "Read-only probe ready for PublicNode."; else echo "Independent historical monitor unchanged. Check its version separately."; fi
  exec 7>&-
  exec 8>&-
  echo "Secondary RPC changed to PublicNode. Original checkpoint preserved."
}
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
  Promise.all(["rpc-gel.inkonchain.com","ink-rpc.publicnode.com"].map(async name=>{
    const calls=[["eth_chainId"],["eth_getBlockByNumber",tag,false],["eth_getBlockByNumber","latest",false],
      ...[tag,"latest","pending"].map(t=>["eth_getTransactionCount",s.keeper,t])];
    const response=await fetch("https://"+name,{method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),
      headers:{"Content-Type":"application/json"},body:JSON.stringify(calls.map(([method,...params],id)=>({jsonrpc:"2.0",method,id,params})))});
    if(!response.ok)throw Error(name+" HTTP "+response.status);
    const items=await response.json();
    const [chain,base,head,...counts]=calls.map((_,id)=>items.find(r=>r.id===id)?.result);
    if(Number(chain)!==57073||!head?.hash||base?.hash!==s.hash||!counts.every(n=>Number(n)===s.nextNonce))throw Error(name+" check network, nonce or checkpoint");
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
if [[ $installed == "$legacy" ]]; then
  diagnose || guard "Check both replacement endpoints. Original runner retained."
  migrate_rpc
fi
for try in 1 2 3 4; do
  sleep 3
  echo "Checking both nodes and existing checkpoint (attempt $try)"
  if diagnose && runner --check; then
    sleep 3
    if ! synced || ! diagnose; then continue; fi
    [[ ! -e "$etc/keeper.cred" && ! -e "$etc/keeper.next" && $(digest "$state/journal/keeper-state.json") == "$journal_hash" ]] || guard "Installation state changed."
    if systemctl is-active --quiet "$svc" || systemctl is-enabled --quiet "$svc" 2>/dev/null; then guard "Already configured."; fi
    cd "$package"
    bash install.sh
    watch_heartbeat
    exit 0
  fi
done
guard 'No matching paused heartbeat. Retain the original journal. Check networking and time sync.'
