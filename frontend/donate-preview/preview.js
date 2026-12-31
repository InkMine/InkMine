// Synthetic state is isolated from the reusable reader and the Sepolia application.
(function () {
  "use strict";
  const {limits,previewDonation,format}=globalThis.InkMineDonation;
  const el=id=>document.getElementById(id);
  const set=(id,text)=>{el(id).textContent=text;};
  const buttons=Array.from(document.querySelectorAll("[data-kind]"));
  const amounts=["1","100","0.01"];
  let kind=0;
  function snapshot() {
    const mode=el("scenario").value,policy=limits(kind);
    const time=1800000000;
    const data={demo:true,kind,limits:policy,block:100,chainId:57073,timestamp:time,
      endBlock:160n,closesAt:BigInt(time+60),paused:false,retired:false,settling:false,
      refunding:false,roundOpen:true,jackpotDrawOpen:false,quotron:0n,room:policy[1]};
    if(["paused","retired","settling","refunding","jackpotDrawOpen"].includes(mode))data[mode]=true;
    if(mode==="full")data.quotron=10n**18n;
    if(mode==="closing")data.endBlock=100n;
    if(mode==="empty")data.room=0n;
    if(mode==="limited")data.room=policy[1]/4n;
    return data;
  }
  function paint(){
    const snapshotData=snapshot(),[min,max,wallet,global]=snapshotData.limits;
    const quote=previewDonation(kind,el("amount").value,snapshotData,snapshotData.timestamp);
    const unit=buttons[kind].textContent;
    const display=n=>format(n)+" "+unit;
    set("unit",unit);
    el("token").src=buttons[kind].querySelector("img").src;
    set("pool",kind===2?"QUOTRON draw":"Motherlode");
    set("range",format(min)+" – "+display(max));
    set("wallet",display(wallet));
    set("global",display(global));
    set("room",display(quote.room));
    el("amount").setAttribute("aria-invalid",String(!quote.ok));
    el("max").disabled=!quote.room;
    set("notice",quote.ok?"":quote.reason);
    set("approve",quote.ok?display(quote.amount):"—");
    set("call",quote.ok?"donate("+kind+", "+quote.amount+")":"—");
    set("summary",quote.ok?"Preview only · "+display(quote.amount):"Donation unavailable");
  }
  buttons.forEach((button,i)=>button.onclick=()=>{
    amounts[kind]=el("amount").value;
    kind=i;
    buttons.forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
    el("amount").value=amounts[kind];
    paint();
  });
  el("max").onclick=()=>{el("amount").value=format(snapshot().room);paint();};
  el("amount").oninput=paint;
  el("scenario").onchange=paint;
  paint();
})();
