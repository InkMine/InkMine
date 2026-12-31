// Windows pairing only. The shared adapter remains the sole authority for pairing,
// identity checks, challenge consumption and Bot API requests.
import {discoverTelegramChat,isTelegramToken} from "../../scripts/ink-telegram.mjs";
const seconds=()=>Math.floor(Date.now()/1000);
const maxDrift=10;

function command(text,username) {
  if(typeof text!=="string" || typeof username!=="string")return text;
  const tagged=/^\/start@([A-Za-z0-9_]{1,32})( .*)?$/.exec(text);
  return tagged && tagged[1].toLowerCase()===username.toLowerCase()?"/start"+(tagged[2]??""):text;
}

// Keep the whole queue, including any unrelated records. Never skip or acknowledge
// an update. Normalize only a direct bot mention and a small, uniform clock offset.
function prepareUpdates(rows,pairing,username,count){
  if(!Array.isArray(rows))return {code:"API_ERROR"};
  if(!rows.length || rows.length!==count)return {code:"QUEUE_CHANGED"};
  const chats=new Set();
  let prior=-1,date=0;
  for(const row of rows){
    if(!Number.isSafeInteger(row?.update_id) || row.update_id<=prior)return {code:"QUEUE_CHANGED"};
    prior=row.update_id;
    const m=row.message;
    if(!m || Object.keys(row).length!==2)return {code:"CHAT_HISTORY"};
    if(m.chat?.type!=="private" || m.from?.is_bot!==false || m.from.id!==m.chat.id ||
      ["forward_origin","forward_from","forward_date","is_automatic_forward","via_bot","sender_chat",
        "sender_business_bot","business_connection_id","edit_date"].some(k=>Object.hasOwn(m,k)))
      return {code:"NOT_PRIVATE"};
    chats.add(m.chat.id);
    if(!Number.isSafeInteger(m.date) || m.date<=0 || m.date<date)return {code:"CLOCK_SKEW"};
    date=m.date;
  }
  if(chats.size!==1)return {code:"MULTIPLE_CHATS"};
  const commands=rows.map(r=>command(r.message.text,username));
  if(commands.at(-1)!==pairing.command || commands.slice(0,-1).includes(pairing.command))
    return {code:"CHALLENGE_MISMATCH"};
  const now=seconds();
  const offset=Math.min(now,Math.max(date,pairing.issuedAt))-date;
  if(Math.abs(offset)>maxDrift || date>=pairing.expiresAt)return {code:"CLOCK_SKEW"};
  return {code:"CHAT_HISTORY",updates:rows.map((r,i)=>({...r,message:{
    ...r.message,text:commands[i],date:r.message.date+offset
  }}))};
}

export async function discoverTelegramChatWithDiagnostics(options={}) {
  let code="API_ERROR";
  try{
    if(options?.enabled!==true)return {status:"disabled"};
    const {token,pairing,fetchImpl=globalThis.fetch}=options;
    const localStatus=()=>!isTelegramToken(token)?"INVALID_TOKEN":
      seconds()>=pairing?.expiresAt?"CHALLENGE_EXPIRED":
      seconds()<pairing?.issuedAt?"CLOCK_SKEW":"CHALLENGE_INVALID";
    let username,count,expectedId;
    const observe=async(url,request)=>{
      const method=url.slice(url.lastIndexOf("/")+1);
      code="NETWORK";
      const response=await fetchImpl(url,request);
      code=response?.status===401 || (method==="getMe" && [403,404].includes(response?.status))
        ?"BOT_AUTH":"API_ERROR";
      if(response?.ok!==true || response.redirected)return response;
      const envelope=await response.json();
      if(envelope?.ok===true && envelope.result!=null){
        const value=envelope.result;
        if(method==="getMe"){
          username=value.username;
          code="BOT_AUTH";
        }else if(method==="getWebhookInfo"){
          count=value.pending_update_count;
          if(value.url)code="WEBHOOK_ACTIVE";
          else if(count===0)code="NO_UPDATES";
          else if(count>=100)code="QUEUE_CHANGED";
        }else if(method==="getUpdates"){
          const summary=prepareUpdates(value,pairing,username,count);
          code=summary.code;
          if(summary.updates){
            expectedId=summary.updates.at(-1).message.chat.id;
            return {ok:true,json:async()=>({...envelope,result:summary.updates})};
          }
        }else if(method==="getChat"){
          code=value.type==="private" && value.id===expectedId
            ?localStatus():"CHAT_MISMATCH";
        }
      }
      return {ok:true,json:async()=>envelope};
    };
    code=localStatus();
    const result=await discoverTelegramChat({enabled:true,token,pairing,fetchImpl:observe});
    if(result.status==="paired")return result;
    if(code==="CHALLENGE_INVALID")code=localStatus();
  }catch{/* No error objects or untrusted descriptions in diagnostics. */}
  try{await options?.onDiagnostic?.(code);}catch{/* Presentation cannot turn failure into success. */}
  return {status:"failed"};
}
