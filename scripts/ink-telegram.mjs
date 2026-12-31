// Import-only transport. No CLI, environment, secret lookup, persistence or inbound commands.
import {randomBytes} from "node:crypto";
import {inkAlertLevels} from "./ink-alerts.mjs";

const titles=Object.freeze({
  quicknet:"Quicknet 观测异常",referenceCheck:"参考报价检查异常",
  ownerTransfer:"Owner 提名待核对",adapterChange:"适配器提案待核对",
  purchasesPaused:"购买已暂停",entryPaused:"入场已暂停",policyMismatch:"购买策略不一致",
  quoteSource:"报价源异常",purchaseState:"购买状态异常",simulationFailed:"交易模拟失败",
  rpc:"RPC 观测异常",stale:"采样过期",hold:"Keeper 暂停推进",balanceUnknown:"Gas 余额未知",
  balanceLow:"Gas 余额过低",receiptFailed:"回执失败",receiptUnknown:"回执状态不明",
  receiptDelayed:"回执延迟",proofExpired:"证明已超时",proofLate:"证明延迟",
  settlementPending:"仍在处理结算或退款",settlementStalled:"结算或退款停滞",progressUnknown:"批次进度未知",
  quoteDelayed:"报价延期",workStalled:"队列无进展",probeStale:"监测采样过期",
  probeIncomplete:"监测样本不完整",probeDegraded:"监测窗口有失败",probeOffline:"最新探测异常"
});
const kinds={opened:"新告警",reminder:"持续",recovered:"恢复"};
const levels={critical:"严重",warning:"注意",info:"信息"};
const clock=()=>Math.floor(Date.now()/1000);
const validId=v=>Number.isSafeInteger(v)&&v>0;
const time=v=>Number.isSafeInteger(v)&&v>=0&&v<=253402300799;
const requireValid=condition=>{if(!condition) throw Error("Telegram validation failed");};
const botId=token=>Number(token.split(":")[0]);

export const isPrivateChatId=value=>typeof value==="string" && /^[1-9]\d{0,15}$/.test(value) && validId(Number(value));
export const isTelegramToken=value=>typeof value==="string" &&
  /^[1-9]\d{0,15}:[A-Za-z0-9_-]{30,128}$/.test(value) && validId(botId(value));

async function api(token,fetchImpl,method,params={}) {
  const response=await fetchImpl("https://api.telegram.org/bot"+token+"/"+method,{
    method:"POST",redirect:"error",credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",
    headers:{"content-type":"application/json"},body:JSON.stringify(params),signal:AbortSignal.timeout(6000)
  });
  requireValid(response.ok===true && !response.redirected);
  const envelope=await response.json();
  requireValid(envelope?.ok===true && envelope.result!=null);
  return envelope.result;
}

function privateChat(chat,id) {
  return validId(id) && chat?.type==="private" && chat.id===id;
}
async function confirmChat(token,id,fetchImpl) {
  requireValid(validId(id) && id!==botId(token));
  const chat=await api(token,fetchImpl,"getChat",{chat_id:id});
  requireValid(privateChat(chat,id));
}

async function confirmBot(token,fetchImpl) {
  const me=await api(token,fetchImpl,"getMe");
  requireValid(me?.is_bot===true && me.id===botId(token));
}

// Only inspect the already configured bot and private chat, never the updates queue.
export async function verifyTelegramChat(options={}) {
  try{
    if(options?.enabled!==true)return {status:"disabled"};
    const {token,chatId,fetchImpl=globalThis.fetch}=options;
    requireValid(isTelegramToken(token) && isPrivateChatId(chatId) && Number(chatId)!==botId(token));
    await confirmBot(token,fetchImpl);
    await confirmChat(token,Number(chatId),fetchImpl);
    return {status:"verified"};
  }catch{return {status:"failed"};}
}

let issued=new WeakSet();
export function createTelegramPairing() {
  const code=randomBytes(18).toString("base64url");
  const issuedAt=clock();
  const pairing=Object.freeze({code,command:"/start "+code,issuedAt,expiresAt:issuedAt+600});
  // Reissuing always invalidates the old challenge, including in-flight checks.
  issued=new WeakSet([pairing]);
  return pairing;
}

