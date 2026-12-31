import {verified,stale} from "./model.mjs";

export const multicall="0xcA11bde05977b3631167028862bE2a173976CA11";
const requireThat=(ok,reason)=>{if(!ok) throw Error(reason);};
const getter=(target,name,type="address")=>[target,name+"() view returns("+type+")"];
const callABI="function aggregate3((address,bool,bytes)[]) payable returns((bool,bytes)[])";
const now=()=>Math.floor(Date.now()/1000);

export function checkMinerCode(E,pins,owner,code) {
  const bytes=E.getBytesCopy(code);
  requireThat(bytes.length===pins.byteLength,"Wrong miner runtime length");
  for(const key of ["owner","mine","factory","usdc","gem","hkt","quotron"]) {
    const expected=E.zeroPadValue(key==="owner"?owner:pins[key],32).toLowerCase();
    const refs=pins.immutables[key];
    requireThat(refs.length>0,"Missing immutable references");
    for(const offset of refs) {
      requireThat(E.hexlify(bytes.subarray(offset,offset+32))===expected,"Wrong miner immutable "+key);
      bytes.fill(0,offset,offset+32);
    }
  }
  requireThat(E.keccak256(bytes)===pins.templateHash,"Wrong miner runtime");
  return E.keccak256(code);
}

async function aggregate(E,send,tag,items) {
  const batch=new E.Interface([callABI]);
  const definitions=items.map(([to,sig,...args])=>{
    const abi=new E.Interface(["function "+sig]),fn=abi.fragments[0];
    return {abi,fn,call:[to,false,abi.encodeFunctionData(fn,args)]};
  });
  const data=batch.encodeFunctionData("aggregate3",[definitions.map(x=>x.call)]);
  const result=await send("eth_call",[{to:multicall,data},tag]);
  const [rows]=batch.decodeFunctionResult("aggregate3",result);
  requireThat(rows.length===items.length && rows.every(r=>r[0]),"Incomplete miner read");
  return definitions.map(({abi,fn},i)=>{
    const out=abi.decodeFunctionResult(fn,rows[i][1]);
    return out.length===1 ? out[0] : out;
  });
}

const named=(names,values)=>Object.fromEntries(names.split(" ").map((key,i)=>[key,values[i]]));

