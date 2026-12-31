import {test} from "node:test";
import assert from "node:assert/strict";
import {evaluateInkAlerts,inkAlertLevels} from "../scripts/ink-alerts.mjs";
import {createTelegramPairing,discoverTelegramChat,isPrivateChatId,isTelegramToken,sendTelegramAlerts,verifyTelegramChat}
  from "../scripts/ink-telegram.mjs";

// All requests are simulated. These identifiers are intentionally synthetic.
const bot=123456789,token=String(bot)+":"+"x".repeat(35);
const uid=1234567890123,chatId=String(uid);
const chat={id:uid,type:"private"};
const me={id:bot,is_bot:true};
const base={enabled:true,token,chatId};
const incident=evaluateInkAlerts({},null,{now:1800000000}).events;
const ok=result=>({ok:true,json:async()=>({ok:true,result})});
const update=pairing=>({update_id:2,message:{date:pairing.issuedAt,message_id:2,chat,from:{id:uid,is_bot:false},text:pairing.command}});
function mock(pairing,override={}){
  const calls=[];
  const fetchImpl=async(url,opts)=>{
    const method=url.split("/").at(-1);
    const body=JSON.parse(opts.body);
    calls.push({url,method,body,opts});
    if(Object.hasOwn(override,method))return override[method](body);
    if(method==="getMe")return ok(me);
    if(method==="getWebhookInfo")return ok({url:"",pending_update_count:1});
    if(method==="getUpdates")return ok([update(pairing)]);
    if(method==="getChat")return ok(chat);
    if(method==="sendMessage")return ok({chat,from:me,message_id:1,text:body.text});
    throw Error("Unknown method");
  };
  return {calls,fetchImpl};
}

test("validation, opt in and empty batches never access the network",async()=>{
  assert.equal(isTelegramToken(token),true);
  assert.equal(isPrivateChatId(chatId),true);
  const {calls,fetchImpl}=mock();
  const options={...base,fetchImpl};
  for(const id of ["-100123","@someone","0","01","1e8",uid,"9999999999999999","123\n"]){
    assert.equal(isPrivateChatId(id),false);
    assert.equal((await sendTelegramAlerts(incident,{...options,chatId:id})).status,"failed");
  }
  for(const bad of ["",null,"a:b",token+"/bad",token+"?bad",token+"\n",token+"#","0"+token]){
    assert.equal(isTelegramToken(bad),false);
    assert.equal((await sendTelegramAlerts(incident,{...options,token:bad})).status,"failed");
  }
  assert.equal((await sendTelegramAlerts(incident,{fetchImpl})).status,"disabled");
  assert.equal((await sendTelegramAlerts(incident,{...options,enabled:"true"})).status,"disabled");
  assert.equal((await discoverTelegramChat({fetchImpl,token})).status,"disabled");
  assert.deepEqual(await discoverTelegramChat(null),{status:"disabled"});
  assert.deepEqual(await sendTelegramAlerts(incident,null),{sent:0,status:"disabled"});
  assert.equal((await sendTelegramAlerts([],options)).status,"empty");
  assert.equal(calls.length,0);
});

test("one in-memory private challenge, with or without the Start button, no receipt or write",async()=>{
  for(const count of [1,2]){
    const previous=createTelegramPairing();
    const pairing=createTelegramPairing();
    assert.ok(Object.isFrozen(pairing));
    assert.match(pairing.command,/^\/start [A-Za-z0-9_-]{24}$/);
    assert.equal(pairing.expiresAt-pairing.issuedAt,600);
    assert.notEqual(pairing.code,previous.code);
    const challenge=update(pairing);
    const start={update_id:1,message:{...challenge.message,message_id:1,text:"/start"}};
    const {calls,fetchImpl}=mock(pairing,{
      getWebhookInfo:()=>ok({url:"",pending_update_count:count}),
      getUpdates:()=>ok(count===1?[challenge]:[start,challenge])
    });
    const options={...base,pairing,fetchImpl};
    assert.deepEqual(await discoverTelegramChat(options),{status:"paired",chatId});
    assert.deepEqual(await discoverTelegramChat(options),{status:"failed"});
    assert.deepEqual(calls.map(x=>x.method),["getMe","getWebhookInfo","getUpdates","getChat"]);
    assert.deepEqual(calls[2].body,{limit:100,timeout:0});
  }
});

test("a fresh challenge works after pairing succeeded but SSH install failed, without confirming any updates",async t=>{
  let now=1800000000;
  t.mock.method(Date,"now",()=>now*1000);
  const old=createTelegramPairing();
  const initial=mock(old);
  assert.deepEqual(await discoverTelegramChat({...base,pairing:old,fetchImpl:initial.fetchImpl}),{status:"paired",chatId});
  now+=900;
  const pairing=createTelegramPairing();
  const original=update(old);
  const rows=[
    {update_id:1,message:{...original.message,message_id:1,text:"/start"}},
    original,
    {update_id:3,message:{...update(pairing).message,message_id:3,text:"/start"}},
    {update_id:4,message:{...update(pairing).message,message_id:4}}
  ];
  const {calls,fetchImpl}=mock(pairing,{
    getWebhookInfo:()=>ok({url:"",pending_update_count:rows.length}),
    getUpdates:()=>ok(rows)
  });
  const options={...base,pairing,fetchImpl};
  assert.deepEqual(await discoverTelegramChat(options),{status:"paired",chatId});
  assert.deepEqual(await discoverTelegramChat(options),{status:"failed"});
  assert.deepEqual(calls.map(c=>c.method),["getMe","getWebhookInfo","getUpdates","getChat"]);
  assert.deepEqual(calls[2].body,{limit:100,timeout:0});
});

