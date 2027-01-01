import {RELEASE} from "./release.mjs";
import {mountReload} from "./index.mjs";
import {readMiner} from "./snapshot.mjs";
import {action,stale} from "./model.mjs";

// Only this fixed, reviewed set of actions is supported. No transaction bytes,
// spender, recipient, signing RPC name or token address come from the host UI.
const methods=Object.freeze({
  create:"create() returns(address)",
  start:"start(uint256,uint8[],uint256,uint256,uint256)",topUp:"topUp(uint256)",
  pause:"pause()",resume:"resume()",stop:"stop()",withdraw:"withdraw()",
  claimTokens:"claimTokens()",claimHkt:"claimHkt()",claimQuotron:"claimQuotron()",
  enterDraw:"enterDraw(uint256,uint256)",run:"run(uint256,uint256)"
});
const check=(value,message)=>{if(!value) throw Error(message);};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const timestamp=()=>Math.floor(Date.now()/1000);
const idle=Object.freeze({refresh:async()=>false,sync:()=>false,destroy:()=>{}});

function canonical(E,pins,s,request) {
  const {method,args}=request;
  check(Object.hasOwn(methods,method) && Array.isArray(args),"Unknown miner action");
  const draft={enabled:true};
  if (method==="start") {
    draft.rounds=String(args[3]);draft.deposit=E.formatUnits(args[4],6);
  }
  if (method==="topUp") draft.topUp=E.formatUnits(args[0],6);
  if (method==="enterDraw") draft.power=E.formatUnits(args[1],6);
  const intent=action(pins,s,draft,method);
  const iface=new E.Interface(["function "+methods[method]]);
  const data=iface.encodeFunctionData(method,intent.args);
  check(request.chainId===57073 && request.to===intent.to && request.from===intent.from &&
    request.review===intent.review && data===iface.encodeFunctionData(method,args) &&
    request.approval?.token===intent.approval?.token && request.approval?.spender===intent.approval?.spender &&
    request.approval?.amount===intent.approval?.amount,"Plan, destination or approval changed");
  return {intent,iface,data};
}

function transaction(E,pins,s,request,approve) {
  const {intent,iface,data}=canonical(E,pins,s,request);
  const tx={from:s.wallet,to:intent.to,value:"0x0",data};
  if(!approve) return {tx,iface,method:intent.method};
  const approval=intent.approval;
  check(approval && approval.amount>0n && approval.amount<E.MaxUint256 &&
    approval.spender===s.accountOf && approval.token===pins.usdc &&
    (intent.method==="start" || intent.method==="topUp"),"Invalid approval");
  const token=new E.Interface(["function approve(address,uint256) returns(bool)"]);
  tx.to=pins.usdc;
  tx.data=token.encodeFunctionData("approve",[s.accountOf,approval.amount]);
  return {tx,iface:token,method:"approve"};
}

async function receipt(E,rpc,pending) {
  const {hash,tx}=pending;
  const r=await rpc.send("eth_getTransactionReceipt",[hash]);
  if (!r) return null;
  const [network,actual,block]=await Promise.all([
    rpc.send("eth_chainId",[]),rpc.send("eth_getTransactionByHash",[hash]),
    rpc.send("eth_getBlockByNumber",[r.blockNumber,false])
  ]);
  const n=Number(r.blockNumber);
  check(BigInt(network)===57073n && actual && BigInt(actual.chainId)===57073n &&
    Number.isSafeInteger(n) && n>0 && E.isHexString(r.blockHash,32) && block?.hash===r.blockHash &&
    actual.blockHash===r.blockHash && Number(actual.blockNumber)===n && Number(block.number)===n &&
    r.transactionHash===hash && actual.hash===hash && block.transactions[Number(r.transactionIndex)]===hash &&
    [actual,r].every(t=>E.getAddress(t.to)===tx.to && E.getAddress(t.from)===tx.from) &&
    BigInt(actual.value)===0n && actual.input?.toLowerCase()===tx.data &&
    (r.status==="0x0" || r.status==="0x1"),"Unverified transaction receipt");
  return Object.freeze({status:Number(r.status),blockNumber:n,hash});
}

