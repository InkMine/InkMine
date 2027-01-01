#!/usr/bin/env bash
# Upgrade the one existing service only. No wallet import, nonce initialization or replacement unit.
set +x
set -euo pipefail
umask 077
ulimit -c 0
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
unset NODE_OPTIONS NODE_PATH NODE_EXTRA_CA_CERTS NODE_TLS_REJECT_UNAUTHORIZED NODE_DEBUG SSLKEYLOGFILE
fail() { echo "$1" >&2; exit 1; }
[[ $EUID -eq 0 && -t 0 && -t 1 && $# -eq 2 ]] || fail 'Interactive root authorization required.'
mode=$1
id=$2
[[ $mode == upgrade || $mode == rollback ]] || fail 'Choose upgrade or rollback.'
[[ $id =~ ^[a-f0-9]{64}$ ]] || fail 'Full release ID required.'
cd -- "$(dirname -- "$0")"
release=$(pwd -P)
digest() { sha256sum -- "$1" | cut -d ' ' -f 1; }
regular() { [[ -f $1 && ! -L $1 && $(stat -c %h "$1") == 1 ]]; }
[[ $(digest SHA256SUMS) == "$id" && $(wc -l < SHA256SUMS) == 3 ]] || fail 'Release ID mismatch.'
for name in runner.cjs reload.json upgrade.sh; do
  regular "$name" && grep -Fqx "$(digest "$name")  $name" SHA256SUMS || fail 'Invalid release file.'
done
svc=inkmine-settlement
unit=/etc/systemd/system/$svc.service
opt=/opt/$svc
etc=/etc/$svc
state=/var/lib/$svc
dir=$state/journal
journal=$dir/keeper-state.json
runner=$opt/runner.cjs
baseline=$opt/runner-before-reload.cjs
candidate=$opt/reload-$id.cjs
marker=$etc/reload-authorized.json
# Pinned settlement releases. First two are the PublicNode build and RPC-only migration.
# Last two are the dual-fee-check build and the exact fee-only migration.
reviewed_runner() {
  case "$1" in
    84054b56952e5b929cbc2695d5dae4d948bf22b8cec16802295a81a5c6c3f178|\
    a454b33cb2c4afc866e10c57c1e587f13b66b6a7168c357993ca20daa50f62c7|\
    9480c55cc9c8bae517832fb92c22306828fb919da26f3cb7e65c86b6fc55d55b|\
    c4666fdbf6d57d0faa6c05261ef8adc82b07760703e7da0df0678a2f46b1e8a1) return 0 ;;
    *) return 1 ;;
  esac
}
new=$(digest runner.cjs)
exec 9>/run/inkmine-settlement-setup.lock
flock -n 9 || fail 'Another setup or upgrade is in progress.'
for path in "$opt" "$etc" "$state" "$dir"; do
  [[ -d $path && ! -L $path ]] || fail 'Unexpected installation layout.'
done
[[ $(stat -c %U "$opt") == root && $(stat -c %U "$etc") == root ]] || fail 'Untrusted configuration directory.'
for path in "$unit" "$runner" "$etc/manifest.json" "$state/service.lock" "$journal"; do
  regular "$path" || fail 'Missing installation file or unexpected link.'
done
[[ $(digest "$unit") == 8d149aecfed9406df07ef23f3d9ea0be37805b8e5d79c7ce46560c12f341b5b5 ]] || fail 'Unit changed.'
[[ $(digest "$etc/manifest.json") == 5821310857d81e6d5cd748b283703d818052861cece1308de8d33c904a1bfd86 ]] || fail 'Base deployment changed.'
[[ $(systemctl show "$svc" -p FragmentPath --value) == "$unit" &&
   -z $(systemctl show "$svc" -p DropInPaths --value) &&
   $(systemctl show "$svc" -p NeedDaemonReload --value) == no ]] || fail 'Unexpected running unit configuration.'
systemctl is-enabled --quiet "$svc" || fail 'The original service must already be enabled.'
was_active=0
if systemctl is-active --quiet "$svc"; then was_active=1; fi
if [[ $mode == upgrade ]]; then
  old=$(digest "$runner")
  reviewed_runner "$old" || fail 'Unreviewed settlement runner.'
  [[ $was_active == 1 && ! -e $marker && ! -L $marker &&
    ! -e $etc/disable-reload && ! -L $etc/disable-reload ]] || fail 'Expected the active original runner without reload authorization.'
else
  regular "$baseline" || fail 'Rollback baseline unavailable.'
  old=$(digest "$baseline")
  reviewed_runner "$old" && [[ $(digest "$runner") == "$new" ]] || fail 'Rollback baseline mismatch.'
  if [[ -e $marker || -L $marker ]]; then regular "$marker" && cmp "$marker" reload.json || fail 'Different authorization.'; fi
fi
if [[ -e $candidate || -L $candidate ]]; then
  regular "$candidate" && [[ $(digest "$candidate") == "$new" ]] || fail 'Different staged binary.'
else
  install -o root -g root -m 0644 runner.cjs "$candidate"
