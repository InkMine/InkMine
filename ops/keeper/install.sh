#!/bin/bash
# Run as root from /root/inkmine-stage.XXXXXXXX. No package downloads or SSH changes.
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
export LC_ALL=C
unset NODE_OPTIONS NODE_PATH NODE_EXTRA_CA_CERTS
base=/opt/inkmine-keeper
config=/etc/inkmine-keeper
state=/var/lib/inkmine-keeper
account=inkmine-keeper
unit=inkmine-keeper.service
service=/etc/systemd/system/$unit
dropin=$service.d/20-credentials.conf
current=$base/current

fail() {
    echo "InkMine Keeper: $1" >&2
    exit 1
}

regular() {
    [[ -f "$1" && ! -L "$1" && "$(stat -c '%u:%g:%h' "$1")" == 0:0:1 ]]
}

trusted_dir() {
    if [[ ! -e "$1" && ! -L "$1" ]]; then
        install -o root -g root -m "$2" -d "$1"
    fi
    [[ -d "$1" && ! -L "$1" && "$(stat -c '%u:%g:%a' "$1")" == "0:0:$2" ]] ||
        fail "unexpected installation directory permissions"
}

verify_manifest() {
    local name
    for name in keeper.cjs install.sh inkmine-keeper.service status.sh SHA256SUMS; do
        regular "$name" || return 1
    done
    # Never interpret a manifest supplying paths, duplicated entries or extra files.
    awk '
      !/^[0-9a-f]+ [ *](keeper\.cjs|install\.sh|inkmine-keeper\.service|status\.sh)$/ ||
      length($1)!=64 || seen[substr($0,67)]++ { bad=1 }
      END { exit (bad || NR!=4) }
    ' SHA256SUMS || return 1
    sha256sum --strict --check --status SHA256SUMS
}

credentials() {
    local name path
    printf '[Service]\n'
    for name in telegram.json reference.json observer.json; do
        path=$config/$name
        if [[ -e "$path" || -L "$path" ]]; then
            regular "$path" && [[ "$(stat -c %a "$path")" == 600 && -s "$path" ]] ||
                fail "credentials must be regular root-owned 0600 files"
            printf 'LoadCredential=%s:%s\n' "$name" "$path"
        fi
    done
}

publish_file() {
    local source=$1 destination=$2
    install -o root -g root -m 0644 "$source" "$destination.next-$$" &&
        mv -Tf "$destination.next-$$" "$destination"
}

switch_release() {
    ln -s "$1" "$base/.next-$$" && mv -Tf "$base/.next-$$" "$current"
}

wait_for_health() {
    local attempt
    for ((attempt=0; attempt<45; attempt++)); do
        if "$current/status.sh" 2>/dev/null > "$backup/health"; then
            cat "$backup/health"
            return 0
        fi
        sleep 1
    done
    return 1
}

restore() {
    # A failed rename leaves the staging link occupied. Reuse this process's name only.
    rm -f -- "$base/.next-$$" || return 1
    systemctl stop "$unit" >/dev/null 2>&1 || true
    if [[ "$was_enabled" == no && -e "$service" ]]; then
        systemctl disable "$unit" >/dev/null 2>&1 || return 1
    fi
    if [[ -z "$previous" ]]; then
        rm -f -- "$current" "$service" "$dropin" || return 1
    else
        switch_release "$previous" || return 1
        publish_file "$previous/$unit" "$service" || return 1
        publish_file "$backup/old.conf" "$dropin" || return 1
    fi
    systemctl daemon-reload || return 1
    if [[ "$was_active" == yes ]]; then
        systemctl reset-failed "$unit" || return 1
        systemctl start "$unit" || return 1
        wait_for_health || return 1
    fi
}

finish() {
    local result=$?
    trap - EXIT INT TERM HUP
    set +e
    if [[ "$switching" == yes ]]; then
        echo "Keeper activation failed. Restoring prior release." >&2
        result=1
        if ! restore; then
            echo "Keeper recovery needs operator review. Preserve $backup." >&2
            exit 1
        fi
    fi
    rm -f -- "$base/.next-$$" "$service.next-$$" "$dropin.next-$$"
    rm -f -- "$backup/health" "$backup/old.conf" "$backup/new.conf"
    rmdir "$backup"
    exit "$result"
}

activate() {
    switching=yes
    switch_release "$release"
    publish_file "$release/$unit" "$service"
    publish_file "$backup/new.conf" "$dropin"
    systemctl daemon-reload
    systemctl enable "$unit"
    if systemctl is-failed --quiet "$unit"; then systemctl reset-failed "$unit"; fi
    systemctl restart "$unit"
    systemctl is-enabled --quiet "$unit"
    wait_for_health || fail "no fresh read-only heartbeat from active PID"
    switching=no
}

