"use strict";
const $=id=>document.getElementById(id);
const show=s=>{$("status").textContent=s};
const entries=(node,map)=>node.replaceChildren(...Object.entries(map).flatMap(([a,b])=>{
 const l=document.createElement("dt"),r=document.createElement("dd");l.textContent=a;r.textContent=b;return [l,r]
}));
const wallets=[],picker=$("wallet"),connect=$("connect"),send=$("send"),agree=$("confirm");
let config,account,quote,busy=false,done=false,pending=false;
function add(p,label){
 if(!p?.request||wallets.includes(p))return;
 picker.add(new Option(label,String(wallets.length)));wallets.push(p)
}
window.addEventListener("eip6963:announceProvider",e=>add(e.detail?.provider,e.detail?.info?.name||"钱包"));
window.dispatchEvent(new Event("eip6963:requestProvider"));
for(const p of window.ethereum?.providers||[window.ethereum])add(p,"浏览器默认钱包");
function reset(){
 quote=null;agree.checked=false;send.disabled=true;$("quote").hidden=true;
}
const toggles=()=>{picker.disabled=connect.disabled=busy||done||pending;send.disabled=busy||done||pending||!quote||!agree.checked};
picker.onchange=reset;agree.onchange=toggles;
const req=(p,method,params=[])=>p.request({method,params});
async function local(action,data={}){
 const r=await fetch("/"+action,{method:"POST",headers:{"Content-Type":"application/json","X-InkMine":"GEM"},body:JSON.stringify(data),cache:"no-store",redirect:"error"});
 const result=await r.json(); if(!r.ok)throw Error(result.error||"本机校验未通过");return result;
}
async function walletCheck(p){
 const chain=await req(p,"eth_chainId"),accounts=await req(p,"eth_accounts");
 if(BigInt(chain)!==57073n||accounts[0]?.toLowerCase()!==config.dev.toLowerCase())throw Error("请在钱包选择 Ink 主网和上方指定的 Dev 地址。");
 if(BigInt(await req(p,"eth_getTransactionCount",[config.dev,"pending"]))!==0n)throw Error("Dev 已有交易，请先核查是否已经发行。");
}
connect.onclick=async()=>{
 if(busy||done||pending)return;
 busy=true;reset();toggles();
 try{
  if(!wallets.length)add(window.ethereum,"浏览器钱包");
  account=wallets[Number(picker.value)];
  if(!account)throw Error("没有检测到钱包扩展，请在装有 Dev 钱包的浏览器中打开本机页面。");
  show("请在 Dev 钱包里连接当前页面。");
  const a=await req(account,"eth_requestAccounts");
  if(a[0]?.toLowerCase()!==config.dev.toLowerCase())throw Error("当前地址不匹配，请切换到 Dev。");
  if(BigInt(await req(account,"eth_chainId"))!==57073n)await req(account,"wallet_switchEthereumChain",[{chainId:"0xdef1"}]);
  await walletCheck(account);
  show("正在用两台节点模拟完整发行交易并核对费用…");
  const q=await local("preview");
  if(q.dev!==config.dev||q.deployer!==config.deployer||q.tx.from!==config.dev||q.tx.to!==config.factory||q.tx.value!=="0x1c6bf52634000"||q.chainId!==57073||q.nonce!=="0x0"||!q.tx.data.startsWith("0x5715d3c2")||q.openingBuyBps!==2000||q.previewBps!==500)throw Error("发行参数不匹配。");
  entries($("review"),{"区块":String(q.block),"目标 HKT / GEM":q.hktPerGem,"起始 FDV 原始值":q.startFdvQuoteRaw,"预估执行费":q.estimatedGasETH+" ETH（另计 L1 数据费，以钱包为准）","交易数据哈希":q.callHash});
  $("data").textContent=q.tx.data;
  quote=q;$("quote").hidden=false;show("双节点模拟通过。确认前请核对上述资料。");connect.textContent="刷新报价";
 }catch(e){show(e.code===4001?"已取消连接。":e.message)}finally{busy=false;toggles()}
};
setInterval(()=>{
 if(quote&&!busy&&!pending&&!done&&Date.now()/1000-quote.timestamp>=110){
   reset();show("报价已过期，请刷新。");toggles();
 }
},1000);
send.onclick=async()=>{
 if(busy||done||pending||!quote||!agree.checked)return;
 busy=true;toggles();const q=quote;
 let sentHash="";
 try{
  await walletCheck(account);
  if(Date.now()/1000-q.timestamp>=110)throw Error("报价已过期，请刷新。");
  await local("reserve",{key:q.key});
  pending=true;
  show("请在钱包里核对并确认唯一一笔发行交易。若长时间未操作，请拒绝并刷新报价。");
  sentHash=await req(account,"eth_sendTransaction",[{from:q.tx.from,to:q.tx.to,data:q.tx.data,value:q.tx.value,nonce:"0x0",chainId:"0xdef1"}]);
  done=true;reset();show("交易已提交，等待链上确认。请勿再次发行。\n"+sentHash);
  if(!/^0x[0-9a-f]{64}$/i.test(sentHash))throw Error("钱包返回的交易哈希格式有误。");
  await local("submitted",{key:q.key,hash:sentHash});
  for(let i=0;i<100;i++){
   const receipt=await req(account,"eth_getTransactionReceipt",[sentHash]);
   if(receipt){
    show((BigInt(receipt.status)===1n?"钱包显示交易成功，等待独立核验。":"交易回滚，请核对回执，切勿重复提交。")+"\n"+sentHash);
    return;
   }
   await new Promise(r=>setTimeout(r,3000));
  }
 }catch(e){
  reset();
  if(e.code===4001&&pending&&!sentHash){
   try{await local("rejected",{key:q.key});pending=false;show("已在钱包中拒绝。需要时可刷新报价。")}catch{show("请先确认钱包里没有已提交的交易。")}
  }else show(pending?"先核对钱包活动，请勿重发。\n"+sentHash+"\n"+e.message:e.message);
 }finally{busy=false;toggles()}
};
local("config").then(c=>{
 config=c;
 for(const k of ["dev","deployer","factory"])$(k).textContent=c[k];
 $("description").textContent=c.info.description;
 entries($("links"),{X:c.info.twitter,Website:c.info.website,GitHub:c.info.github,Image:c.info.image});
 done=Boolean(c.pending);
 show(done?"已有发行请求。请先核对钱包和链上记录，勿重复提交。\n"+(c.hash||""):"等待连接。连接仅用于核对地址，模拟完成后才可单独请求签名。");toggles();
}).catch(e=>show(e.message));