test("superseded challenges, duplicate current codes, foreign messages and wrong order cannot pair",async t=>{
  let now=1800000000;
  t.mock.method(Date,"now",()=>now*1000);
  const old=createTelegramPairing();
  now+=10;
  const pairing=createTelegramPairing();
  const stale=mock(old);
  assert.deepEqual(await discoverTelegramChat({...base,pairing:old,fetchImpl:stale.fetchImpl}),{status:"failed"});
  assert.equal(stale.calls.length,0);
  now+=2;
  const earlier={update_id:1,message:{...update(old).message,message_id:1}};
  const last=update(pairing);
  const other=fields=>({...earlier,message:{...earlier.message,...fields}});
  for(const rows of [
    [earlier],[earlier,other({text:"/start"})],
    [other({text:"unrelated"}),last],[other({text:"/start malformed"}),last],
    [other({date:now-1}),last],[other({date:last.message.date,text:pairing.command}),last],
    [other({chat:{...chat,id:uid+1},from:{id:uid+1,is_bot:false}}),last],
    [other({forward_origin:{}}),last],[other({chat:{...chat,type:"group"}}),last],
    [last,earlier],[earlier,{...last,update_id:1}],
    [last,{update_id:3,message:{...last.message,text:"/start"}}]
  ]){
    const {calls,fetchImpl}=mock(pairing,{
      getWebhookInfo:()=>ok({url:"",pending_update_count:rows.length}),
      getUpdates:()=>ok(rows)
    });
    assert.deepEqual(await discoverTelegramChat({...base,pairing,fetchImpl}),{status:"failed"});
    assert.deepEqual(calls.map(c=>c.method),["getMe","getWebhookInfo","getUpdates"]);
    assert.deepEqual(calls.at(-1).body,{limit:100,timeout:0});
  }
});

test("a verification still in flight cannot complete if replaced or expired",async t=>{
  let now=1800000000;
  t.mock.method(Date,"now",()=>now*1000);
  for(const during of [()=>createTelegramPairing(),()=>{now+=600;}]){
    const pairing=createTelegramPairing();
    const {fetchImpl}=mock(pairing,{getChat:()=>{during();return ok(chat);}});
    assert.deepEqual(await discoverTelegramChat({...base,pairing,fetchImpl}),{status:"failed"});
  }
});

test("concurrent checks of the current challenge succeed at most once",async()=>{
  const pairing=createTelegramPairing();
  const {fetchImpl,calls}=mock(pairing);
  const verify=()=>discoverTelegramChat({...base,pairing,fetchImpl});
  const results=await Promise.all([verify(),verify()]);
  assert.deepEqual(results.map(r=>r.status).sort(),["failed","paired"]);
  assert.ok(calls.every(c=>["getMe","getChat","getUpdates","getWebhookInfo"].includes(c.method)));
  assert.ok(calls.filter(c=>c.method==="getUpdates").every(c=>!Object.hasOwn(c.body,"offset")));
});

test("configured private chat verification reads only bot and chat metadata and returns status only",async()=>{
  const {calls,fetchImpl}=mock();
  assert.deepEqual(await verifyTelegramChat({token,chatId,fetchImpl}),{status:"disabled"});
  for(const invalid of [{token:"bad"},{chatId:"-123"},{chatId:String(bot)},{chatId:"@name"}]){
    assert.deepEqual(await verifyTelegramChat({...base,...invalid,fetchImpl}),{status:"failed"});
  }
  assert.equal(calls.length,0);
  assert.deepEqual(await verifyTelegramChat({...base,fetchImpl}),{status:"verified"});
  assert.deepEqual(calls.map(c=>[c.method,c.body]),[["getMe",{}],["getChat",{chat_id:uid}]]);
  for(const override of [
    {getMe:()=>ok({...me,is_bot:false})},{getMe:()=>ok({...me,id:bot+1})},
    {getChat:()=>ok({...chat,type:"group"})},{getChat:()=>ok({...chat,id:uid+1})},
    {getChat:()=>{throw Error(token+chatId);}}
  ]){
    const client=mock(null,override);
    assert.deepEqual(await verifyTelegramChat({...base,fetchImpl:client.fetchImpl}),{status:"failed"});
    assert.deepEqual(client.calls.map(c=>c.method),override.getMe?["getMe"]:["getMe","getChat"]);
  }
});

