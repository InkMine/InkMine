// Read-only component usable as a local browser script or CommonJS module.
(function(){
  "use strict";
  const U=10n**18n;
  const tokens=["GEM","HKT","QUOTRON"];
  const flags=["paused","retired","settling","refunding","roundOpen","jackpotDrawOpen"];
  const abi=Object.freeze({
    vault:["function limits(uint8) view returns (uint256,uint256,uint256,uint256)",
      "function donationRoom(uint8,address) view returns (uint256)",
      "function quotronBalance() view returns(uint256)","function mine() view returns(address)"],
    mine:["function prizeVault() view returns(address)",...flags.map(k=>"function "+k+"() view returns(bool)"),
      "function closesAt() view returns(uint256)","function endBlock() view returns(uint256)"]
  });
  const now=()=>Math.floor(Date.now()/1000);
  const address=a=>typeof a==="string" && /^0x[0-9a-f]{40}$/i.test(a) && BigInt(a)>0n;
  const positive=n=>Number.isSafeInteger(n)&&n>0;
  const uint=n=>typeof n==="bigint" && n>=0n && n<2n**256n;
  const check=ok=>{if(!ok) throw Error("Unverified donation data");};
  function limits(kind) {
    check([0,1,2].includes(kind));
    const min=[U/100n,U,U/10000n][kind],max=[10n*U,10000n*U,U/10n][kind];
    return [min,max,2n*max,10n*max];
  }
  function units(text) {
    if(typeof text!=="string" || !/^(0|[1-9][0-9]{0,4})(?:\.[0-9]{1,18})?$/.test(text))return null;
    const [whole,fraction=""]=text.split(".");
    return BigInt(whole)*U+BigInt(fraction.padEnd(18,"0"));
  }
  function format(n) {
    check(uint(n));
    const frac=String(n%U).padStart(18,"0").replace(/0+$/,"");
    return String(n/U)+(frac?"."+frac:"");
  }

  // Callers supply independently checked public contract bindings. Never connect a wallet here.
  async function readDonation({kind,provider,mine,vault,account,expectedMine,expectedVault}) {
    const policy=limits(kind);
    check([account,expectedMine,expectedVault].every(address) && expectedMine.toLowerCase()!==expectedVault.toLowerCase());
    check(mine.target===expectedMine && vault.target===expectedVault &&
      (await provider.getNetwork()).chainId===57073n);
    const head=await provider.getBlock("latest");
    check(positive(head?.number) && positive(head.timestamp) && /^0x[0-9a-f]{64}$/i.test(head.hash) && BigInt(head.hash)>0n);
    const opts={blockTag:head.number};
    const [boundVault,boundMine,caps,room,quotron,closesAt,endBlock,...values]=await Promise.all([
      mine.prizeVault(opts),vault.mine(opts),vault.limits(kind,opts),vault.donationRoom(kind,account,opts),
      vault.quotronBalance(opts),mine.closesAt(opts),mine.endBlock(opts),...flags.map(k=>mine[k](opts))
    ]);
    check(boundVault===expectedVault && boundMine===expectedMine && caps.length===4 && policy.every((n,i)=>caps[i]===n));
    check((await provider.getBlock(head.number))?.hash===head.hash && (await provider.getNetwork()).chainId===57073n);
    return {kind,account,chainId:57073,mine:expectedMine,vault:expectedVault,limits:policy,
      block:head.number,timestamp:head.timestamp,room,quotron,closesAt,endBlock,
      ...Object.fromEntries(flags.map((key,i)=>[key,values[i]]))};
  }

  function previewDonation(kind,text,snapshot,at=now()) {
    const reject=(reason,room=0n)=>({ok:false,executable:false,reason,room});
    if(![0,1,2].includes(kind))return reject("Unknown asset.");
    const s=snapshot,[min,max]=limits(kind);
    if(!s || s.kind!==kind || s.chainId!==57073 || !positive(s.timestamp) || !positive(s.block) ||
      !positive(at) || s.timestamp>at+3 || at-s.timestamp>20 ||
      !flags.every(key=>typeof s[key]==="boolean") || ![s.closesAt,s.endBlock,s.room,s.quotron].every(uint) ||
      !Array.isArray(s.limits) || s.limits.length!==4 || !limits(kind).every((n,i)=>s.limits[i]===n) ||
      s.room>max || (s.demo!==true && (![s.account,s.mine,s.vault].every(address) ||
      s.mine.toLowerCase()===s.vault.toLowerCase())))return reject("Refresh the verified donation limits.");
    if(s.retired)return reject("This mine has retired.");
    if(s.paused)return reject("Donations are paused.");
    if(s.settling || s.refunding)return reject("Wait for settlement or refunds to finish.");
    if(s.roundOpen && (BigInt(Math.max(at,s.timestamp))>=s.closesAt || BigInt(s.block)>=s.endBlock))
      return reject("Round closed. Wait for settlement.");
    if(kind===2 && (s.jackpotDrawOpen || s.quotron>=U))return reject("The QUOTRON draw is open or already funded.");
    if(s.room<min)return reject("No donation room remains for this token.");
    const amount=units(text);
    if(amount===null || amount<min || amount>s.room)
      return reject("Enter "+format(min)+" to "+format(s.room)+" "+tokens[kind]+" with up to 18 decimal places.",s.room);
    return {ok:true,executable:false,kind,token:tokens[kind],amount,room:s.room,
      spender:s.demo?null:s.vault,target:s.demo?null:s.mine,destination:kind===2?"QUOTRON draw":"Motherlode"};
  }

  const api=Object.freeze({abi,limits,units,format,readDonation,previewDonation});
  if(typeof module==="object" && module.exports)module.exports=api;
  else globalThis.InkMineDonation=api;
})();
