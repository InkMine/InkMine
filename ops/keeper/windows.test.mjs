import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {join} from "node:path";
import {gunzipSync} from "node:zlib";
import {bundle,selfTest,sha} from "./build.mjs";
import {transfer,sshArgs,receipt,remoteScript} from "./windows.mjs";
import {windowsSshEnv} from "../windows-probe.mjs";

const id="ab".repeat(32);
const token="12345:"+"x".repeat(35);
test("offline builds reproduce the same four-file manifest, with no signing transport",async()=>{
  const files=await bundle();
  const digest=sha(files.SHA256SUMS);
  assert.equal(digest,sha((await bundle()).SHA256SUMS));
  selfTest(files["keeper.cjs"]);
  assert.deepEqual(Object.keys(files).sort(),["SHA256SUMS","inkmine-keeper.service","install.sh","keeper.cjs","status.sh"]);
  for(const [key,value] of Object.entries(files)){
    if(key!=="SHA256SUMS")assert.ok(files.SHA256SUMS.includes(sha(value)+"  "+key+"\n"));
  }
  const cred={token,enabled:true,chatId:"921",extra:"do-not-upload"};
  for(const mode of ["install","telegram"]){
    const input=transfer(files,mode,digest,cred);
    const packets=input.toString().trim().split("\n").map(v=>gunzipSync(Buffer.from(v,"base64")));
    assert.equal(packets.length,mode==="telegram"?6:5);
    for(const [index,key] of ["SHA256SUMS","keeper.cjs","install.sh","inkmine-keeper.service","status.sh"].entries())
      assert.deepEqual(packets[index],files[key]);
    if(mode==="telegram")assert.deepEqual(JSON.parse(packets[5]),{enabled:true,token,chatId:"921"});
  }
  assert.throws(()=>transfer(files,"install",id));
  assert.throws(()=>transfer(files,"telegram",digest,{...cred,chatId:"-1"}));
});
test("SSH fixes options, selects a pinned release and carries no secrets in arguments",()=>{
  for(const mode of ["install","status","telegram","reference"]){
    const args=sshArgs("127.0.0.1","22",mode,id);
    assert.ok(args.includes("StrictHostKeyChecking=yes") && args.includes("IdentityAgent=none"));
    assert.ok(!args.join(" ").includes(token));
    assert.ok(args.join(" ").length<7000);
    const body=remoteScript(mode,id);
    assert.equal(Buffer.from(args.at(-1).split("printf %s ")[1].split(" ")[0],"base64").toString(),body);
    assert.ok(body.includes(id) && !body.includes(token));
    if(mode==="status")assert.doesNotMatch(body,/install\.sh|receive|systemctl|mktemp/);
    if(mode==="install")assert.doesNotMatch(body,/telegram\.json|reference\.json/);
    if(process.platform==="win32"){
      const env=windowsSshEnv();
      const exe=join(env.SystemRoot,"System32","OpenSSH","ssh.exe");
      // -G expands the transport settings locally and exits before connecting.
      assert.equal(spawnSync(exe,["-G",...args],{env,stdio:"ignore",shell:false}).status,0);
    }
  }
  for(const bad of ["1.1.1.1; ls","-F","example.org"])assert.throws(()=>sshArgs(bad,"22","install",id));
  assert.throws(()=>remoteScript("sign",id));
  assert.throws(()=>remoteScript("install",id+";ls"));
});
test("no successful install, Telegram or production claim on a missing or unsafe receipt",()=>{
  const h={mode:"prelaunch",status:"ok",readOnly:true,executable:false,block:3,quicknet:"ok",
    updatedAt:1800000000,telegram:false,reference:false,private:token};
  const format=data=>"Keeper release "+id+" enabled and read-only.\n"+JSON.stringify(data);
  const ok=receipt(format(h),"install",id);
  assert.ok(!JSON.stringify(ok).includes(token));
  assert.throws(()=>receipt(JSON.stringify(h),"install",id));
  assert.throws(()=>receipt(format(h),"telegram",id));
  assert.throws(()=>receipt(format({...h,executable:true}),"install",id));
  assert.equal(receipt(format({...h,telegram:true}),"telegram",id).telegram,true);
});