test("copied, expired, stale, forwarded, non-private or ambiguous sender challenges fail closed",async t=>{
  const pairing=createTelegramPairing(),challenge=update(pairing);
  const changed=fields=>({...challenge,message:{...challenge.message,...fields}});
  const overrides=[
    {getMe:()=>ok({...me,id:bot+1})},{getWebhookInfo:()=>ok({url:"https://example.invalid",pending_update_count:1})},
    {getWebhookInfo:()=>ok({url:"",pending_update_count:100})},{getUpdates:()=>ok([])},
    {getChat:()=>ok({...chat,id:uid+1})},{getChat:()=>ok({...chat,type:"group"})},
    ...[{date:pairing.issuedAt-1},{text:"/start"},{text:pairing.command+" "},{sender_chat:chat},
      {forward_origin:{}},{chat:{...chat,type:"supergroup"}},{from:{id:uid+1,is_bot:false}},
      {from:{id:uid,is_bot:true}}].map(fields=>({getUpdates:()=>ok([changed(fields)])})),
    {getWebhookInfo:()=>ok({url:"",pending_update_count:2}),getUpdates:()=>ok([
      {update_id:1,message:{...challenge.message,text:"/start",from:{id:uid+1,is_bot:false},chat:{...chat,id:uid+1}}},
      challenge])}
  ];
  for(const override of overrides){
    const {calls,fetchImpl}=mock(pairing,override);
    assert.deepEqual(await discoverTelegramChat({...base,pairing,fetchImpl}),{status:"failed"});
    assert.ok(!calls.some(c=>c.method==="sendMessage"));
  }
  const {fetchImpl,calls}=mock(pairing);
  assert.deepEqual(await discoverTelegramChat({...base,pairing:{...pairing},fetchImpl}),{status:"failed"});
  t.mock.method(Date,"now",()=>pairing.expiresAt*1000);
  assert.deepEqual(await discoverTelegramChat({...base,pairing,fetchImpl}),{status:"failed"});
  assert.equal(calls.length,0);
});

test("all current alert codes fit a single plain message with no caller content or secrets",async()=>{
  const events=Object.entries(inkAlertLevels).map(([code,level])=>({
    code,kind:"reminder",level,at:1800000000,since:1799999999,note:"sensitive",url:"https://example.invalid"
  }));
  const {fetchImpl,calls}=mock();
  assert.deepEqual(await sendTelegramAlerts(events,{...base,fetchImpl}),{sent:events.length,status:"delivered"});
  assert.deepEqual(calls.map(x=>x.method),["getChat","sendMessage"]);
  for(const {url,method,opts} of calls){
    assert.equal(url,"https://api.telegram.org/bot"+token+"/"+method);
    assert.equal(opts.method,"POST");
    assert.equal(opts.redirect,"error");
    assert.equal(opts.credentials,"omit");
    assert.ok(opts.signal instanceof AbortSignal);
  }
  const {body}=calls[1];
  assert.equal(body.chat_id,uid);
  assert.equal(body.protect_content,true);
  assert.deepEqual(body.link_preview_options,{is_disabled:true});
  assert.equal(body.parse_mode,undefined);
  assert.ok(body.text.length<=4096);
  assert.doesNotMatch(body.text,/sensitive|example\.invalid|https:|0x/);
  assert.ok(!body.text.includes(token)&&!body.text.includes(chatId));
  for(const event of events)assert.ok(body.text.includes("("+event.code+")"));
});

test("actual detector event and recovery are accepted, altered levels and malformed data stay local",async()=>{
  const {calls,fetchImpl}=mock();
  const options={...base,fetchImpl};
  assert.equal(incident.length,1);
  const event=incident[0];
  assert.equal((await sendTelegramAlerts(incident,options)).status,"delivered");
  assert.equal((await sendTelegramAlerts([{...event,kind:"recovered",level:"info"}],options)).status,"delivered");
  for(const change of [{kind:"extra"},{level:"info"},{code:"toString"},{code:"__proto__"},{at:0},{since:-1},{at:Infinity}]){
    assert.deepEqual(await sendTelegramAlerts([{...event,...change}],options),{sent:0,status:"failed"});
  }
  assert.equal((await sendTelegramAlerts([event,event],options)).status,"failed");
  assert.equal(calls.length,4);
});

test("private destination preflight, redacted failures and no blind retry after ambiguous receipt",async()=>{
  for(const override of [
    {getChat:()=>ok({...chat,type:"channel"})},{getChat:()=>ok({...chat,id:uid+1})},
    {getChat:()=>({ok:true,redirected:true,json:()=>({ok:true,result:chat})})},
    {getChat:()=>{throw Error(token)}},{sendMessage:()=>{throw Error(token)}},
    {sendMessage:()=>({ok:false,status:429})},{sendMessage:()=>({ok:true,json:async()=>({ok:false,description:token})})},
    {sendMessage:body=>ok({chat,from:me,message_id:1,text:body.text+"!"})},
    {sendMessage:body=>ok({chat:{...chat,type:"group"},from:me,message_id:1,text:body.text})}
  ]){
    const {calls,fetchImpl}=mock(null,override);
    assert.deepEqual(await sendTelegramAlerts(incident,{...base,fetchImpl}),{sent:0,status:"failed"});
    assert.equal(calls.filter(c=>c.method==="sendMessage").length,override.getChat?0:1);
  }
});
