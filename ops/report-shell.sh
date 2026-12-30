#!/bin/sh
# Login shell for the restricted viewer. Never interpret the client command.
set -eu
[ "$(id -un)" = inkmine-report ] || exit 1
[ "${SSH_ORIGINAL_COMMAND:-}" = report ] || exit 1
exec /usr/bin/cat /run/inkmine-summary/report.json
