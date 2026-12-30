import test from "node:test";
import assert from "node:assert/strict";
import { walletPicker } from "../frontend/wallet.mjs";
import { connectEmbedded, findEmbedded } from "../web-auth/session.mjs";

const address = "0x1111111111111111111111111111111111111111";
const deployment = {environment:"ink-sepolia", chainId:763373, allowLocalMiner:false};
const wallet = {address, walletClientType:"privy"};

test("email sign-in selects only the signed-in user's primary embedded Ethereum account",()=>{
  const user = {linkedAccounts:[{...wallet, type:"wallet", chainType:"ethereum"}]};
  const wrong = {...wallet, address:"0x2222222222222222222222222222222222222222"};
  const external = {...wallet, walletClientType:"metamask"};
  assert.equal(findEmbedded(user,[external, wrong, wallet]),wallet);
  assert.equal(findEmbedded(user,[wrong,external]),null);
  assert.equal(findEmbedded({linkedAccounts:[]},[wallet]),null);
});

test("email wallet requires Ink Sepolia and the selected address without asking to sign",async()=>{
  let chainId=763373, account=address;
  const provider = { request:async({method})=>{
    if(method==="eth_chainId") return "0x"+chainId.toString(16);
    if(method==="eth_accounts") return [account];
    throw Error("Unexpected wallet request");
  }};
  const handle = {...wallet, switchChain:async id=>assert.equal(id,763373), getEthereumProvider:async()=>provider};
  assert.deepEqual(await connectEmbedded(handle), {address,provider});
  chainId=57073;
  await assert.rejects(connectEmbedded(handle),/Ink Sepolia/);
  chainId=763373;
  account=undefined;
  await assert.rejects(connectEmbedded(handle),/changed/);
});

test("wallet picker loads Privy only on explicit email selection and clears session listeners",async t=>{
  const browser={request(){}}, buttons=[];
  global.window=Object.assign(new EventTarget(),{ethereum:browser});
  global.document={createElement:()=>({})};
  t.after(()=>{delete global.window; delete global.document;});
  let action="cancel", imports=0, disconnects=0, watcher;
  const list={replaceChildren(){buttons.length=0;}, append(button){buttons.push(button);}};
  const dialog={querySelector:s=>s===".wallets"?list:{},showModal(){this.returnValue=action;this.onclose();}};
  let connected={address,provider:{request(){}}};
  const picker=walletPicker(dialog, async()=>{
    imports++;
    return {connect:async()=>connected, onSessionLost(fn){watcher=fn; return ()=>{watcher=null;};},async disconnect(){disconnects++;}};
  });
  assert.equal((await picker.pick(null,{...deployment,chainId:57073})).provider,browser);
  assert.equal(await picker.pick(null,deployment),null);
  assert.match(buttons[0].textContent,/email/);
  action="1";
  assert.equal((await picker.pick(null,deployment)).provider,browser);
  assert.equal(imports,0);
  action="0";
  const choice=await picker.pick(null,deployment);
  assert.equal(choice.address,address);
  assert.equal(imports,1);
  const changed=()=>{};
  picker.watch(choice,changed);
  assert.equal(typeof watcher,"function");
  assert.equal(picker.hasEmail(),true);
  await picker.disconnect();
  assert.equal(picker.hasEmail(),false);
  assert.equal(disconnects,1);
  assert.equal(watcher,null);
  let changes=0;
  picker.watch(choice,()=>changes++);
  watcher();
  assert.equal(changes,1);
  assert.equal(picker.hasEmail(),false);
  assert.equal(disconnects,1);
  assert.equal(watcher,null);
  connected=null;
  assert.equal(await picker.pick(null,deployment),null);
});