fi
cd "$opt"
check_candidate() { runuser -u "$svc" -- /usr/bin/node "$candidate" "$1"; }
check_candidate --self-test
if [[ $mode == upgrade ]]; then
  check_candidate --verify-factory
  echo 'Adds optional runBatch calls for up to three registered plans per transaction.'
  echo 'Keeper pays recurring gas. Cap 0.2 gwei including priority, up to 0.0028 ETH per transaction plus L1 data fees.'
  echo 'Reload batches are limited to 12.25M gas and 0.00245 ETH execution per batch. Two full settlement fees stay reserved.'
else
  echo 'Return to the original runner. Active accounts remain on-chain and can still be run manually.'
fi
echo "Release $id"
echo 'The existing unit and nonce journal will be preserved. No private key is needed.'
read -r -p "Type $mode to briefly stop this service and switch runners > " confirm
[[ $confirm == "$mode" ]] || fail 'Cancelled.'

# Only restore the previous executable before a possible handoff to systemd. Never roll a journal back.
handoff=0
stopped=0
locked=0
changed=0
replaced_marker=0
replace_runner() {
  install -o root -g root -m 0644 "$1" "$opt/.runner-switch-$id"
  mv -T -- "$opt/.runner-switch-$id" "$runner"
}
recover() {
  result=$?
  trap - EXIT HUP INT TERM
  if [[ $result -ne 0 && $handoff == 1 && $mode == upgrade ]]; then touch "$etc/disable-reload"; fi
  if [[ $result -ne 0 && $stopped == 1 ]]; then
    set +e
    if [[ $locked == 1 ]]; then
      if [[ $changed == 1 ]]; then
        if [[ $mode == upgrade ]]; then replace_runner "$baseline"; else replace_runner "$candidate"; fi
      fi
      if [[ $replaced_marker == 1 && $mode == upgrade && -f $marker ]]; then mv -T -- "$marker" "$etc/reload-inactive-$id"; fi
      flock -u 8
    fi
    if [[ $was_active == 1 ]]; then systemctl start "$svc"; fi
    echo 'Switch interrupted. Check the existing service and journal before retrying.' >&2
  fi
  exit "$result"
}
trap recover EXIT
trap 'exit 130' HUP INT TERM
stopped=1
systemctl stop "$svc"
[[ $(systemctl show "$svc" -p ActiveState --value) == inactive ]] || fail 'Service has not stopped.'
exec 8<"$state/service.lock"
flock -n 8 || fail 'Existing Keeper lock is busy.'
locked=1
regular "$journal" && [[ ! -e $dir/keeper-next.json && ! -L $dir/keeper-next.json ]] || fail 'Unfinished journal write.'
before=$(digest "$journal")
check_candidate "--preflight-$mode"
[[ $(digest "$journal") == "$before" ]] || fail 'Journal changed before the switch.'
if [[ $mode == upgrade ]]; then
  [[ $(digest "$runner") == "$old" ]] || fail 'Original runner changed before the switch.'
  if [[ -e $baseline || -L $baseline ]]; then
    regular "$baseline" && [[ $(digest "$baseline") == "$old" ]] || fail 'Refusing to overwrite a baseline.'
  else
    install -o root -g root -m 0644 "$runner" "$baseline"
  fi
  [[ $(digest "$baseline") == "$old" ]] || fail 'Baseline mismatch.'
  install -o root -g "$svc" -m 0640 "$release/reload.json" "$etc/.reload-$id"
  replaced_marker=1
  mv -T -- "$etc/.reload-$id" "$marker"
  changed=1
  replace_runner "$candidate"
  [[ $(digest "$runner") == "$new" ]] || fail 'New runner mismatch.'
else
  [[ $(digest "$runner") == "$new" && $(digest "$baseline") == "$old" ]] || fail 'Rollback files changed before the switch.'
  if [[ -f $marker ]]; then mv -T -- "$marker" "$etc/reload-inactive-$id"; fi
  changed=1
  replace_runner "$baseline"
  [[ $(digest "$runner") == "$old" ]] || fail 'Original runner mismatch.'
fi
[[ $(digest "$journal") == "$before" ]] || fail 'Unexpected checkpoint mutation.'
start=$(date +%s)
flock -u 8
locked=0
stopped=0
handoff=1
systemctl start "$svc"
for attempt in {1..40}; do
  if systemctl is-active --quiet "$svc" && runuser -u "$svc" -- /usr/bin/node -e '
    const h=JSON.parse(require("fs").readFileSync(process.argv[1]));
    if(!["upgrade","rollback"].includes(process.argv[3]))process.exit(1);
    const reload=process.argv[3]==="upgrade";
    const expected=reload?JSON.parse(require("fs").readFileSync(process.argv[4])).factory:undefined;
    if(!(h.at>=Number(process.argv[2])&&["idle","pending"].includes(h.status)&&
      Number.isSafeInteger(h.block)&&Number.isSafeInteger(h.nonce)&&h.reloadFactory===expected&&
      (reload?h.reloadEnabled===true:h.reloadEnabled===undefined)))process.exit(1);
    console.log(JSON.stringify({at:h.at,block:h.block,action:h.action,status:h.status,nonce:h.nonce,
      reload:!!h.reloadEnabled,factory:h.reloadFactory}));' "$state/health.json" "$start" "$mode" "$marker"; then
    echo "Confirmed $mode on the original service."
    exit 0
  fi
  sleep 2
done
if [[ $mode == upgrade ]]; then touch "$etc/disable-reload"; fi
fail 'No verified heartbeat. Further reload work is disabled. Inspect service status and pending receipts before any rollback.'