main() {
    [[ $# == 0 && $EUID == 0 && -d /run/systemd/system ]] || fail "expected root on systemd"
    # shellcheck source=/dev/null
    . /etc/os-release
    [[ "$ID" == debian && "$VERSION_ID" == 12 ]] || fail "Debian 12 required"
    cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")"
    [[ "$PWD" =~ ^/root/inkmine-stage\.[a-zA-Z0-9]{8}$ && "$(stat -c '%u:%g:%a' .)" == 0:0:700 ]] ||
        fail "use a private /root/inkmine-stage.XXXXXXXX directory"
    exec 9>/run/inkmine-keeper-install.lock
    flock -n 9 || fail "another install is in progress"
    verify_manifest || fail "invalid release checksums"
    bash -n status.sh
    [[ -s /etc/ssl/certs/ca-certificates.crt ]] || fail "missing CA certificates"
    /usr/bin/env -i /usr/bin/node -e '
      const [major,minor] = process.versions.node.split(".").map(Number)
      if (major < 18 || (major === 18 && minor < 20) ||
          typeof fetch !== "function" || typeof AbortSignal.timeout !== "function") process.exit(1)
    ' || fail "Node.js 18.20 or newer required"
    /usr/bin/env -i /usr/bin/node --check keeper.cjs
    systemd-analyze verify "./$unit"

    trusted_dir "$base" 755
    trusted_dir "$base/releases" 755
    trusted_dir "$config" 700
    trusted_dir "$service.d" 755
    previous=
    was_active=no
    was_enabled=no
    if [[ -L "$current" ]]; then
        previous=$(readlink "$current")
        [[ "$previous" =~ ^/opt/inkmine-keeper/releases/[a-f0-9]{64}$ && -d "$previous" && ! -L "$previous" ]] ||
            fail "invalid prior release pointer"
        regular "$service" && regular "$dropin" && cmp -s "$service" "$previous/$unit" ||
            fail "unmanaged service configuration"
        (cd "$previous" && verify_manifest) || fail "prior release verification failed"
        if systemctl is-active --quiet "$unit"; then was_active=yes; fi
        if systemctl is-enabled --quiet "$unit"; then was_enabled=yes; fi
    else
        [[ ! -e "$current" && ! -e "$service" && ! -L "$service" && ! -e "$dropin" && ! -L "$dropin" ]] ||
            fail "unmanaged installation exists"
        if systemctl cat "$unit" >/dev/null 2>&1; then fail "unit name already used"; fi
    fi
    local conf
    for conf in "$service.d/"*.conf; do
        [[ "$conf" == "$dropin" || (! -e "$conf" && ! -L "$conf") ]] || fail "unmanaged unit override"
    done

    if ! id "$account" >/dev/null 2>&1; then
        [[ ! -e "$state" && ! -L "$state" ]] || fail "unmanaged state directory"
        useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$account"
    fi
    [[ "$(id -u "$account")" != 0 && "$(id -Gn "$account")" == "$account" &&
       "$(getent passwd "$account" | cut -d: -f6,7)" == /nonexistent:/usr/sbin/nologin ]] ||
        fail "unexpected Keeper account privileges"
    if [[ -e "$state" || -L "$state" ]]; then
        [[ -d "$state" && ! -L "$state" && "$(stat -c '%U:%G:%a' "$state")" == "$account:$account:700" ]] ||
            fail "unexpected Keeper state permissions"
    fi

    switching=no
    backup=$(mktemp -d "$base/.restore.XXXXXXXX")
    trap finish EXIT
    trap 'exit 1' HUP INT TERM
    if [[ -n "$previous" ]]; then cp "$dropin" "$backup/old.conf"; fi
    credentials > "$backup/new.conf"
    local digest
    digest=$(sha256sum SHA256SUMS | cut -d' ' -f1)
    release=$base/releases/$digest
    if [[ ! -e "$release" && ! -L "$release" ]]; then
        local staging
        staging=$(mktemp -d "$base/releases/.new.XXXXXXXX")
        install -o root -g root -m 0644 keeper.cjs "$unit" SHA256SUMS "$staging/"
        install -o root -g root -m 0755 install.sh status.sh "$staging/"
        chmod 0755 "$staging"
        mv -T "$staging" "$release"
    fi
    trusted_dir "$release" 755
    cmp -s SHA256SUMS "$release/SHA256SUMS" && (cd "$release" && verify_manifest) ||
        fail "stored release differs from upload"
    # Run only the packaged offline self-test, never under the operator or Keeper account.
    systemd-run --quiet --wait --collect -p DynamicUser=yes -p PrivateNetwork=yes \
        -p ProtectSystem=strict -p ProtectHome=yes -p PrivateDevices=yes -p NoNewPrivileges=yes \
        -p RuntimeMaxSec=30s -p StandardOutput=null -p StandardError=null \
        /usr/bin/node "$release/keeper.cjs" --self-test || fail "offline package self-test failed"
    activate
    echo "Keeper release $digest enabled and read-only."
}

main "$@"
