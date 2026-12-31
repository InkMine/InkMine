#!/bin/bash
# No journal, environment or raw heartbeat output. This helper is not an SSH command.
set -eu
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
unit=inkmine-keeper.service
health=/var/lib/inkmine-keeper/health.json

failed() {
    printf '%s\n' '{"status":"unavailable"}'
    exit 1
}

inspect_health() {
    /usr/bin/env -i /usr/bin/node - "$1" "$2" "$health" <<'NODE'
const fs = require("node:fs")
const [pid, uid, file] = process.argv.slice(2)
try {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
  const st = fs.fstatSync(fd)
  if (!st.isFile() || st.nlink !== 1 || st.uid !== Number(uid) ||
      (st.mode & 0o077) !== 0 || st.size < 2 || st.size > 8192) process.exit(1)
  const data = Buffer.alloc(st.size)
  if (fs.readSync(fd, data, 0, data.length, 0) !== st.size) process.exit(1)
  fs.closeSync(fd)
  const h = JSON.parse(data.toString("utf8"))
  const now = Math.floor(Date.now()/1000)
  if (!Number.isSafeInteger(h.pid) || h.pid <= 1 || String(h.pid) !== pid ||
      !Number.isSafeInteger(h.updatedAt) || now - h.updatedAt > 75 || h.updatedAt > now + 3 ||
      Math.abs(st.mtimeMs/1000 - h.updatedAt) > 10 ||
      !["prelaunch","observer"].includes(h.mode) || !["ok","degraded"].includes(h.status) ||
      h.readOnly !== true || h.executable !== false) process.exit(1)
  console.log(JSON.stringify({mode:h.mode,status:h.status,pid:h.pid,updatedAt:h.updatedAt,
    readOnly:true,executable:false,block:Number.isSafeInteger(h.block) && h.block>0?h.block:null,
    quicknet:["ok","unavailable","pending"].includes(h.quicknet)?h.quicknet:"pending",
    telegram:h.telegram===true,reference:h.reference===true,
    telegramCheck:h.telegram!==true?"disabled":
      ["verified","failed"].includes(h.telegramCheck)?h.telegramCheck:"pending",
    routeCheck:["ok","unavailable","on-demand"].includes(h.routeCheck)?h.routeCheck:"pending"}))
} catch {
  process.exit(1)
}
NODE
}

systemctl is-active --quiet "$unit" || failed
pid=$(systemctl show "$unit" -p MainPID --value) || failed
uid=$(id -u inkmine-keeper) || failed
result=$(inspect_health "$pid" "$uid") || failed
[[ "$pid" == "$(systemctl show "$unit" -p MainPID --value)" ]] || failed
printf '%s\n' "$result"
