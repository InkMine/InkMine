#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
ulimit -c 0
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
unset NODE_OPTIONS NODE_PATH NODE_EXTRA_CA_CERTS NODE_TLS_REJECT_UNAUTHORIZED NODE_DEBUG SSLKEYLOGFILE
[[ $EUID -eq 0 && -t 0 && -t 1 && $# -eq 0 ]] || { echo 'Run interactively as root from a verified package.' >&2; exit 1; }
cd -- "$(dirname -- "$0")"
sha256sum --check --strict SHA256SUMS
for tool in systemctl systemd-creds systemd-ask-password runuser flock /usr/bin/node; do command -v "$tool" >/dev/null; done
/usr/bin/node -e 'const [a,b] = process.versions.node.split(".").map(Number); if(a<18||a===18&&b<20)process.exit(1)'
/usr/bin/node runner.cjs --self-test
svc=inkmine-settlement
opt=/opt/$svc
etc=/etc/$svc
state=/var/lib/$svc
unit=/etc/systemd/system/$svc.service
exec 9>/run/inkmine-settlement-setup.lock
flock -n 9
if systemctl is-active --quiet "$svc" || systemctl is-enabled --quiet "$svc" 2>/dev/null; then
  echo 'Service active or enabled. To resume an existing install use systemctl and preserve its journal.' >&2
  exit 1
fi
if [[ -e $etc/manifest.json ]]; then
  cmp "$etc/manifest.json" manifest.json && cmp "$opt/runner.cjs" runner.cjs || { echo 'Package mismatch. Refusing replacement.' >&2; exit 1; }
else
  [[ ! -e $state && ! -e $unit ]] || { echo 'Existing state found. Do not reset the checkpoint.' >&2; exit 1; }
  if ! getent passwd "$svc" >/dev/null; then useradd --system --no-create-home --user-group --home-dir /nonexistent --shell /usr/sbin/nologin "$svc"; fi
  [[ $(getent passwd "$svc" | cut -d: -f6-7) == /nonexistent:/usr/sbin/nologin && $(id -gn "$svc") == "$svc" && $(id -u "$svc") != 0 ]]
  install -d -m 0755 -o root -g root "$opt"
  install -d -m 0750 -o root -g "$svc" "$etc"
  install -m 0644 -o root -g root runner.cjs "$opt/"
  install -m 0640 -o root -g "$svc" manifest.json "$etc/"
fi
install -d -m 0700 -o "$svc" -g "$svc" "$state"
install -m 0644 -o root -g root "$svc.service" "$unit"
systemctl daemon-reload
cd "$opt"
runner() { runuser -u "$svc" -- /usr/bin/flock -n -F "$state/service.lock" /usr/bin/node "$opt/runner.cjs" "$@"; }
echo 'Ink 57073. Compare this deployment with the reviewed mainnet receipts.'
cat "$etc/manifest.json"
echo 'Owner 0xc91c538cbB71C6E1C63361F816F9Ccdb4fD5dD9c'
echo 'Dev   0x4B390e80e8863A14b44EAB4B365588f1e4A1d2D4'
if [[ ! -e $state/journal ]]; then
  echo 'Checking the paused launch, gas, both RPCs and drand...'
  runner --prepare > "$etc/candidate.json"
  cat "$etc/candidate.json"
  echo 'Compare the Keeper and exact next nonce with your wallet history. No pending or prior unresolved submissions are allowed.'
  read -r -p 'If correct type REVIEWED > ' answer
  [[ $answer == REVIEWED ]] || exit 1
  install -m 0640 -o root -g "$svc" "$etc/candidate.json" "$etc/approved-baseline.json"
  runner --initialize
fi
runner --check
echo 'This role pays ETH for settlement, jackpot draws, refunds, AutoMiner, swap bounds and purchases.'
echo 'Direct on-chain quotes. Full eligible USDC budgets. Alerts from 250 USDC. Quoter prices may be manipulated.'
echo 'Live minimum outputs remain callable by anyone for up to 120 seconds. Failed fills may leave a budget pending.'
echo 'To disable future Keeper purchase attempts start with /etc/inkmine-settlement/settle-only present.'
echo 'At most 14M gas at 0.2 gwei, up to 0.0028 ETH execution per transaction. L1 fees are additional. Recurring actions can consume this wallet balance.'
echo 'The local systemd host key encrypts the credential. Root on this host can decrypt it.'
read -r -p 'To authorize the settlement Keeper on mainnet type START > ' answer
[[ $answer == START ]] || exit 1
systemd-ask-password --timeout=180 'Only the private key for Keeper 0xD7F59904C285779A272C10d4557ED3ed74F8599b' |
  systemd-creds encrypt --with-key=host --name=keeper.key - - > "$etc/keeper.next"
chmod 0600 "$etc/keeper.next"
mv --no-target-directory "$etc/keeper.next" "$etc/keeper.cred"
start=$(date +%s)
systemctl reset-failed "$svc" 2>/dev/null || true
systemctl start "$svc"
for i in {1..30}; do
  if [[ -f $state/health.json ]] && /usr/bin/node -e '
     const h=JSON.parse(require("fs").readFileSync(process.argv[1]));
     if(!(h.at>=Number(process.argv[2]) && h.paused && h.status==="idle" && h.action==="idle" && typeof h.purchasesEnabled==="boolean"))process.exit(1)' "$state/health.json" "$start"; then
    systemctl is-active --quiet "$svc"
    systemctl enable "$svc"
    cat "$state/health.json"
    echo 'Settlement Keeper running. Mining remains paused. Verify purchasesEnabled above.'
    exit 0
  fi
  sleep 2
done
systemctl stop "$svc"
echo 'First paused heartbeat missing. Stopped. Inspect journalctl -u inkmine-settlement -n 20 and retry this same package.' >&2
exit 1
