import {test} from "node:test";
import assert from "node:assert/strict";
import {createTelegramPairing} from "../../scripts/ink-telegram.mjs";
import {discoverTelegramChatWithDiagnostics} from "./telegram-pair.mjs";

// All requests are simulated. These identifiers are intentionally synthetic.
const bot=123456789,token=String(bot)+":"+"x".repeat(35);
const uid=1234567890123,chatId=String(uid);
const chat={id:uid,type:"private"};
const me={id:bot,is_bot:true};
const base={enabled:true,token,chatId};
const ok=result=>({ok:true,json:async()=>({ok:true,result})});
const update=pairing=>({update_id:2,message:{date:pairing.issuedAt,message_id:2,chat,from:{id:uid,is_bot:false},text:pairing.command}});
function mock(pairing,override={}){
  const calls=[];
  const fetchImpl=async(url,opts)=>{
    const method=url.split("/").at(-1);
    const body=JSON.parse(opts.body);
    calls.push({method,body});
    if(Object.hasOwn(override,method))return override[method](body);
    if(method==="getMe")return ok(me);
    if(method==="getWebhookInfo")return ok({url:"",pending_update_count:1});
    if(method==="getUpdates")return ok([update(pairing)]);
    if(method==="getChat")return ok(chat);
    throw Error("Unexpected method");
  };
  return {calls,fetchImpl};
}

test("discovery diagnostics expose a single fixed category, no API errors or caller details",async t=>{
  let now=1800000000;
  t.mock.method(Date,"now",()=>now*1000);
  const pairing=createTelegramPairing();
  const last=update(pairing);
  const row=fields=>({...last,message:{...last.message,...fields}});
  const queue=(...rows)=>({
    getWebhookInfo:()=>ok({url:"",pending_update_count:rows.length}),
    getUpdates:()=>ok(rows.map((r,i)=>({...r,update_id:i+1})))
  });
  const detail=token+" "+chatId+" "+pairing.command;
  const cases=[
    ["INVALID_TOKEN",{}, {token:"malformed"}],
    ["CHALLENGE_INVALID",{}, {pairing:{...pairing}}],
    ["NETWORK",{getMe:()=>{throw Error(detail);}}],
    ["NETWORK",{getUpdates:()=>{throw Error(detail);}}],
    ["BOT_AUTH",{getMe:()=>({ok:false,status:401})}],
    ["BOT_AUTH",{getMe:()=>ok({...me,id:uid})}],
    ["BOT_AUTH",{getMe:()=>ok({...me,is_bot:false})}],
    ["API_ERROR",{getWebhookInfo:()=>({ok:true,json:()=>({ok:false,description:detail})})}],
    ["API_ERROR",{getUpdates:()=>({ok:false,status:429})}],
    ["WEBHOOK_ACTIVE",{getWebhookInfo:()=>ok({url:"https://example.invalid/private"})}],
    ["NO_UPDATES",queue()],
    ["QUEUE_CHANGED",{getUpdates:()=>ok([])}],
    ["QUEUE_CHANGED",{getWebhookInfo:()=>ok({url:"",pending_update_count:100})}],
    ["CHALLENGE_MISMATCH",queue(row({text:"/start"}))],
    ["CHALLENGE_MISMATCH",queue(last,last)],
    ["CHALLENGE_MISMATCH",queue(row({text:"/start@OtherBot "+pairing.code}))],
    ["CHAT_HISTORY",queue(row({text:detail}),last)],
    ["CHAT_HISTORY",queue({callback_query:{data:detail}},last)],
    ["MULTIPLE_CHATS",queue(row({chat:{...chat,id:uid+1},from:{id:uid+1,is_bot:false},text:"/start"}),last)],
    ["NOT_PRIVATE",queue(row({chat:{...chat,type:"group"}}))],
    ["NOT_PRIVATE",queue(row({via_bot:me}))],
    ["CHAT_MISMATCH",{getChat:()=>ok({...chat,id:uid+1})}],
    ["CLOCK_SKEW",queue(row({date:now-11}))],
    ["CLOCK_SKEW",queue(row({date:now+11}))]
  ];
  for(const [expected,override,changes] of cases){
    const {calls,fetchImpl}=mock(pairing,override),received=[];
    const onDiagnostic=async(...args)=>{received.push(args);throw Error(detail);};
    const result=await discoverTelegramChatWithDiagnostics({...base,pairing,fetchImpl,onDiagnostic,...changes});
    assert.deepEqual(result,{status:"failed"});
    assert.deepEqual(received,[[expected]]);
    assert.ok(calls.every(({method})=>["getMe","getWebhookInfo","getUpdates","getChat"].includes(method)));
  }
  const received=[];
  const {calls,fetchImpl}=mock(pairing);
  const opts={...base,pairing,fetchImpl,onDiagnostic:code=>received.push(code)};
  assert.deepEqual(await discoverTelegramChatWithDiagnostics({...opts,enabled:false}),{status:"disabled"});
  assert.deepEqual(received,[]);
  now+=600;
  assert.deepEqual(await discoverTelegramChatWithDiagnostics(opts),{status:"failed"});
  assert.deepEqual(received,["CHALLENGE_EXPIRED"]);
  assert.deepEqual(calls,[]);
});