export function connectReload(host,options={}) {
  host.hidden=true;
  if (!RELEASE) return idle;
  const {E,rpc,injected,account,isCurrent,board,acquire,notice}=options;
  check([rpc?.send,injected?.request,isCurrent,board,acquire,notice].every(fn=>typeof fn==="function"),
    "Incomplete miner host");
  const wallet=E.getAddress(account);
  const request=injected.request.bind(injected);
  let destroyed=false,last=null,held=false,pending=null,reading=null,sequence=0,failed=false;
  const card=mountReload(host,{submit,selectReload:options.selectReload});
  const events=["accountsChanged","chainChanged","disconnect"];
  for (const event of events) injected.on?.(event,destroy);
  function destroy() {
    if (destroyed) return;
    destroyed=true;sequence++;last=null;
    for(const event of events) injected.removeListener?.(event,destroy);
    card.destroy();
  }
  function active() {
    if(destroyed || !isCurrent()) {
      destroy();
      throw Error("Miner session ended");
    }
  }
  function visible(snapshot) {
    const b=board();
    return Object.freeze({...snapshot,tiles:Object.freeze(Array.from(b.tiles)),perTile:b.perTile,
      autoMode:b.autoMode,prepaid:b.prepaid===true,
      busy:!held && Boolean(b.busy || pending),stale:failed || b.stale!==false});
  }
  function sync() {
    if (destroyed || !isCurrent()) {destroy();return false;}
    return card.update(last ? visible(last) : null);
  }
  async function next() {
    active();
    const s=await readMiner(E,rpc,RELEASE,wallet);
    active();
    return s;
  }
  function commit(s) {
    check(!last || (s.block>=last.block && (s.block!==last.block || s.blockHash===last.blockHash)),
      "Block changed during miner read");
    last=s;failed=false;
    check(sync(),"Unverified miner");
    return visible(s);
  }
  function refresh() {
    if (destroyed || held) return Promise.resolve(false);
    if (reading) return reading;
    const version=++sequence;
    reading=(async()=>{
      try {
        active();
        if (pending) {
          const sent=pending;
          const r=await receipt(E,rpc,sent);
          if (!r || version!==sequence) return false;
          pending=null;
          notice(r.status!==1?"Miner transaction reverted. Check any outstanding approval.":sent.approve?
            "USDC approval confirmed. Review the plan again before depositing.":"Miner transaction confirmed.");
        }
        const raw=await next();
        if(version!==sequence) return false;
        commit(raw);
        return true;
      } catch {
        if (version===sequence && !destroyed) {
          // Keep an interrupted deposit visibly disabled, never silently
          // replace it with the prepaid plan's wallet button on RPC failure.
          failed=true;
          if (last && !pending) sync();
          else {last=null;card.update(null);}
        }
        return false;
      } finally {
        if (version===sequence) reading=null;
      }
    })();
    return reading;
  }
  async function checkWallet(s) {
    const tag=E.toQuantity(s.block);
    const [chain,accounts,header]=await Promise.all([
      request({method:"eth_chainId"}),request({method:"eth_accounts"}),
      request({method:"eth_getBlockByNumber",params:[tag,false]})
    ]);
    active();
    check(BigInt(chain)===57073n && E.getAddress(accounts[0])===wallet &&
      header?.hash===s.blockHash && BigInt(header.number)===s.block &&
      Number(header.timestamp)===s.timestamp && !stale(s,timestamp()),"Wallet or Ink block changed");
  }
  async function confirm(sent) {
    // Never resubmit automatically. A timeout leaves the exact hash pending.
    for (let i=0;i<45;i++) {
      active();
      const r=await receipt(E,rpc,sent);
      active();
      if (r) {
        pending=null;
        check(r.status===1,"Miner transaction reverted");
        return r;
      }
      await delay(1600);
    }
    throw Error("Receipt pending");
  }
  async function send(intent,assertCurrent,s,approve) {
    assertCurrent();active();
    const {tx,iface,method}=transaction(E,RELEASE,s,intent,approve);
    const result=await rpc.send("eth_call",[tx,E.toQuantity(s.block)]);
    if (approve) check(iface.decodeFunctionResult(method,result)[0]===true,"Approval simulation failed");
    else if(method==="create") check(iface.decodeFunctionResult(method,result)[0]!==E.ZeroAddress,"Creation simulation failed");
    else check(result==="0x","Unexpected miner simulation");
    await checkWallet(s);
    // Rebuild from current board selection and the last validated block.
    assertCurrent();active();
    const checked=transaction(E,RELEASE,visible(s),intent,approve);
    check(!pending && checked.tx.data===tx.data && checked.tx.to===tx.to &&
      checked.tx.from===tx.from && tx.value==="0x0","Transaction changed");
    const hash=await request({method:"eth_sendTransaction",params:[{...checked.tx,chainId:"0xdef1"}]});
    check(E.isHexString(hash,32) && hash!==E.ZeroHash,"Wallet did not return a transaction hash");
    const sent=Object.freeze({hash,tx:Object.freeze(checked.tx),approve});
    pending=sent;
    return confirm(sent);
  }
  async function after(received) {
    for(let i=0;i<3;i++) {
      const observed=await next();
      if (observed.block>=BigInt(received.blockNumber)) return observed;
      await delay(500);
    }
    throw Error("RPC has not reached the confirmed transaction");
  }
  async function submit(intent,{assertCurrent}) {
    active();
    check(!held && !pending && last && !failed && !board().busy,"Another transaction is pending");
    assertCurrent();
    canonical(E,RELEASE,visible(last),intent);
    held=true;sequence++;reading=null;
    let unlock,approved=false;
    try {
      unlock=acquire();
      check(typeof unlock==="function","Unable to reserve wallet");
      let s=commit(await next());
      assertCurrent();
      const {approval}=canonical(E,RELEASE,s,intent).intent;
      if (approval && s.allowance!==approval.amount) {
        const r=await send(intent,assertCurrent,s,true);
        approved=true;
        s=commit(await after(r));
        assertCurrent();
      }
      if(approval) check(s.allowance===approval.amount,"The exact USDC approval is missing");
      const result=await send(intent,assertCurrent,s,false);
      // Creation can change accountOf. Deliver new identity only after verifying
      // the new contract and its binding to the same wallet.
      const observed=await after(result);
      check(observed.miner && (!approval || observed.allowance===0n),"Check transaction effects and allowance");
      commit(observed);
      return result;
    } catch(error) {
      if (!destroyed) {
        if (pending) notice("Confirmation pending. Check "+pending.hash+" before retrying.");
        else if (approved) notice("Check your USDC allowance before retrying. The approval was confirmed.");
        else if (error?.code!==4001) notice("Could not verify the miner action. Check the wallet and plan before retrying.");
      }
      throw error;
    } finally {
      held=false;
      if (typeof unlock==="function") unlock();
      if (!destroyed) sync();
    }
  }
  return Object.freeze({refresh,sync,destroy});
}
