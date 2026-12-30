import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {existsSync} from "node:fs";
import {join} from "node:path";
import {runWindowsSsh,sshArgs,windowsSshEnv} from "./windows-probe.mjs";

const source={
  SystemRoot:"C:/Windows",ProgramData:"C:/ProgramData",USERPROFILE:"C:/Users/Guest",
  TEMP:"C:/Temp",TMP:"C:/Temp",SSH_ASKPASS:"unwanted",UNRELATED:"unwanted"
};

test("Windows SSH retains ProgramData while excluding unrelated variables",()=>{
  const env=windowsSshEnv(source);
  assert.deepEqual(Object.keys(env),["SystemRoot","ProgramData","USERPROFILE","TEMP","TMP"]);
  assert.equal(env.ProgramData,source.ProgramData);
  assert.throws(()=>windowsSshEnv({...source,ProgramData:""}),/ProgramData/);
});

test("an offline failure cannot trigger a login or remote installation",()=>{
  let calls=0;
  const invoke=(_ssh,args)=>{
    calls++;
    assert.equal(args[0],"-G");
    return {status:255};
  };
  assert.throws(()=>runWindowsSsh(sshArgs("192.0.2.1","22","install"),source,invoke),
    /自检失败.*255.*尚未连接/);
  assert.equal(calls,1);
});

test("client preflight hides local settings, preserves the terminal and passes on remote status",()=>{
  for (const status of [0,2,255]) {
    const real=sshArgs("192.0.2.1","22","report");
    let calls=0;
    const actual=runWindowsSsh(real,source,(bin,args,opts)=>{
      const offline=calls++===0;
      assert.equal(bin,join(source.SystemRoot,"System32","OpenSSH","ssh.exe"));
      assert.equal(opts.shell,false);
      assert.deepEqual(opts.env,windowsSshEnv(source));
      assert.deepEqual(opts.stdio,offline?["ignore","ignore","inherit"]:"inherit");
      assert.deepEqual(args,offline?["-G",...real]:real);
      return {status:offline?0:status};
    });
    assert.equal(calls,2);
    assert.equal(actual,status);
  }
});

const binary=join(process.env.SystemRoot||"","System32","OpenSSH","ssh.exe");
test("Windows OpenSSH accepts both argument lists offline",{
  skip:process.platform!=="win32" || !existsSync(binary)
},()=>{
  for(const mode of ["install","report"]){
    const args=sshArgs("192.0.2.1","22",mode);
    // -G prints effective settings without opening a connection.
    const result=spawnSync(binary,["-G",...args],{env:windowsSshEnv(),encoding:"utf8",timeout:5000});
    assert.equal(result.error,undefined);
    assert.equal(result.status,0,result.stderr);
    assert.match(result.stdout,/^stricthostkeychecking ask\r?$/m);
  }
});
