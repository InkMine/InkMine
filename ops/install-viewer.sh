#!/bin/sh
# Optional, user-authorized report access. The SSH account cannot read the system journal.
set -eu
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH
umask 027
cd "$(dirname "$0")"
base=/usr/local/lib/inkmine-probe
home=/var/lib/inkmine-report
viewer=$base/report-shell
[ "$(id -u)" = 0 ]
[ -f "$base/ops/probe.mjs" ]
systemctl is-active --quiet inkmine-probe.timer
[ "$#" = 1 ]
# Single raw ED25519 public blob only. Options and the forced command are installed here.
[ "${#1}" -eq 68 ]
case "$1" in *[!a-zA-Z0-9+/]*|'' ) exit 1 ;; esac
printf 'ssh-ed25519 %s\n' "$1" | ssh-keygen -lf - >/dev/null
if id inkmine-report >/dev/null 2>&1; then
    [ "$(getent passwd inkmine-report | cut -d: -f6,7)" = "$home:$viewer" ]
    [ "$(id -Gn inkmine-report)" = inkmine-report ]
    [ "$(id -u inkmine-report)" != 0 ]
else
    [ ! -e "$home" ]
    install -o root -g root -m 0755 report-shell.sh "$viewer"
    useradd --system --user-group --no-create-home --home-dir "$home" --shell "$viewer" inkmine-report
fi
if id inkmine-publish >/dev/null 2>&1; then
    [ "$(getent passwd inkmine-publish | cut -d: -f6,7)" = "/nonexistent:/usr/sbin/nologin" ]
    [ "$(id -Gn inkmine-publish)" = inkmine-report ]
    [ "$(id -u inkmine-publish)" != 0 ]
else
    useradd --system --gid inkmine-report --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin inkmine-publish
fi
install -o root -g root -m 0755 report-shell.sh "$viewer"
install -o root -g root -m 0755 publish-summary.sh "$base/publish-summary"
install -d -o root -g inkmine-report -m 0750 "$home" "$home/.ssh"
auth=$home/.ssh/authorized_keys
line="restrict,command=\"$viewer\" ssh-ed25519 $1 inkmine-report-only"
if [ -e "$auth" ] && [ "$(cat "$auth")" != "$line" ]; then
    echo "Different viewer authorization exists. Revoke it before changing the key." >&2
    exit 1
fi
systemd-analyze verify ./inkmine-summary.service ./inkmine-summary.timer
install -o root -g root -m 0644 inkmine-summary.service inkmine-summary.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now inkmine-summary.timer
systemctl start inkmine-summary.service
# Verify the viewer can only consume the published file before enabling key access.
runuser -u inkmine-report -- env SSH_ORIGINAL_COMMAND=report "$viewer" >/dev/null
tmp=$(mktemp "$home/.ssh/.inkmine.XXXXXX")
trap 'rm -f "$tmp"' EXIT
printf '%s\n' "$line" > "$tmp"
chown root:inkmine-report "$tmp"
chmod 0640 "$tmp"
mv -f "$tmp" "$auth"
systemctl is-active inkmine-probe.timer inkmine-summary.timer
