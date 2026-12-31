import {test} from "node:test";
import assert from "node:assert/strict";
import {evaluateInkAlerts,inkAlertLevels} from "../scripts/ink-alerts.mjs";
import {createTelegramPairing,discoverTelegramChat,isPrivateChatId,isTelegramToken,sendTelegramAlerts}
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
    const pairing=createTelegramPairing();
    assert.ok(Object.isFrozen(pairing));
    assert.match(pairing.command,/^\/start [A-Za-z0-9_-]{24}$/);
    assert.equal(pairing.expiresAt-pairing.issuedAt,600);
    assert.notEqual(pairing.code,createTelegramPairing().code);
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
