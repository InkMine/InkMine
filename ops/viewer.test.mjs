import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {viewerArgs,viewerInstall} from "./viewer.mjs";

const publicKey="ssh-ed25519 "+"AAAAC3NzaC1lZDI1NTE5AAAAI".padEnd(68,"A");
const host="192.0.2.1";
const text=name=>readFileSync(new URL(name,import.meta.url),"utf8");
test("viewer read is non-interactive, pinned and limited to the report identity and command",()=>{
  const args=viewerArgs("read",host,"22");
  for(const option of ["StrictHostKeyChecking=yes","ClearAllForwardings=yes","IdentityAgent=none",
    "ForwardAgent=no","BatchMode=yes","IdentitiesOnly=yes","PreferredAuthentications=publickey","-T"]) {
    assert.ok(args.includes(option));
  }
  assert.deepEqual(args.slice(-2),["inkmine-report@"+host,"report"]);
  assert.match(args[args.indexOf("-i")+1],/inkmine-report$/);
  assert.doesNotMatch(args.join(" "),/root@|install-viewer/);
  for(const bad of [["shell",host,"22"],["read",host,"0"],["read",host,"65536"],["read","invalid","22"]])
    assert.throws(()=>viewerArgs(...bad));
});
test("grant receives only the public key blob, requires interactive SSH and installs a fixed reader",()=>{
  for(const bad of ["",publicKey+"\nextra","ssh-rsa abc","ssh-ed25519 "+"x".repeat(68)])
    assert.throws(()=>viewerInstall(bad));
  const args=viewerArgs("grant",host,"22",publicKey+" discard_this_comment");
  assert.ok(args.includes("PubkeyAuthentication=no"));
  assert.ok(args.includes("NumberOfPasswordPrompts=1"));
  assert.equal(args.at(-2),"root@"+host);
  assert.ok(args.at(-1).endsWith("sh install-viewer.sh "+publicKey.split(" ")[1]));
  assert.doesNotMatch(args.at(-1),/discard_this_comment/);
  assert.match(text("install-viewer.sh"),/restrict,command=/);
  assert.match(text("report-shell.sh"),/SSH_ORIGINAL_COMMAND:-\}" = report/);
  assert.match(text("report-shell.sh"),/exec \/usr\/bin\/cat \/run\/inkmine-summary\/report.json/);
  assert.match(text("inkmine-summary.service"),/User=inkmine-publish/);
  assert.match(text("inkmine-summary.service"),/NoNewPrivileges=yes/);
});
