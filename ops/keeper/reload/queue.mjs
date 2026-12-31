// All calls share one pinned view. Failed account reads never invalidate another owner's active plan.
import {getAddress,isHexString,ZeroAddress,ZeroHash} from "ethers";
import {beaconTime} from "../../../frontend/quicknet.mjs";

const positive=v=>typeof v==="bigint"&&v>0n&&v<(1n<<256n);
const checked=ok=>{if(!ok)throw Error("Reload queue check failed");};
const asAddress=value=>{
 const address=getAddress(value);
 checked(value===address&&address!==ZeroAddress);
 return address;
};
export const BATCH=3;
const PAGE=12;

export function reviewFactory(spec,policy){
 checked(spec&&Object.keys(spec).sort().join(",")==="chainId,factory,factoryHash,mine,reviewed"&&
  spec.reviewed===true&&spec.chainId===57073&&spec.mine===policy.deployment.mine&&
  isHexString(spec.factoryHash,32)&&spec.factoryHash!==ZeroHash);
 const factory=asAddress(spec.factory);
 checked(![policy.owner,policy.feeRecipient,...Object.values(policy.deployment)].includes(factory));
 return Object.freeze({...spec});
}

export function eligibleWindow(n,at){
 if(n.chainId!==57073||n.paused!==false||n.retired!==false||n.refunding||n.settling||
    n.ownerDeadline||n.adapterReadyAt||n.autoDue[0]||n.upkeep[3]||n.upkeep[0]!==BigInt(n.timestamp)||
    at<n.timestamp||at-n.timestamp>12||!positive(n.windowId))return false;
 if(n.upkeep[1]&&(n.windowId!==n.roundId||n.endBlock<=BigInt(n.block+18)))return false;
 return n.closesAt>BigInt(at+18)&&n.closesAt<=BigInt(n.timestamp+60)&&
   n.upkeep.slice(1,3).every(b=>!b||beaconTime(b)>at+25);
}

// Pagination is bounded. For a stable array the next sweep starts after the last considered entry.
// swap-pop removals may move a plan behind the cursor. Wrapping the next scan covers it again.
export function page(activeCount,cursor){
 checked(typeof activeCount==="bigint"&&activeCount>=0n&&activeCount<=BigInt(Number.MAX_SAFE_INTEGER));
 checked(Number.isSafeInteger(cursor)&&cursor>=0);
 if(!activeCount)return [];
 return Array.from({length:Math.min(PAGE,Number(activeCount))},(_,i)=>Number((BigInt(cursor)+BigInt(i))%activeCount));
}

export async function checkFactory(view,spec){
 const f=spec.factory;
 const [[mine],[version],[count],[minimum]]=await view.calls([
  [f,"mine() view returns(address)"],[f,"VERSION() view returns(uint256)"],
  [f,"activeCount() view returns(uint256)"],[spec.mine,"minDeployPerTile() view returns(uint256)"]
 ]);
 checked(mine===spec.mine&&version===1n&&positive(minimum));
 // The factory runtime binds the non-upgradeable creation code. Accounts have immutable, distinct owners.
 await view.code({[f]:spec.factoryHash});
 return {count,minimum};
}

const getter=(to,name)=>[to,name+"() view returns(address)"];
async function accountPlan(view,spec,n,address,minimum){
 const f=spec.factory;
 const [[id,deadline,revision]]=await view.calls([[address,"due() view returns(uint256,uint256,uint256)"]]);
 if(id===0n&&deadline===0n)return;
 checked(id===n.windowId&&deadline===n.closesAt&&positive(revision));
 const [[registered],[owner],[factory],[mine],[usdc],[expectedUsdc],[gem],[hkt],[quotron],plan]=await view.calls([
  [f,"registered(address) view returns(bool)",address],getter(address,"owner"),getter(address,"factory"),
  getter(address,"mine"),getter(address,"usdc"),getter(spec.mine,"usdc"),getter(address,"gem"),getter(address,"hkt"),
  getter(address,"quotron"),[address,"plan() view returns(uint8[],uint256,uint256,uint256,uint256,bool,uint256)"]
 ]);
 checked(registered===true&&asAddress(owner)!==address&&factory===f&&mine===spec.mine&&usdc===expectedUsdc&&
   gem===n.tokens.GEM&&hkt===n.tokens.HKT&&quotron===n.tokens.QUOTRON);
 const [[mapped]]=await view.calls([[f,"accountOf(address) view returns(address)",owner]]);
 checked(mapped===address);
 const [tiles,perTile,last,remaining,total,paused,version]=plan;
 checked(!paused&&version===revision&&positive(remaining)&&remaining<=1000n&&remaining<=total&&last<id&&
   positive(perTile)&&perTile>=minimum&&tiles.length>=1&&tiles.length<=25&&new Set(tiles).size===tiles.length&&
   tiles.every(t=>t>=0n&&t<25n)&&positive(perTile*BigInt(tiles.length)));
 return {address,owner,id,deadline,revision,tiles:[...tiles],perTile,last,remaining,total};
}

export async function readQueue(view,spec,n,cursor){
 const {count,minimum}=await checkFactory(view,spec);
 const indices=page(count,cursor);
 const rows=await Promise.allSettled(indices.map(async index=>{
  const [[address]]=await view.calls([[spec.factory,"activeAt(uint256) view returns(address)",BigInt(index)]]);
  return accountPlan(view,spec,n,asAddress(address),minimum);
 }));
 let next=0,failed=0;
 const selected=[],seen=new Set();
 for(const [i,row] of rows.entries()){
  next=(indices[i]+1)%Number(count);
  if(row.status==="rejected"){failed++;continue;}
  const order=row.value;
  if(!order)continue;
  if(seen.has(order.address)){failed++;continue;}
  selected.push(order);
  seen.add(order.address);
  if(selected.length===BATCH)break;
 }
 return {selected,next,failed,active:Number(count)};
}

// Unlike the list position, account ownership, plan terms, revision and window must not change.
export async function recheckQueue(view,spec,n,selected){
 const {minimum}=await checkFactory(view,spec);
 return Promise.all(selected.map(order=>accountPlan(view,spec,n,order.address,minimum)));
}
