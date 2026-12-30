#!/bin/sh
# Run with sh from an audited source tree on the target. No account or keys required.
set -eu
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH
umask 022
cd "$(dirname "$0")/.."

if [ "$(id -u)" != 0 ] || [ ! -d /run/systemd/system ]; then
    echo 'Run as root on a Debian 12 systemd host.' >&2
    exit 1
fi
. /etc/os-release
if [ "$ID" != debian ] || [ "$VERSION_ID" != 12 ]; then
    echo 'This installer targets Debian 12.' >&2
    exit 1
fi
if [ ! -s /etc/ssl/certs/ca-certificates.crt ] || ! /usr/bin/env -i /usr/bin/node -e '
    const [major,minor] = process.versions.node.split(".").map(Number)
    if (major < 18 || (major === 18 && minor < 20) ||
        typeof fetch !== "function" || typeof AbortSignal.timeout !== "function") process.exit(1)
'; then
    echo 'Install Debian 12 nodejs (18.20+ with fetch) and ca-certificates first.' >&2
    exit 1
fi
for f in scripts/probe-ink.mjs ops/probe.mjs; do
    /usr/bin/env -i /usr/bin/node --check "$f"
done
systemd-analyze verify ops/inkmine-probe.service ops/inkmine-probe.timer

base=/usr/local/lib/inkmine-probe
install -d -o root -g root -m 0755 "$base" "$base/ops" "$base/scripts"
install -o root -g root -m 0644 scripts/probe-ink.mjs "$base/scripts/"
install -o root -g root -m 0644 ops/probe.mjs "$base/ops/"
install -o root -g root -m 0644 ops/inkmine-probe.service ops/inkmine-probe.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable inkmine-probe.timer
systemctl restart inkmine-probe.timer
systemctl list-timers --all inkmine-probe.timer
# A degraded first sample should be visible. The next scheduled attempt still runs.
systemctl start inkmine-probe.service
