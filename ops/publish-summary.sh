#!/bin/sh
set -eu
umask 027
cd /run/inkmine-summary
tmp=$(mktemp ./report.XXXXXXXX)
trap 'rm -f "$tmp"' EXIT
rc=0
/usr/bin/journalctl -u inkmine-probe.service --since '24 hours ago' --no-pager -o cat |
    /usr/bin/node /usr/local/lib/inkmine-probe/ops/probe.mjs --report > "$tmp" || rc=$?
# A partial window or failed sample is still a valid report. Never replace the last good JSON on an error.
[ "$rc" -eq 0 ] || [ "$rc" -eq 2 ] || exit "$rc"
[ -s "$tmp" ]
chmod 0640 "$tmp"
mv -f "$tmp" report.json
