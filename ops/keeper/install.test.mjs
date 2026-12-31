import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {existsSync,mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

const load=name=>readFileSync(new URL(name,import.meta.url),"utf8");
const installer=load("install.sh"),status=load("status.sh"),unit=load("inkmine-keeper.service");
const bash=process.platform==="win32" ? [
  join(process.env.ProgramFiles??"C:/Program Files","Git/bin/bash.exe"),
  join(process.env.LOCALAPPDATA??"C:/","Programs/Git/bin/bash.exe")
].find(existsSync) : "/bin/bash";

function scratch(t) {
  const dir=mkdtempSync(join(tmpdir(),"inkmine-keeper-test-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

// Never execute install.sh or status.sh. The isolated shell receives individual
// functions only, with fake unit operations and paths relative to a temp dir.
function extract(...names) {
  return names.map(name=>{
    const start=installer.indexOf(name+"() {");
    const end=installer.indexOf("\n}",start);
    assert.ok(start>=0 && end>start);
    return installer.slice(start,end+2);
  }).join("\n");
}
function shell(cwd,script,parseOnly=false) {
  assert.ok(bash,"Bash or Git Bash is needed for the offline shell fixtures");
  const args=["--noprofile","--norc",...(parseOnly?["-n"]:[])];
  const r=spawnSync(bash,args,{cwd,input:script,encoding:"utf8",timeout:10000,
    env:{PATH:"/usr/bin:/bin",LC_ALL:"C",...(process.platform==="win32"?{SystemRoot:process.env.SystemRoot}:{})}});
  if(r.error) throw r.error;
  assert.notEqual(r.status,null);
  return r;
}

test("Bash syntax, fixed read-only service and no changes to other VPS roles",t=>{
  for(const source of [installer,status]) {
    const r=shell(scratch(t),source,true);
    assert.equal(r.status,0,r.stderr);
  }
  assert.match(unit,/^ExecStart=\/usr\/bin\/node \/opt\/inkmine-keeper\/current\/keeper.cjs --service$/m);
  assert.equal((unit.match(/^ExecStart=/gm)??[]).length,1);
  for(const line of ["User=inkmine-keeper","Group=inkmine-keeper","StateDirectory=inkmine-keeper",
    "StateDirectoryMode=0700","NoNewPrivileges=yes","CapabilityBoundingSet=","ProtectSystem=strict",
    "ProtectHome=yes","SocketBindDeny=any","SystemCallFilter=~listen accept accept4",
    "Restart=always","WantedBy=multi-user.target"]) assert.ok(unit.split("\n").includes(line),line);
  assert.match(installer,/flock -n/);
  assert.match(installer,/PrivateNetwork=yes/);
  assert.match(installer,/keeper\.cjs" --self-test/);
  assert.match(installer,/mv -Tf "\$base\/\.next-\$\$" "\$current"/);
  assert.doesNotMatch(installer+unit+status,/inkmine-(probe|report|publish|summary)|authorized_keys|sshd|journalctl|curl |wget |\bapt(-get)?\b|--broadcast|--sign\b/);
});

test("manifest requires exactly the four named files and valid bytes",t=>{
  const dir=scratch(t);
  const entries={"keeper.cjs":"offline fixture","install.sh":installer,"status.sh":status,"inkmine-keeper.service":unit};
  const rows=Object.entries(entries).map(([name,text])=>{
    writeFileSync(join(dir,name),text);
    return createHash("sha256").update(text).digest("hex")+"  "+name;
  });
  function run(lines) {
    writeFileSync(join(dir,"SHA256SUMS"),lines.join("\n")+"\n");
    return shell(dir,extract("verify_manifest")+'\nregular() { [[ -f "$1" && ! -L "$1" ]]; }\nverify_manifest\n');
  }
  const good=run(rows);
  assert.equal(good.status,0,good.stderr);
  for(const bad of [rows.slice(1),[...rows,rows[0]],[...rows.slice(1),rows[1]],
    [rows[0].replace("keeper.cjs","../keeper.cjs"),...rows.slice(1)]]) assert.notEqual(run(bad).status,0);
  writeFileSync(join(dir,"keeper.cjs"),"changed");
  assert.notEqual(run(rows).status,0);
});

test("missing credentials are optional and only three reviewed names can be passed",t=>{
  const dir=scratch(t);
  function run(mode="600") {
    return shell(dir,extract("fail","credentials")+'\nconfig=.\nregular() { [[ -f "$1" && ! -L "$1" ]]; }\n'+
      'stat() { echo '+mode+'; }\ncredentials\n');
  }
  assert.equal(run().stdout,"[Service]\n");
  writeFileSync(join(dir,"other.json"),"private");
  for(const name of ["observer","reference","telegram"]) writeFileSync(join(dir,name+".json"),"private");
  const r=run();
  assert.equal(r.status,0,r.stderr);
  assert.equal(r.stdout,"[Service]\nLoadCredential=telegram.json:./telegram.json\n"+
    "LoadCredential=reference.json:./reference.json\nLoadCredential=observer.json:./observer.json\n");
  assert.notEqual(run("644").status,0);
  rmSync(join(dir,"telegram.json"));
  assert.doesNotMatch(run().stdout,/telegram/);
});

// Model switching and recovery without touching systemd. All file operations
// use literal paths relative to this test's private scratch directory.
test("repeat activation, rollback on interrupted switch or restart, clean first-install failure",t=>{
  const dir=scratch(t);
  const functions=extract("fail","activate","restore","finish","switch_release");
  const run=(fault,previous=true)=>shell(dir,`set -euo pipefail
base=app
service=unit
dropin=credentials
current=app/ptr
unit=keeper-fixture
previous=${previous?"old":""}
was_active=${previous?"yes":"no"}
was_enabled=$was_active
release=new
backup=backup
switching=no
fault=${fault}
mkdir -p app old new backup
echo new > new/keeper-fixture
echo old > old/keeper-fixture
echo new-config > backup/new.conf
echo old-config > backup/old.conf
${functions}
systemctl() {
  echo "$1" >> calls
  if [[ "$1" == is-failed ]]; then return 1; fi
  if [[ "$1" == restart && "$fault" == restart ]]; then return 1; fi
  return 0
}
# Use a regular file as the link stub so this test needs no Windows symlink privileges.
ln() {
  [[ "$1" == -s && "$3" == "app/.next-$$" && ! -e "$3" ]] || return 1
  echo "$2" > "$3"
}
mv() {
  [[ "$1" == -Tf && "$2" == "app/.next-$$" && "$3" == app/ptr ]] || return 1
  if [[ "$fault" == switch && "$(cat "$2")" == new ]]; then return 1; fi
  command mv -f "$2" "$3"
}
publish_file() { cp "$1" "$2"; }
wait_for_health() { [[ "$fault" != health || "$(cat app/ptr)" == old ]]; }
trap finish EXIT
activate
`);
  const file=name=>readFileSync(join(dir,name),"utf8").trim();
  for(const fault of ["switch","health","restart"]) {
    const r=run(fault);
    assert.equal(r.status,1,r.stderr);
    assert.match(r.stderr,/Restoring prior release/);
    assert.doesNotMatch(r.stderr,/recovery needs operator review/);
    assert.equal(file("app/ptr"),"old");
    assert.equal(file("unit"),"old");
    assert.equal(file("credentials"),"old-config");
    assert.match(file("calls"),/start$/);
  }
  for(let i=0;i<2;i++) {
    const r=run("none");
    assert.equal(r.status,0,r.stderr);
    assert.equal(file("app/ptr"),"new");
    assert.equal(file("credentials"),"new-config");
  }
  assert.equal(run("health",false).status,1);
  for(const path of ["unit","credentials","app/ptr"]) assert.equal(existsSync(join(dir,path)),false);
});

test("fresh read-only heartbeat matches process and never emits untrusted fields",t=>{
  const dir=scratch(t),path=join(dir,"health.json");
  const script=status.split("<<'NODE'\n")[1].split("\nNODE\n")[0];
  const baseline={mode:"prelaunch",status:"degraded",readOnly:true,executable:false,pid:200,
    updatedAt:Math.floor(Date.now()/1000),unexpected:"do not print"};
  function inspect(patch,permissions=0o600) {
    writeFileSync(path,JSON.stringify({...baseline,...patch}),{mode:0o600});
    // Windows lacks POSIX permission bits. Model fstat mode for the JS reader.
    const prelude=`const moduleFS=require("node:fs")
const original=moduleFS.fstatSync
moduleFS.fstatSync=fd=>Object.assign(original(fd),{mode:0o100000|${permissions}})
`;
    return spawnSync(process.execPath,["-","200",String(statSync(path).uid),"health.json"],
      {cwd:dir,input:prelude+script,encoding:"utf8",timeout:5000});
  }
  const unconfigured=inspect({});
  assert.equal(unconfigured.status,0,unconfigured.stderr);
  assert.deepEqual(JSON.parse(unconfigured.stdout),{mode:"prelaunch",status:"degraded",pid:200,
    updatedAt:baseline.updatedAt,readOnly:true,executable:false,block:null,quicknet:"pending",telegram:false,reference:false,
    telegramCheck:"disabled",routeCheck:"pending"});
  const observer=inspect({mode:"observer",status:"ok",block:42,quicknet:"ok",telegram:true,reference:true,
    telegramCheck:"verified",routeCheck:"on-demand"});
  assert.equal(observer.status,0,observer.stderr);
  assert.equal(JSON.parse(observer.stdout).block,42);
  assert.equal(JSON.parse(observer.stdout).telegramCheck,"verified");
  const hidden=JSON.parse(inspect({telegram:true,telegramCheck:"private",routeCheck:"private"}).stdout);
  assert.equal(hidden.telegramCheck,"pending");
  assert.equal(hidden.routeCheck,"pending");
  assert.doesNotMatch(observer.stdout,/do not print/);
  for(const patch of [{pid:201},{updatedAt:baseline.updatedAt-80},{updatedAt:baseline.updatedAt+100},
    {mode:"active"},{readOnly:false},{executable:true},{status:"critical"}]) {
    const r=inspect(patch);
    assert.equal(r.status,1);
    assert.equal(r.stdout,"");
  }
  assert.equal(inspect({},0o644).status,1);
});
