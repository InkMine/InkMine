import test from "node:test";
import assert from "node:assert/strict";
import {localProxy,pairingNetwork,systemTelegramProxy} from "./telegram-network.mjs";
import {pair,explainFailure} from "./windows.mjs";

const synthetic="123456:"+"x".repeat(38);
test("Windows discovery allows only an unauthenticated loopback system proxy or a direct connection",()=>{
  assert.equal(localProxy("DIRECT\r\n"),null);
  assert.equal(localProxy("http://127.0.0.1:8123/"),"http://127.0.0.1:8123");
  assert.equal(localProxy("http://localhost:8000/"),"http://127.0.0.1:8000");
  assert.equal(localProxy("http://[::1]:8123/"),"http://[::1]:8123");
  for(const invalid of ["","http://localhost:8888/p","http://proxy.example","https://127.0.0.1",
    "http://x@localhost:8080","http://localhost:9000?debug","http://127.0.0.1:99999"])
    assert.throws(()=>localProxy(invalid));
  const source={SystemRoot:"C:/Windows",USERPROFILE:"C:/User",ProgramData:"C:/Data",PRIVATE:synthetic};
  assert.equal(systemTelegramProxy(source,(_exe,args,opts)=>{
    assert.equal(opts.shell,false);
    assert.equal(opts.windowsHide,true);
    assert.ok(!JSON.stringify([args,opts.env]).includes(synthetic));
    return {status:0,stdout:"DIRECT"};
  }),null);
});

test("pairing transport checks the public root first, ignores redirects and disallows unrelated requests",async()=>{
  let called=0,closed=false;
  const dispatcher={close:async()=>{closed=true;}};
  const n=await pairingNetwork({proxy:"http://127.0.0.1:8123",createProxy:async()=>dispatcher,
    transport:async(url,options)=>{
      called++;
      assert.equal(options.redirect,"manual");
      assert.equal(options.dispatcher,dispatcher);
      assert.ok(!options.headers?.authorization);
      if(called===1){
        assert.equal(url,"https://api.telegram.org/");
        assert.equal(options.method,"GET");
        return new Response(null,{status:302});
      }
      return Response.json({ok:true,result:{}});
    }});
  const base="https://api.telegram.org/bot"+synthetic+"/";
  const init={method:"POST",body:"{}"};
  await assert.rejects(n.fetchImpl(base+"getMe",init));
  await n.probe();
  for (const m of ["getMe","getWebhookInfo","getUpdates","getChat"])
    await n.fetchImpl(base+m,init);
  for(const url of [base+"sendMessage",base+"getMe?x",base+"deleteWebhook","https://other.invalid/"])
    await assert.rejects(n.fetchImpl(url,init));
  await n.close();
  assert.equal(called,5);
  assert.ok(closed);
  await assert.rejects(n.fetchImpl(base+"getMe",init));
});

test("network failure precedes secret entry, retrying a delayed update never echoes the token",async()=>{
  let opened=0,closed=0,calls=0;
  const prompt=async(_label,secret)=>{opened++;return secret?synthetic:"";};
  const log=[];
  const options={open:async()=>({probe:async()=>{throw Error();},close:async()=>{closed++;}}),
    prompt,log:line=>log.push(line)};
  await assert.rejects(pair(options),e=>e.operatorCode===47);
  assert.equal(opened,0);
  const network={probe:async()=>{},fetchImpl:async()=>{},close:async()=>{closed++;}};
  const result=await pair({...options,open:async()=>network,discover:async params=>{
    assert.equal(params.fetchImpl,network.fetchImpl);
    assert.equal(params.token,synthetic);
    if(!calls++){params.onDiagnostic("NO_UPDATES");return {status:"failed"};}
    return {status:"paired",chatId:"7711"};
  }});
  assert.equal(result.chatId,"7711");
  assert.equal(closed,2);
  assert.ok(!log.join("").includes(synthetic));
  await assert.rejects(pair({...options,open:async()=>network,discover:async params=>{
    params.onDiagnostic("WEBHOOK_ACTIVE");return {status:"failed"};
  }}),e=>e.operatorCode===50 && explainFailure(50).includes("webhook"));
});
