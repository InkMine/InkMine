"use strict";
const $=id=>document.getElementById(id),msg=s=>$("status").textContent=s;
const labels=["部署 QUOTRON 奖池","部署兑换适配器","部署矿场及子合约","绑定兑换适配器","绑定 QUOTRON 奖池","转入 90,000 GEM 挖矿储备","同步 90,000 GEM 储备"];
const notes=["创建 PrizeVault，绑定指定的 QUOTRON 资产。","使用 Hookit 的 GEM/HKT 池。支持 USDC 经 HKT 回购 GEM，QUOTRON 路径不经过 HKT。","创建不可升级的主网矿场、AutoMiner、BurnPool、随机数验证器及管理检查合约。初始状态暂停。","将 Adapter 永久绑定到下方矿场地址。","将 PrizeVault 永久绑定到下方矿场地址。","将钱包中的挖矿储备直接转入不可升级的矿场。此操作不可逆，矿场没有管理员提取储备的功能。","登记矿池储备并复查每项链上配置。本步骤不会开启挖矿。"];
const dev="0x1e0a08cE4EC49C55113E133830e1A485bD01A711",mine="0xeE4A11d5006e9Dd7F20dB89CA470c141275caA38";
const wallets=[],sel=$("wallet"),btn=$("next"),send=$("send"),agree=$("agree");
let p,q,s,busy=false,wait=false;
function list(el,obj){
 el.replaceChildren(...Object.entries(obj).flatMap(([a,b])=>{let t=document.createElement("dt"),d=document.createElement("dd");t.textContent=a;d.textContent=b;return [t,d]}))
}
function add(w,name){if(!w?.request||wallets.includes(w))return;sel.add(new Option(name,String(wallets.length)));wallets.push(w)}
window.addEventListener("eip6963:announceProvider",e=>add(e.detail?.provider,e.detail?.info?.name||"钱包"));
window.dispatchEvent(new Event("eip6963:requestProvider"));
for(const w of window.ethereum?.providers||[window.ethereum])add(w,"浏览器默认钱包");
async function api(path,b={}){
 const r=await fetch("/"+path,{method:"POST",body:JSON.stringify(b),headers:{"X-InkMine":"Mine","Content-Type":"application/json"},redirect:"error",cache:"no-store"});
 const v=await r.json();if(!r.ok)throw Error(v.error||"请核对本地服务。");return v;
}
function toggles(){
 btn.disabled=busy||!s||s.i>=7||s.locked&&!s.tx;
 sel.disabled=busy||!!s?.locked;
 send.disabled=busy||!q||!agree.checked||!!s?.locked;
}
function reset(){q=null;agree.checked=false;$("ready").hidden=true;toggles()}
agree.onchange=toggles;sel.onchange=reset;
async function update(){
 s=await api("status");reset();
 if(s.addresses.launcher!==dev||s.addresses.mine!==mine)throw Error("部署人或合约地址不符合预期");
 list($("roles"),s.addresses);
 $("steps").replaceChildren(...labels.map((t,i)=>{
  const li=document.createElement("li");li.className=i<s.i?"done":i===s.i?"now":"";
  li.textContent=(i<s.i?"✓ ":"")+(i+1)+". "+t;
  if(s.completed[i]){const a=document.createElement("a");a.href="https://explorer.inkonchain.com/tx/"+s.completed[i];a.target="_blank";a.rel="noreferrer";a.textContent="回执 ↗";li.append(a)}
  return li
 }));
 const i=s.i;
 $("title").textContent=i<7?"第 "+(i+1)+" 步 · "+labels[i]:"7 笔已完成链上核验";
 $("note").textContent=notes[i]||"当前矿场保持暂停。请等待 Keeper 与网站核验后再由 Owner 开矿。";
 $("buttons").hidden=i>=7;
 msg(s.tx?"交易已提交，可重新核验。\n"+s.tx:s.locked?"已有签名请求，不能重发。请先核对钱包活动。":i===7?mine:"请连接 Deployer。请勿选择 Dev 或 Owner。");
 btn.textContent=s.tx?"核验已发送交易":i>0?"模拟第 "+(i+1)+" 笔":"连接 Deployer 并模拟";
 toggles()
}
const ask=(method,params=[])=>p.request({method,params});
async function checkWallet(i){
 if(BigInt(await ask("eth_chainId"))!==57073n||(await ask("eth_accounts"))[0]?.toLowerCase()!==dev.toLowerCase())throw Error("只允许 Ink 主网及指定 Deployer 钱包");
 if(Number(await ask("eth_getTransactionCount",[dev,"pending"]))!==i+3)throw Error("钱包交易序号不匹配，请核对上笔交易状态后刷新。")
}
async function verify(i,hash){
 reset();msg("交易已发出，请等双节点确认。\n"+hash);
 for(let n=0;n<18;n++){
  try{await api("verify",{i});await update();if(s.i<7)msg("已验证第 "+(i+1)+" 笔。可继续模拟下一笔。");return}
  catch(e){
   if(n===17||!/Waiting for confirmation|failed|timeout|timed out|aborted|nodes not|stale|RPC HTTP 5/i.test(e.message)){await update();throw e}
   await new Promise(done=>setTimeout(done,2000))
  }
 }
}
btn.onclick=async()=>{
 if(busy||!s||s.i>=7)return;
 const i=s.i;busy=true;reset();
 try{
  if(s.tx)return await verify(i,s.tx);
  if(!wallets.length)add(window.ethereum,"钱包");
  p=wallets[Number(sel.value)];
  if(!p)throw Error("请使用安装了 Deployer 钱包扩展的浏览器打开。");
  if((await ask("eth_requestAccounts"))[0]?.toLowerCase()!==dev.toLowerCase())throw Error("请选择 Deployer "+dev);
  if(BigInt(await ask("eth_chainId"))!==57073n)await ask("wallet_switchEthereumChain",[{chainId:"0xdef1"}]);
  await checkWallet(i);msg("正在核对双节点状态、合约字节码和交易模拟…");
  const v=await api("review",{i}),step=s.steps[i];
  if(v.index!==i||v.tx.from!==dev||v.nonce!==i+3||v.tx.value!=="0x0"||v.hash!==step.dataHash||(v.tx.to||null)!==(step.to||null))throw Error("交易参数不一致");
  if(i===5&&(v.tx.to.toLowerCase()!=="0x950001ef0f9cacd550be41016f6cd65b26b7c8c8"||v.tx.data!=="0xa9059cbb"+mine.slice(2).toLowerCase().padStart(64,"0")+(90000n*10n**18n).toString(16).padStart(64,"0")))throw Error("转账目标或金额有误");
  q=v;
  const data={"Deployer":dev,"方法":step.method,"交易序号":v.nonce,[i<3?"预期新地址":"调用合约"]:step.predicted||v.tx.to};
  if(i>=3)data["矿场地址"]=mine;
  if(i===5)data["划转金额"]="90,000 GEM";
  list($("details"),{...data,"预估执行费":v.fee+" ETH，另有 L1 数据费，以钱包为准","数据哈希":v.hash});
  $("data").textContent=v.tx.data;$("ready").hidden=false;
  $("terms").textContent="我确认"+labels[i]+(i===5?"，永久转入上方矿场":"");
  send.textContent="钱包确认第 "+(i+1)+" 笔";msg("双节点模拟通过。只确认本步骤。");
 }catch(e){msg(e.message||"请刷新后核对")}finally{busy=false;toggles()}
};
send.onclick=async()=>{
 if(busy||!q||!agree.checked||s.locked)return;
 busy=true;toggles();let locked=false,hash;const v=q,i=s.i;
 try{
  await checkWallet(i);
  await api("lock",{i,key:v.key});locked=true;
  msg("请核对钱包中的第 "+(i+1)+" 笔请求，确认后等待回执。");
  hash=await ask("eth_sendTransaction",[{...v.tx,chainId:"0xdef1",nonce:"0x"+v.nonce.toString(16)}]);
  await api("submitted",{i,key:v.key,hash});
  await verify(i,hash)
 }catch(e){
  if(e.code===4001&&locked&&!hash)await api("cancel",{i,key:v.key}).catch(()=>{});
  await update().catch(()=>{});msg((hash?hash+"\n":"")+(e.message||"核验未完成，切勿重复提交。"));
 }finally{busy=false;toggles()}
};
update().catch(e=>msg(e.message));