test("small server drift and repeated Telegram Start buttons still require the latest one-time challenge",async t=>{
  const now=1800000000;
  t.mock.method(Date,"now",()=>now*1000);
  for(const delta of [-10,-1,0,1,10]){
    const pairing=createTelegramPairing(),diagnostics=[];
    const texts=["/start","/start@MyBot","/start",delta===0?pairing.command:"/start@mybot "+pairing.code];
    const rows=texts.map((text,i)=>({update_id:i+1,message:{...update(pairing).message,
      message_id:i+1,date:now+delta,text,entities:[{type:"bot_command",offset:0,length:text.split(" ")[0].length}]}}));
    const {calls,fetchImpl}=mock(pairing,{
      getMe:()=>ok({...me,username:"MyBot",first_name:"Test",can_join_groups:false}),
      getWebhookInfo:()=>ok({url:"",pending_update_count:rows.length}),
      getUpdates:()=>ok(rows)
    });
    const opts={...base,pairing,fetchImpl,onDiagnostic:code=>diagnostics.push(code)};
    assert.deepEqual(await discoverTelegramChatWithDiagnostics(opts),{status:"paired",chatId});
    assert.deepEqual(diagnostics,[]);
    assert.deepEqual(await discoverTelegramChatWithDiagnostics(opts),{status:"failed"});
    assert.deepEqual(diagnostics,["CHALLENGE_INVALID"]);
    assert.deepEqual(calls.map(c=>c.method),["getMe","getWebhookInfo","getUpdates","getChat"]);
    assert.deepEqual(calls[2].body,{limit:100,timeout:0});
  }
});

test("normalization never confirms pending updates or bypasses a replaced or expired challenge",async t=>{
  let now=1800000000;
  t.mock.method(Date,"now",()=>now*1000);
  for(const mode of ["replaced","expired","repeated","foreign"]){
    const pairing=createTelegramPairing();
    const message=update(pairing).message;
    const tagged="/start@MyBot "+pairing.code;
    const rows=[
      {update_id:1,message:{...message,message_id:1,text:mode==="repeated"?tagged:"/start",date:now-1}},
      {update_id:2,message:{...message,text:mode==="foreign"?tagged.replace("MyBot","OtherBot"):tagged}}
    ];
    const {fetchImpl,calls}=mock(pairing,{
      getMe:()=>ok({...me,username:"MyBot"}),
      getWebhookInfo:()=>ok({url:"",pending_update_count:rows.length}),
      getUpdates:()=>ok(rows),
      getChat:()=>{
        if(mode==="replaced")createTelegramPairing();
        if(mode==="expired")now+=600;
        return ok(chat);
      }
    });
    const diagnostics=[];
    const result=await discoverTelegramChatWithDiagnostics({...base,pairing,fetchImpl,onDiagnostic:d=>diagnostics.push(d)});
    assert.deepEqual(result,{status:"failed"});
    assert.deepEqual(diagnostics,[mode==="replaced"?"CHALLENGE_INVALID":mode==="expired"?"CHALLENGE_EXPIRED":"CHALLENGE_MISMATCH"]);
    assert.deepEqual(calls[2],{method:"getUpdates",body:{limit:100,timeout:0}});
    assert.equal(calls.some(c=>c.method==="sendMessage"),false);
  }
});
