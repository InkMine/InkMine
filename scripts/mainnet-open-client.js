"use strict";
const $=id=>document.getElementById(id);
const message=text=>{$("status").textContent=text};
const owner="0xc91c538cbB71C6E1C63361F816F9Ccdb4fD5dD9c";
const mine="0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38";
const data="0x16c38b3c"+"0".repeat(64);
$("data").textContent=data;
const providers=[],select=$("wallet"),agree=$("agree");
let busy=false,state,preview,wallet;
function add(p,label){
  if(!p?.request||providers.includes(p))return;
  select.add(new Option(label,String(providers.length)));
  providers.push(p);
}
window.addEventListener("eip6963:announceProvider",e=>add(e.detail?.provider,e.detail?.info?.name||"钱包"));
window.dispatchEvent(new Event("eip6963:requestProvider"));
for(const p of window.ethereum?.providers||[window.ethereum])add(p,"浏览器钱包");
async function api(name,body={}){
  const r=await fetch("/"+name,{method:"POST",headers:{"X-InkMine":"Open","Content-Type":"application/json"},
    body:JSON.stringify(body),cache:"no-store",redirect:"error",credentials:"omit"});
  const v=await r.json();
  if(!r.ok)throw Error(v.error||"请检查本机服务。");
  return v;
}
function update(){
  $("actions").hidden=!state||state.locked;
  $("recovery").hidden=!state?.locked||!!state.done;
  $("confirm").hidden=!preview||state?.locked;
  select.disabled=$("review").disabled=busy||!state||state.locked;
  $("verify").disabled=busy;
  $("send").disabled=busy||!preview||!agree.checked||state?.locked;
}
function reset(){preview=null;agree.checked=false;update()}
select.onchange=reset;
agree.onchange=update;
const valid=hash=>/^0x[0-9a-f]{64}$/i.test(hash);
async function refresh(){
  state=await api("status");
  reset();
  const {hash,locked,done}=state;
  $("link").hidden=!valid(hash);
  if(valid(hash)){
    $("link").href="https://explorer.inkonchain.com/tx/"+hash;
    $("hash").value=hash;
  }
  message(done?"开矿交易已确认，区块 "+done.block+"。双节点已核对开放事件与矿场状态。\n"+hash:
    locked?"开矿请求已锁定。请查询回执，切勿重复签名。":"请使用上方指定的 Owner 钱包。");
}
const ask=(method,params=[])=>wallet.request({method,params});
async function checkWallet(nonce){
  if(BigInt(await ask("eth_chainId"))!==57073n||(await ask("eth_accounts"))[0]?.toLowerCase()!==owner.toLowerCase())
    throw Error("请使用 Ink 主网及指定 Owner 钱包。");
  if(nonce!=null&&BigInt(await ask("eth_getTransactionCount",[owner,"pending"]))!==BigInt(nonce))
    throw Error("钱包交易序号发生变化。请核对交易记录。");
}
async function simulate(){
  reset();
  if(!providers.length)add(window.ethereum,"浏览器钱包");
  wallet=providers[Number(select.value)];
  if(!wallet)throw Error("未找到浏览器钱包。");
  if((await ask("eth_requestAccounts"))[0]?.toLowerCase()!==owner.toLowerCase())throw Error("请切换到指定 Owner。");
  if(BigInt(await ask("eth_chainId"))!==57073n)await ask("wallet_switchEthereumChain",[{chainId:"0xdef1"}]);
  await checkWallet();
  message("正在核对两套 RPC 的部署交易、储备、代码、卖出报价及开矿模拟…");
  const v=await api("review");
  if(v.tx.from!==owner||v.tx.to!==mine||v.tx.value!=="0x0"||v.tx.data!==data||
    !Number.isSafeInteger(v.nonce)||v.nonce<0||!v.key)throw Error("交易参数不一致。");
  await checkWallet(v.nonce);
  const rows=[["核验区块",v.head.block],["挖矿储备","90,000 GEM"],["Owner 序号",v.nonce],
    ["预估执行费",v.fee+" ETH，另有 L1 数据费，以钱包为准"],...v.quotes.map(q=>[q.gem+" GEM",q.hkt+" HKT"])];
  $("info").replaceChildren(...rows.flatMap(([k,v])=>{
    const a=document.createElement("dt"),b=document.createElement("dd");a.textContent=k;b.textContent=v;return [a,b];
  }));
  preview=v;
  message("七笔部署已核验。当前仍暂停，模拟通过。");
}
async function verify(hash){
  if(!valid(hash))throw Error("请复制钱包中的完整交易哈希。");
  message("正在等待两套 RPC 确认开矿事件…\n"+hash);
  for(let i=0;i<15;i++){
    try{await api("verify",{hash});await refresh();return}
    catch(e){
      if(i===14||!/waiting for confirmation|failed: no response|timeout|timed out|aborted|RPC HTTP 5/i.test(e.message))throw e;
      await new Promise(done=>setTimeout(done,2000));
    }
  }
}
async function submit(){
  if(!preview||!agree.checked||state.locked)return;
  const {key,nonce}=preview;
  await checkWallet(nonce);
  message("重新检查链上状态和报价，请稍候…");
  const lock=await api("lock",{key});
  if(!lock.held||lock.nonce!==nonce)throw Error("签名状态不一致。");
  state.locked=true;
  reset();
  await checkWallet(nonce);
  message("请核对钱包中的矿场地址、0 ETH 和 setPaused(false)。");
  let hash;
  try{
    // Construct from constants. No server-provided payload, approval, arbitrary target or value.
    hash=await ask("eth_sendTransaction",[{from:owner,to:mine,data,value:"0x0",chainId:"0xdef1",nonce:"0x"+nonce.toString(16)}]);
  }catch(e){
    if(e.code===4001)await api("rejected",{key});
    throw e;
  }
  if(!valid(hash))throw Error("未收到有效哈希，请查看钱包记录，切勿重发。");
  $("hash").value=hash;
  try{await api("submitted",{key,hash})}
  catch{throw Error("交易已发出，请保留哈希并查询回执。\n"+hash)}
  await verify(hash);
}
async function run(task){
  if(busy)return;
  busy=true;update();
  try{await task()}
  catch(e){
    reset();await refresh().catch(()=>{});
    if(!state?.done)message((e.message||"操作中断。")+(state?.locked?"\n开矿请求已锁定，请查回执。":""));
  }finally{busy=false;update()}
}
$("review").onclick=()=>run(simulate);
$("send").onclick=()=>run(submit);
$("verify").onclick=()=>run(()=>verify($("hash").value.trim()));
refresh().catch(e=>message(e.message));
