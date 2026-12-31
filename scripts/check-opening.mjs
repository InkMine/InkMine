// Public pre-opening checks on an already deployed, funded, paused mine.
// Isolated quoter results are observations, never approval to resume or promises of execution.
import {lstatSync,readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {formatEther,getAddress,parseEther} from "ethers";
import {checkGemPool,openInkReadView} from "./ink-quotes.mjs";
import {publicDeployment,readSchedule} from "./ink-upkeep.mjs";

const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const quoter="0x8928074CA1b241D8Ec02815881c1Af11E8bC5219";
const manager="0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32";
const check=(test,reason)=>{ if(!test) throw Error(reason); };

export async function openingQuotes(view,market,gem) {
  const [[key],[uni]]=await view.calls([
    [net.openFactory,"poolKeyOfMarket(uint256,uint256) view returns((address,address,uint24,int24,address))",market.launchId,0n],
    [quoter,"poolManager() view returns(address)"]
  ]);
  check(uni===getAddress(manager),"Unexpected pool manager");
  const sellGem=!checkGemPool(key,gem,market.poolId);
  const rows=[];
  for(const amount of ["0.9","4.5","9"]) {
    try {
      const [[out]]=await view.calls([[quoter,
        "quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) returns(uint256,uint256)",
        [key,sellGem,parseEther(amount),"0x"]]]);
      check(out>0n,"No output");
      rows.push({gem:amount,hkt:formatEther(out),hktPerGem:formatEther(out*10n**18n/parseEther(amount))});
    } catch {
      rows.push({gem:amount,hkt:null,hktPerGem:null});
    }
  }
  return rows;
}

export async function checkOpening({deployment,owner,dev,read,now}){
  const d=publicDeployment(deployment);
  check(d.market && net.enabled===false && net.chainId===57073,"Reviewed market required");
  const view=await openInkReadView({read,now});
  const state=await readSchedule(view,d);
  check(!state.ownerDeadline && !state.adapterReadyAt,"Review pending administrative changes before opening");
  check(state.owner===getAddress(owner) && state.fees===getAddress(dev),"Unconfirmed roles");
  check(state.paused && !state.purchasesPaused && !state.retired && state.upkeep.slice(1).every(v=>!v) &&
    Object.values(state.amounts).every(n=>n===0n) && !state.autoDue[0],"Expected an idle paused mine");
  const [[pool],[released],[balance],[creator],[id]]=await view.calls([
    [d.mine,"rewardPool() view returns(uint256)"],[d.mine,"gemReleased() view returns(uint256)"],
    [d.gem,"balanceOf(address) view returns(uint256)",d.mine],
    [d.gem,"creator() view returns(address)"],[d.mine,"roundId() view returns(uint256)"]
  ]);
  check(creator===state.fees && pool===parseEther("90000") && balance===pool && released===0n && id===0n,
    "Unverified reserve, release counter or issuer");
  const quotes=await openingQuotes(view,d.market,d.gem);
  await view.confirm();
  return {status:"BLOCKED",readOnly:true,executable:false,...view.head,
    paused:true,reserveGem:formatEther(pool),releasedGem:"0",independentSellQuotes:quotes,
    unavailable:quotes.filter(x=>x.hkt===null).map(x=>x.gem),
    notice:"Separate simulated sales at the same block. No net proceeds guarantee, liquidity floor or launch approval."};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try{
    const [flag,path,owner,dev]=process.argv.slice(2);
    check(process.argv.length===6 && flag==="--input" && /\.json$/i.test(path),"Public input required");
    const stat=lstatSync(path);
    check(stat.isFile() && stat.size<=16384,"Expected a small public manifest");
    const deployment=JSON.parse(readFileSync(path,"utf8").replace(/^\uFEFF/,""));
    const report=await checkOpening({deployment,owner,dev});
    console.log(JSON.stringify(report,null,2));
    process.exitCode=report.unavailable.length?1:2;
  } catch {
    console.error("Opening check incomplete. Review --input <keeper.json> <owner> <dev>, both RPCs and the live deployment.");
    process.exitCode=1;
  }
}