// The transport is the app's public read provider. Never use a signer for a
// snapshot. All eth_call and eth_getCode reads share the exact block tag.
export async function readMiner(E,rpc,pins,account) {
  requireThat(pins?.chainId===57073 && E.getAddress(pins.factory)!==E.ZeroAddress,"Missing verified release");
  const wallet=E.getAddress(account),send=(method,args)=>rpc.send(method,args);
  const [chain,head]=await Promise.all([send("eth_chainId",[]),send("eth_getBlockByNumber",["latest",false])]);
  requireThat(BigInt(chain)===57073n && head && E.isHexString(head.hash,32) && head.hash!==E.ZeroHash,"Wrong Ink network");
  const block=BigInt(head.number),tag=E.toQuantity(block),timestamp=Number(head.timestamp);
  requireThat(block>0n && Number.isSafeInteger(timestamp) && !stale({timestamp},now()),"Stale Ink head");
  const {mine,factory,usdc}=pins;
  const code=to=>send("eth_getCode",[to,tag]);
  const [mineCode,factoryCode,base]=await Promise.all([code(mine),code(factory),aggregate(E,send,tag,[
    getter(factory,"mine"),getter(factory,"VERSION","uint256"),[factory,"accountOf(address) view returns(address)",wallet],
    [usdc,"balanceOf(address) view returns(uint256)",wallet],getter(mine,"currentWindow","uint256,uint256,uint256"),
    ...["paused","retired","settling","refunding","roundOpen","jackpotDrawOpen"].map(k=>getter(mine,k,"bool")),
    ...["endBlock","jackpotFillEpoch","drawClosesAt","minDeployPerTile"].map(k=>getter(mine,k,"uint256")),
    ...["usdc","gameToken","hkt","quotron"].map(k=>getter(mine,k)),
    getter(multicall,"getCurrentBlockTimestamp","uint256")
  ])]);
  requireThat(mineCode!=="0x" && factoryCode!=="0x" && E.keccak256(mineCode)===pins.mineHash &&
    E.keccak256(factoryCode)===pins.factoryHash,"Unverified mine or factory runtime");
  const [factoryMine,factoryVersion,accountOf,walletUsdc,[round,closesAt],paused,retired,settling,refunding,roundOpen,
    drawOpen,endBlock,epoch,drawDeadline,minimum,stable,gem,hkt,quotron,at]=base;
  requireThat(at===BigInt(timestamp) && minimum===10000n && factoryMine===E.getAddress(mine) && factoryVersion===1n &&
    [stable,gem,hkt,quotron].every((v,i)=>v===E.getAddress([usdc,pins.gem,pins.hkt,pins.quotron][i])),"Unexpected asset or timing");
  const entryOpen=!retired && !paused && !settling && !refunding && at<closesAt && (!roundOpen || block<endBlock);
  let miner=null,totalPower=0n,allowance=0n;
  if(accountOf!==E.ZeroAddress) {
    const account=accountOf;
    const [runtime,detail]=await Promise.all([code(account),aggregate(E,send,tag,[
      [factory,"registered(address) view returns(bool)",account],
      ...["owner","factory","mine","usdc","gem","hkt","quotron"].map(k=>getter(account,k)),
      getter(account,"plan","uint8[],uint256,uint256,uint256,uint256,bool,uint256"),
      getter(account,"funds","uint256,uint256,uint256,uint256,uint256,uint256,uint256"),
      getter(account,"due","uint256,uint256,uint256"),getter(account,"surplus","uint256"),
      [mine,"streakOf(address) view returns(uint256)",account],
      [mine,"ticketWeight(uint256,address) view returns(uint256)",epoch,account],
      [mine,"epochTotalWeight(uint256) view returns(uint256)",epoch],
      [usdc,"allowance(address,address) view returns(uint256)",wallet,account]
    ])]);
    const runtimeHash=checkMinerCode(E,pins,wallet,runtime);
    const [registered,owner,foundry,source,usd,game,mineHkt,prize,settings,balances,due,surplus,streak,entered,weight,approved]=detail;
    const plan=named("tiles perTile last remaining total paused revision",settings);
    plan.tiles=Object.freeze(Array.from(plan.tiles,Number));
    const funds=named("cash pendingUsdc grossGem principalGem pendingHkt availablePower prizeBalance",balances);
    const next=named("id deadline revision",due);
    requireThat(!next.id || entryOpen,"Unexpected miner window");
    miner=Object.freeze({address:account,runtimeChecked:true,runtimeHash,registered,owner,factory:foundry,mine:source,
      usdc:usd,gem:game,hkt:mineHkt,quotron:prize,plan:Object.freeze(plan),funds:Object.freeze(funds),
      due:Object.freeze(next),surplus,streak,entered});
    totalPower=weight;
    allowance=approved;
  }
  const closing=await send("eth_getBlockByNumber",[tag,false]);
  requireThat(closing?.hash===head.hash && BigInt(closing.number)===block &&
    Number(closing.timestamp)===timestamp && !stale({timestamp},now()),"Reorg or expired snapshot");
  const snapshot=Object.freeze({chainId:57073,block,blockHash:head.hash,timestamp,mine,factory,factoryMine,factoryVersion,
    factoryHash:pins.factoryHash,accountOf,wallet,walletUsdc,allowance,stale:false,busy:false,
    paused,retired,settling,entryOpen,round,closesAt,epoch,totalPower,drawClosesAt:drawOpen?drawDeadline:0n,miner});
  requireThat(verified(pins,snapshot),"Unverified miner bindings");
  return snapshot;
}
