// Offline UI test data only. Intentionally synthetic addresses.
export const addr=n=>"0x"+String(n).repeat(40);
const assets={mine:addr(1),usdc:addr(2),gem:addr(3),hkt:addr(4),quotron:addr(5)};
export const release={chainId:57073,factory:addr(6),factoryHash:"0x"+"ab".repeat(32),...assets};
export const draft={enabled:true,deposit:"2.5",rounds:"40",topUp:"0.625",power:"0.1"};
export const usdc=1000000n,ether=10n**18n;
export function snapshot(stage="new",timestamp=Math.floor(Date.now()/1000)) {
  const s={...release,factoryMine:release.mine,factoryVersion:1n,wallet:addr(7),accountOf:addr(8),timestamp,block:33n,
    stale:false,busy:false,paused:false,retired:false,settling:false,entryOpen:true,round:51n,
    closesAt:BigInt(timestamp+55),epoch:9n,totalPower:3n*usdc,drawClosesAt:0n,
    tiles:[4,0],perTile:usdc,walletUsdc:50n*usdc};
  if(stage==="create") return {...s,accountOf:addr(0),miner:null};
  const active=stage==="running" || stage==="paused" || stage==="low";
  s.miner={...assets,address:s.accountOf,owner:s.wallet,factory:s.factory,registered:true,runtimeChecked:true,
    streak:4n,entered:usdc,surplus:0n,
    plan:{tiles:active?[0,4]:[],perTile:usdc,last:50n,remaining:active?33n:0n,total:active?40n:0n,
      paused:stage==="paused",revision:21n},
    funds:{cash:active && stage!=="low"?4n*usdc:0n,pendingUsdc:500000n,grossGem:12n*ether,principalGem:10n*ether,
      pendingHkt:7n*ether,availablePower:4n*usdc,prizeBalance:ether},
    due:{id:stage==="running"?51n:0n,deadline:stage==="running"?s.closesAt:0n,revision:21n}};
  return s;
}