// First-use helper for a dedicated private bot only. The caller retains the original
// pairing in memory. Telegram updates are read without advancing offsets or changing webhooks.
export async function discoverTelegramChat(options={}) {
  try{
    if(options?.enabled!==true)return {status:"disabled"};
    const {token,pairing,fetchImpl=globalThis.fetch}=options;
    requireValid(isTelegramToken(token) && issued.has(pairing) && clock()>=pairing.issuedAt && clock()<pairing.expiresAt);
    await confirmBot(token,fetchImpl);
    const info=await api(token,fetchImpl,"getWebhookInfo");
    // Reject a full page. Reading later pages would require advancing the offset.
    requireValid(info?.url==="" && validId(info.pending_update_count) && info.pending_update_count<100);
    const updates=await api(token,fetchImpl,"getUpdates",{limit:100,timeout:0});
    requireValid(Array.isArray(updates) && updates.length===info.pending_update_count);
    let id=null,prior=-1,lastDate=0;
    for(const [i,update] of updates.entries()){
      requireValid(Number.isSafeInteger(update.update_id) && update.update_id>prior &&
        Object.keys(update).every(key=>key==="update_id" || key==="message"));
      prior=update.update_id;
      const msg=update.message;
      requireValid(validId(msg?.message_id) && msg.from?.is_bot===false && privateChat(msg.chat,msg.from.id));
      requireValid(!["forward_origin","forward_from","forward_date","is_automatic_forward","via_bot",
        "sender_chat","sender_business_bot","business_connection_id","edit_date"].some(key=>Object.hasOwn(msg,key)));
      id??=msg.chat.id;
      requireValid(msg.chat.id===id && validId(msg.date) && msg.date>=lastDate && msg.date<=clock());
      lastDate=msg.date;
      if(i===updates.length-1){
        requireValid(msg.text===pairing.command && msg.date>=pairing.issuedAt && msg.date<pairing.expiresAt);
      }else{
        // An SSH install can fail after pairing. Only prior same-user Start
        // commands may remain in this read-only queue. They never authorize a new pairing.
        requireValid(msg.text==="/start" || (typeof msg.text==="string" &&
          /^\/start [A-Za-z0-9_-]{24}$/.test(msg.text) &&
          msg.text!==pairing.command && msg.date<=pairing.issuedAt));
      }
    }
    await confirmChat(token,id,fetchImpl);
    requireValid(clock()>=lastDate && clock()<pairing.expiresAt && issued.delete(pairing));
    return {status:"paired",chatId:String(id)};
  }catch{return {status:"failed"};}
}

const utc=s=>new Date(1000*s).toISOString().slice(0,19).replace("T"," ");
function fixedText(events){
  requireValid(Array.isArray(events) && events.length<=Object.keys(inkAlertLevels).length);
  const lines=["InkMine · Keeper · Ink 57073 · UTC"];
  const seen=new Set();
  for(const {code,kind,level,at,since} of events){
    requireValid(typeof code==="string" && Object.hasOwn(inkAlertLevels,code) && Object.hasOwn(titles,code) &&
      typeof kind==="string" && Object.hasOwn(kinds,kind) && time(at) && time(since) && since<=at && !seen.has(code));
    seen.add(code);
    const expected=kind==="recovered"?"info":inkAlertLevels[code];
    requireValid(level===expected && Object.hasOwn(levels,expected));
    lines.push("【"+levels[expected]+" · "+kinds[kind]+"】"+titles[code]+" ("+code+")",
      utc(at)+(at===since?"":" · 起于 "+utc(since)));
  }
  const text=lines.join("\n");
  requireValid(text.length<=4096);
  return text;
}

// One message per observation. A failed receipt is ambiguous, so never auto-retry here.
export async function sendTelegramAlerts(events,options={}) {
  try{
    if(options?.enabled!==true)return {sent:0,status:"disabled"};
    if(Array.isArray(events) && events.length===0)return {sent:0,status:"empty"};
    const {token,chatId,fetchImpl=globalThis.fetch}=options;
    requireValid(isTelegramToken(token) && isPrivateChatId(chatId));
    const text=fixedText(events);
    const count=events.length;
    const id=Number(chatId);
    await confirmChat(token,id,fetchImpl);
    const receipt=await api(token,fetchImpl,"sendMessage",{
      chat_id:id,text,protect_content:true,link_preview_options:{is_disabled:true}
    });
    requireValid(validId(receipt?.message_id) && privateChat(receipt.chat,id) && receipt.text===text &&
      receipt.from?.is_bot===true && receipt.from.id===botId(token));
    return {sent:count,status:"delivered"};
  }catch{return {sent:0,status:"failed"};}
}
