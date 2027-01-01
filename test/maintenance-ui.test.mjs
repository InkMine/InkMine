import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {roundSettlement} from "../frontend/ledger.mjs";
import {describeHistory} from "../frontend/fairness.mjs";
import {beaconTime} from "../frontend/quicknet.mjs";

// Exercise the app's actual event handlers without booting a provider, a wallet
// or a timer. The mocks only record the action selected by the UI.
const source = readFileSync(new URL("../frontend/app.js", import.meta.url), "utf8");
function section(from, to) {
  const start = source.indexOf(from), end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}
function fixture(change = {}) {
  const nodes = {}, calls = [];
  const $ = id => nodes[id] ??= {};
  const dialog = $("maintDialog");
  dialog.showModal = () => { assert.ok(!dialog.open); dialog.open = true; };
  dialog.close = result => {
    dialog.open = false;
    dialog.returnValue = result;
    const finish = dialog.onclose;
    finish();
    return finish;
  };
  const state = {operator:true, v5:true, account:"owner", paused:false, ...change};
  const context = {
    $, set:(id,value)=>$(id).textContent=value, state, MAINNET:true,
    chain:{account:state.account, mine:{
      setPaused:value=>calls.push(["pause",value]),
      processSettlement:()=>calls.push("process"),
      voidRound:()=>calls.push("refund"),
      resolve:proof=>calls.push(proof)
    }},
    connecting:false, stale:false, busy:false,
    document:{createElement:()=>({}),createTextNode:data=>({data})},
    describeHistory, beaconTime, fetchProof:async()=>"proof",
    transact:make=>context.state.account ? make(context.chain,context.state) : calls.push("connect")
  };
  $("mineTimeline").replaceChildren = (text,link) => {
    $("mineTimeline").firstChild = text;
    link.parentNode = $("mineTimeline");
  };
  runInNewContext([
    section("function canManageMining(", "function reviewAuto("),
    section("const settlementLink =", "function render()"),
    section("function submitProof(", "async function deploy(")
  ].join("\n"),context);
  return {context,$,calls,dialog,state};
}

test("Mine and footer share a single owner confirmation for both directions", () => {
  for (const paused of [false,true]) {
    const {context,$,calls,dialog,state} = fixture({paused});
    context.renderMaintenance(state,false);
    assert.equal($("ownerControls").hidden,false);
    assert.equal($("maintenance").hidden,false);
    assert.equal($("mineMaintenance").textContent,paused ? "Resume mining" : "Pause mining");
    assert.equal($("mineMaintenance").onclick,$("maintenance").onclick);
    $("mineMaintenance").onclick();
    $("maintenance").onclick();
    assert.equal(dialog.open,true);
    assert.equal($("maintTitle").textContent,paused ? "Resume mining?" : "Pause new entries?");
    dialog.close("cancel");
    $("maintenance").onclick();
    assert.deepEqual(calls,[]);
    const finish = dialog.close("confirm");
    finish();
    assert.deepEqual(calls,[["pause",!paused]]);
  }
});

test("maintenance is hidden from other accounts, archives and readers", () => {
  for (const change of [{operator:false},{account:null},{archive:true},{v5:false}]) {
    const {context,$,calls,dialog,state} = fixture(change);
    context.renderMaintenance(state,false);
    assert.ok($("ownerControls").hidden && $("maintenance").hidden);
    $("mineMaintenance").onclick();
    assert.ok(!dialog.open);
    assert.deepEqual(calls,[]);
  }
});

test("a pending or invalidated review cannot resume mining", () => {
  for (const invalidate of [
    c=>c.chain={...c.chain}, c=>c.state.account="new", c=>c.state.operator=false,
    c=>c.state.paused=false, c=>c.stale=true, c=>c.connecting=true, c=>c.busy=true
  ]) {
    const {context,$,calls,dialog,state} = fixture({paused:true});
    context.renderMaintenance(state,true);
    assert.ok($("mineMaintenance").disabled && $("maintenance").disabled);
    context.renderMaintenance(state,false);
    $("mineMaintenance").onclick();
    invalidate(context);
    dialog.close("confirm");
    assert.deepEqual(calls,[]);
  }
});

test("paused mining still allows public proofs, refunds and follow-up batches", async () => {
  const due = beaconTime(77n);
  for (const [change,action] of [
    [{},"proof"], [{now:due+257},"refund"], [{processing:true},"process"],
    [{processing:true,refunding:true},"process"], [{account:null},"connect"],
    [{archive:true},null], [{active:false},null]
  ]) {
    const {context,$,calls,state} = fixture({operator:false,paused:true,active:true,awaiting:true,
      mineBeacon:77n,now:due,timeout:256,roundId:"9",...change});
    state.settlement = roundSettlement(state,due);
    context.renderSettlement(state,false,"");
    const button = $("resolveRound");
    assert.equal(button.hidden,!action);
    assert.equal(button.disabled,!action);
    if (action) await button.onclick();
    assert.deepEqual(calls,action ? [action] : []);
  }
});
