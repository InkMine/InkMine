import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {gunzipSync} from "node:zlib";
import {initAccounts,localRoles,accountInventory,verifyUnlockedAddress} from "../scripts/ink-accounts.mjs";
import {files,remoteCommand,sshArgs} from "../ops/windows-probe.mjs";

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),"inkmine-account-fixture-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const env=initAccounts(dir);
  return {dir,env};
}

test("initialize once, keep the four public roles and map to draft fields",t=>{
  const {dir,env}=fixture(t);
  const src=readFileSync(env,"utf8");
  assert.deepEqual(localRoles(dir),{owner:null,launcher:null,keeper:null,feeRecipient:null});
  let data=src;
  for(const [i,key] of ["DEPLOYER","OWNER","DEV","KEEPER"].entries()) {
    data=data.replace("INK_"+key+"_ADDRESS=","INK_"+key+"_ADDRESS=0x"+String(i+1).repeat(40));
  }
  writeFileSync(env,data);
  initAccounts(dir);
  assert.equal(readFileSync(env,"utf8"),data);
  assert.deepEqual(localRoles(dir),{owner:"0x"+"2".repeat(40),launcher:"0x"+"1".repeat(40),
    keeper:"0x"+"4".repeat(40),feeRecipient:"0x"+"3".repeat(40)});
});

test("unrecognized fields, raw secrets, wrong chain and duplicate entries never reach reports",t=>{
  const {dir,env}=fixture(t);
  const src=readFileSync(env,"utf8");
  const fake="a".repeat(64);
  for(const text of [src+"OTHER="+fake,src+"INK_OWNER_ADDRESS="+fake,src.replace("INK_CHAIN_ID=57073","INK_CHAIN_ID=1"),
    src.replace("INK_KEEPER_ADDRESS=","INK_KEEPER_ADDRESS=0x"+fake)]) {
    writeFileSync(env,text);
    assert.throws(()=>localRoles(dir),err=>!err.message.includes(fake));
  }
});

const envelope={version:3,crypto:{ciphertext:"ab".repeat(32),mac:"cd".repeat(32),
  kdf:"scrypt",cipher:"aes-128-ctr",kdfparams:{},cipherparams:{}}};

test("Foundry V3 files without address stay unverified and do not block other roles",t=>{
  const {dir,env}=fixture(t);
  const path=join(dir,"keystores","inkmine-deployer");
  writeFileSync(path,JSON.stringify(envelope));
  assert.equal(localRoles(dir).launcher,null);
  const owner="0x"+"4".repeat(40), launcher="0x"+"2".repeat(40);
  writeFileSync(env,readFileSync(env,"utf8").replace("INK_OWNER_ADDRESS=","INK_OWNER_ADDRESS="+owner)
    .replace("INK_DEPLOYER_ADDRESS=","INK_DEPLOYER_ADDRESS="+launcher));
  const {files,addresses}=accountInventory(dir);
  assert.match(files.deployer,/not embedded/);
  assert.equal(files.owner,"no local keystore");
  assert.equal(addresses.launcher,launcher);
  assert.equal(addresses.owner,owner);
  assert.equal(verifyUnlockedAddress(launcher,launcher+"\r\n"),launcher);
  assert.throws(()=>verifyUnlockedAddress(launcher,owner));
  assert.throws(()=>verifyUnlockedAddress(launcher,launcher+"\n"+owner));
  assert.throws(()=>verifyUnlockedAddress(null,owner));
  writeFileSync(path,JSON.stringify({version:3,crypto:{ciphertext:"bad"}}));
  assert.throws(()=>localRoles(dir),/Invalid encrypted/);
});

test("local metadata supplies the address, conflicting declarations stop the check",t=>{
  const {dir,env}=fixture(t);
  writeFileSync(join(dir,"keystores","inkmine-deployer"),JSON.stringify({
    ...envelope,address:"1".repeat(40)
  }));
  assert.equal(localRoles(dir).launcher,"0x"+"1".repeat(40));
  writeFileSync(env,readFileSync(env,"utf8").replace("INK_DEPLOYER_ADDRESS=","INK_DEPLOYER_ADDRESS=0x"+"3".repeat(40)));
  assert.throws(()=>localRoles(dir),/disagree/);
});

test("SSH installer transmits only the reviewed public probe sources",()=>{
  const cmd=remoteCommand("install");
  assert.deepEqual(files,["scripts/probe-ink.mjs","ops/probe.mjs","ops/install-probe.sh","ops/inkmine-probe.timer","ops/inkmine-probe.service"]);
  const packed=[...cmd.matchAll(/printf %s '([^']+)' .*? > ([^\n]+)/g)];
  assert.equal(packed.length,5);
  for(const [i,[,b64,path]] of packed.entries()){
    assert.equal(path,files[i]);
    const expected=readFileSync(new URL("../"+path,import.meta.url),"utf8").replaceAll("\r\n","\n");
    assert.equal(gunzipSync(Buffer.from(b64,"base64")).toString(),expected);
  }
  assert.doesNotMatch(remoteCommand("report"),/apt-get|install-probe|restart|enable/);
  const args=sshArgs("192.0.2.1","22","report");
  assert.ok(args.includes("StrictHostKeyChecking=ask") && args.includes("ForwardAgent=no"));
  assert.throws(()=>sshArgs("-oProxyCommand=cmd","22","report"));
  assert.throws(()=>sshArgs("192.0.2.1","22 -A","report"));
  assert.throws(()=>remoteCommand("other"));
});
