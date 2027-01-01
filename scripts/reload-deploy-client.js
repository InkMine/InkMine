"use strict";
const $=id=>document.getElementById(id);
const providers=[],deployer="0x1e0a08cE4EC49C55113E133830e1A485bD01A711";
const factory="0xcA9e8A93cB7e88421bb7CeB2cE2682020A9CA6A5";
const pin="8dd98d51674aa78648e0fb2ea4764e17de7ab5d7950bbdd1fd28f3fe5e0f434c";
let busy=false,locked=true,done=false,draft,provider;
const message=s=>{$("status").textContent=s};
const valid=h=>/^0x[0-9a-f]{64}$/i.test(h);
const expect=(ok,msg)=>{if(!ok)throw Error(msg)};
function add(p,name){
  if(!p?.request||providers.includes(p))return;
  $("wallet").add(new Option(name,String(providers.length)));
  providers.push(p);
}
window.addEventListener("eip6963:announceProvider",e=>add(e.detail?.provider,e.detail?.info?.name||"钱包"));
window.dispatchEvent(new Event("eip6963:requestProvider"));
for(const p of window.ethereum?.providers||[window.ethereum])add(p,"浏览器钱包");
function update(){
  $("review").disabled=$("wallet").disabled=busy||locked;
  $("agree").disabled=busy||locked||!draft;
  $("send").disabled=$("agree").disabled||!$("agree").checked;
  $("verify").disabled=busy||done;
}
function reset(){
  draft=null;
  $("agree").checked=false;
  $("estimate").textContent="";
  update();
}
$("wallet").onchange=reset;
$("agree").onchange=update;
async function api(name,body={}){
  const r=await fetch("/"+name,{method:"POST",headers:{"content-type":"application/json","x-inkmine":"Reload"},body:JSON.stringify(body)});
  const result=await r.json();
  expect(r.ok,result.error||"请重新核验");
  return result;
}
async function status(){
  const s=await api("status");
  locked=s.locked;
  done=!!s.done;
  if(valid(s.hash)){
    $("hash").value=s.hash;
    $("link").href="https://explorer.inkonchain.com/tx/"+s.hash;
    $("link").hidden=false;
  }
  message(done?"工厂回执和代码已核实，区块 "+s.done.block+"。下一步为 Keeper 接入。":
    locked?"交易已锁定，请核验钱包交易记录。切勿重复签名。":"请连接 Deployer 钱包。");
}
const ask=(method,params=[])=>provider.request({method,params});
async function account(){
  expect(BigInt(await ask("eth_chainId"))===57073n&&
    (await ask("eth_accounts"))[0]?.toLowerCase()===deployer.toLowerCase()&&
    BigInt(await ask("eth_getTransactionCount",[deployer,"pending"]))===10n,"请核对 Ink 主网、Deployer 和交易序号 10。");
}
async function review(){
  reset();
  provider=providers[Number($("wallet").value)];
  expect(provider,"请使用装有浏览器钱包的浏览器。");
  await ask("eth_requestAccounts");
  if(BigInt(await ask("eth_chainId"))!==57073n)await ask("wallet_switchEthereumChain",[{chainId:"0xdef1"}]);
  await account();
  message("正在双节点模拟合约创建…");
  const p=await api("review");
  expect(p.deployer===deployer&&p.predictedFactory===factory&&p.nonce===10&&p.chainId===57073&&p.fees.coversEstimate,"核验未通过");
  await account();
  $("estimate").textContent="核验区块 "+p.head.block+" · 估计 "+p.fees.gas+" gas\n预估总费用 "+p.fees.combinedEth+" ETH，包含 L1 估算，实际以钱包为准。";
  draft=p.id;
  message("已通过模拟，请在两分钟内核对并确认。");
}
async function verify(hash){
  expect(valid(hash),"请核对交易哈希。");
  message("等待双节点核对回执、字节码和矿场绑定…");
  for(let i=0;i<12;i++){
    try{await api("verify",{hash});await status();return}
    catch(e){
      if(i===11||/unrecognized|mismatch|unexpected|wrong chain/i.test(e.message))throw e;
      await new Promise(resolve=>setTimeout(resolve,2300));
    }
  }
}
async function send(){
  if(!draft||locked||!$("agree").checked)return;
  const id=draft;
  await account();
  message("再次核对链上状态…");
  const {data}=await api("lock",{id});
  locked=true;
  expect(/^0x[0-9a-f]{30154}$/i.test(data),"创建代码长度不符");
  const bytes=Uint8Array.from(data.slice(2).match(/../g),s=>parseInt(s,16));
  const digest=await crypto.subtle.digest("SHA-256",bytes);
  expect(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("")===pin,"创建代码校验失败");
  await account();
  message("钱包应显示创建合约，金额 0 ETH。");
  let hash;
  try{
    hash=await ask("eth_sendTransaction",[{from:deployer,chainId:"0xdef1",nonce:"0xa",value:"0x0",data}]);
  }catch(e){
    if(e.code===4001)await api("rejected",{id});
    throw e;
  }
  expect(valid(hash),"钱包未返回哈希，请查询钱包活动。");
  $("hash").value=hash;
  await api("submitted",{id,hash});
  await verify(hash);
}
async function run(fn){
  if(busy)return;
  busy=true;update();
  try{await fn()}catch(e){
    reset();
    await status().catch(()=>{locked=true});
    if(!done)message((e.message||"请求中断")+(locked?"\n请查钱包及回执，切勿重复签名。":""));
  }finally{busy=false;update()}
}
$("review").onclick=()=>run(review);
$("send").onclick=()=>run(send);
$("verify").onclick=()=>run(()=>verify($("hash").value.trim()));
void run(status);
