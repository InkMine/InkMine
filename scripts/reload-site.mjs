// Called only by the mainnet builder, with a release pinned in source.
import {getAddress,isHexString,ZeroAddress} from "ethers";
import {CANDIDATE,RELEASE} from "../frontend/reload/release.mjs";
import {verify as verifyFactory} from "./check-reload-factory.mjs";

const check=(ok,msg)=>{if(!ok)throw Error(msg);};
export async function checkReloadSite(view,d,net){
  if(!RELEASE)return;
  const {factory,mine,usdc,hkt,gem,quotron,mineHash,factoryHash}=RELEASE;
  check(isHexString(factory,20)&&getAddress(factory)===factory&&factory!==ZeroAddress&&
    d.mine===mine&&d.hashes.mine===mineHash&&d.gem===gem&&getAddress(net.usdc)===usdc&&
    getAddress(net.hkt)===hkt&&getAddress(net.quotron)===quotron&&
    Object.entries(CANDIDATE).every(([k,v])=>RELEASE[k]===v),"Unverified Auto-reload release");
  await view.code({[factory]:factoryHash});
  const [[parent],[version]]=await view.calls([[factory,"mine() view returns(address)"],[factory,"VERSION() view returns(uint256)"]]);
  check(parent===mine&&version===1n,"Unexpected Auto-reload factory");
}

export async function checkReloadReceipt(){
  if(!RELEASE)return;
  check(isHexString(RELEASE.creationTx,32),"Missing factory deployment receipt");
  const {manifest}=await verifyFactory(RELEASE.creationTx);
  check(manifest.factory===RELEASE.factory&&manifest.mine===RELEASE.mine&&
    manifest.factoryHash===RELEASE.factoryHash&&manifest.chainId===RELEASE.chainId,"Wrong factory receipt");
}

export function withReloadClient(source){
  function insert(anchor,next){
    check(source.indexOf(anchor)>=0&&source.indexOf(anchor)===source.lastIndexOf(anchor),"Review Auto-reload integration near "+anchor);
    source=source.replace(anchor,()=>next);
  }
  insert("function render() {",`import {connectReload} from "./reload/bridge.mjs";
let reloadController;
const reloadHost=document.createElement("section"), prepaidControls=document.createElement("div");
reloadHost.className="ir-slot";
reloadHost.hidden=true;
$("autoSetup").before(reloadHost,prepaidControls);
prepaidControls.append($("autoSetup"),$("total").closest(".total"),$("deploy"));
function selectReload(active){
  prepaidControls.hidden=autoMode&&active;
  $("amtMax").hidden=prepaidControls.hidden;
}
function detachReload(){
  reloadController?.destroy();
  reloadController=null;
  reloadHost.hidden=true;
  selectReload(false);
}
function attachReload(session,provider){
  const version=connectionVersion;
  const current=()=>chain===session&&connectionVersion===version;
  reloadController=connectReload(reloadHost,{
    E,account:session.account,injected:provider,isCurrent:current,
    rpc:{send:(method,args)=>publicRead(session.deployment,rpc=>rpc.send(method,args))},
    selectReload,
    board:()=>({tiles:[...selected],perTile:perTile(),busy:busy||connecting,
      autoMode,prepaid:!!state?.plan?.remaining,
      stale:stale||!state||state.account!==session.account}),
    acquire(){
      if(busy||connecting||stale||!current())throw Error("Wallet unavailable");
      busy=true;
      render();
      return ()=>{
        busy=false;
        render();
        if(current())void refreshChain().catch(markFailure);
      };
    },notice:toast
  });
}
function render() {`);
  insert("  const periods = renderPlan(s,total,pending);",`  const periods = renderPlan(s,total,pending);
  reloadController?.sync();`);
  insert('$("deploy").onclick = () => (state?.account ?', '$("deploy").onclick = () => !prepaidControls.hidden && (state?.account ?');
  insert("function resetSession() {","function resetSession() {\n  detachReload();");
  insert("  let pendingEmail;","  let pendingEmail, reloadProvider;");
  insert("      chain=next;","      detachReload();\n      chain=next;\n      reloadProvider=choice.provider;");
  insert("    connectionVersion++;\n    state = null;",`    connectionVersion++;
    state = null;
    if(reloadProvider)attachReload(chain,reloadProvider);`);
  insert("    refreshRates(session, state);","    if(hasWallet)void reloadController?.refresh();\n    refreshRates(session, state);");
  return source;
}
