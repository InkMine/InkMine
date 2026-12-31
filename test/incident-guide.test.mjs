import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import guide from "../ops/incident-guide/guide.js";

const read=file=>readFileSync(new URL("../"+file,import.meta.url),"utf8");
const local=name=>read("ops/incident-guide/"+name);
const mine=read("src/InkGridMine.sol");
const main=read("src/candidate/InkMainnetMine.sol");
const {subjects,timeline}=guide;
function body(source,name) {
  const fragment=source.split("function "+name+"(")[1];
  assert.ok(fragment,"Missing "+name);
  return fragment.split(/\n    }/)[0];
}

test("local only, no entry for targets, external resources, wallet or transactions",()=>{
  const html=local("index.html");
  const content=[html,local("guide.js"),local("screen.js"),local("guide.css")].join("\n");
  assert.match(html,/connect-src 'none'/);
  assert.match(html,/form-action 'none'/);
  assert.doesNotMatch(content,/https?:|<form|<input|<textarea|<iframe|fetch\s*\(|XMLHttpRequest|WebSocket|\.ethereum|localStorage|document\.cookie|\.innerHTML|location\.|0x[0-9a-f]{40}/i);
  assert.deepEqual([...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(m=>m[1]),["guide.css","guide.js","screen.js"]);
});

test("each offline scenario displays the expected role, steps, player rights and result",()=>{
  class Element {
    replaceChildren(...elements){this.children=elements;}
    setAttribute(key,value){this[key]=value;}
  }
  const fields=new Map([...local("index.html").matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new Element()]));
  const find=key=>fields.get(key);
  const document={getElementById:find,createElement:()=>new Element()};
  runInNewContext(local("screen.js"),{document,InkMineGuide:guide});
  const menu=find("menu").children;
  assert.equal(menu.length,10);
  let variants=0;
  for(const [i,choice] of menu.entries()){
    choice.onclick();
    assert.equal(menu.filter(b=>b["aria-pressed"]==="true").length,1);
    for(const key of ["title","players","role","status","finish"]){
      assert.equal(find(key).textContent,subjects[i][key]);
      assert.ok(find(key).textContent.length);
    }
    for(const key of ["action","inspect"])assert.deepEqual([...find(key).children].map(e=>e.textContent),subjects[i][key]);
    const scenarios=find("variants").children;
    for(const [j,variant] of scenarios.entries()){
      variants++;
      variant.onclick();
      assert.equal(scenarios.filter(b=>b["aria-pressed"]==="true").length,1);
      assert.equal(find("result").textContent,subjects[i].variants[j][1]);
      assert.equal(find("explanation").textContent,subjects[i].variants[j][2]);
    }
  }
  assert.equal(variants,30);
});

test("candidate timing, reveal boundary and permissionless batch continuation agree with source",()=>{
  assert.match(main,new RegExp("relayer, "+timeline.round+", "+timeline.reveal+", minimumPerTile"));
  assert.match(mine,/GENESIS = 1692803367;/);
  assert.match(body(mine,"_verify"),/block.timestamp < due\)/);
  assert.match(body(mine,"_verify"),/block.timestamp > due \+ revealTimeout/);
  assert.match(body(mine,"_expired"),/block.timestamp > GENESIS .*\* 3 \+ revealTimeout/);
  assert.match(mine,new RegExp("BATCH_SIZE = "+timeline.batch+";"));
  assert.match(body(mine,"voidRound"),/settling \|\| refunding/);
  assert.match(body(mine,"processSettlement"),/_processRefunds\(\)/);
  assert.match(body(mine,"processSettlement"),/_processSettlement\(\)/);
  assert.doesNotMatch(body(mine,"processSettlement"),/onlyOwner|onlyKeeper/);
  assert.match(body(mine,"_processRefunds"),/usdcClaimable/);
  assert.match(body(mine,"availablePower"),/drawVoided/);
  const reveal=subjects.find(s=>s.title==="drand 超时").variants;
  assert.deepEqual(reveal.slice(-2).map(v=>v[0]),["T + 256 秒","T + 257 秒"]);
});

test("entry, retirement, claims and existing jackpot restrictions remain separate",()=>{
  for(const name of ["stake","deployForRound","enterDraw"])assert.match(body(mine,name),/retired \|\| paused/);
  for(const name of ["unstake","claimTokens","claimUsdc","claimHkt","claimStakingRewards","resolveJackpot","voidJackpotDraw"])
    assert.doesNotMatch(body(mine,name),/paused|retired/);
  assert.match(body(mine,"claimTokens"),/if \(settling\)/);
  assert.match(body(mine,"_maybeOpenJackpotDraw"),/paused \|\| retired \|\| jackpotDrawOpen/);
  assert.match(body(mine,"retire"),/roundOpen \|\| jackpotDrawOpen/);
  assert.match(body(mine,"retire"),/_beforeRetire\(\)/);
  assert.match(body(main,"_beforeRetire"),/!paused/);
  assert.match(body(mine,"setPaused"),/retired \|\| paused == value/);
  const auto=read("src/AutoMiner.sol");
  assert.match(body(auto,"stop"),/p.cost \* p.remaining/);
  assert.doesNotMatch(body(auto,"stop"),/paused|retired/);
  assert.match(body(auto,"topUp"),/mine.paused\(\)/);
  assert.doesNotMatch(body(read("src/BurnPool.sol"),"claim"),/paused|retired/);
  assert.match(body(read("src/PrizeVault.sol"),"donationRoom"),/m.paused\(\)/);
});

test("purchase isolation, quote validity, policies and proposal delay follow current source",()=>{
  assert.match(body(mine,"checkedSwap"),/purchasesPaused/);
  assert.match(body(mine,"setSwapBounds"),/purchasesPaused/);
  assert.match(body(mine,"setSwapBounds"),new RegExp("block.timestamp \\+ "+timeline.quote/60+" minutes"));
  assert.match(body(mine,"executeBuys"),/settling \|\| refunding/);
  assert.doesNotMatch(body(mine,"executeBuys"),/purchasesPaused/);
  assert.match(main,/Policy\(50e6, 30\)/);
  assert.match(main,/Policy\(5e6, 10\)/);
  for(const name of ["setKeeper","setPurchasesPaused","activateSwapAdapter"])assert.match(body(mine,name),/_clearQuotes\(\)/);
  assert.equal(body(mine,"_clearQuotes").match(/delete quoteValidUntil/g).length,3);
  assert.match(mine,new RegExp("ADAPTER_DELAY = "+timeline.adapter/86400+" days"));
  assert.match(body(mine,"activateSwapAdapter"),/block.timestamp < adapterReadyAt/);
  assert.match(body(mine,"cancelSwapAdapter"),/_cancelAdapter\(\)/);
});

test("Owner handover uses the controller for nomination and mine for acceptance",()=>{
  assert.match(body(main,"nominateOwner"),new RegExp("block.timestamp \\+ "+timeline.owner/86400+" days"));
  assert.match(body(main,"consumeNomination"),/block.timestamp > ownerDeadline/);
  assert.match(body(main,"cancelOwnerTransfer"),/delete pendingOwner/);
  const accept=body(main,"acceptOwnership");
  for(const action of ["opening.consumeNomination(msg.sender)","owner = msg.sender","_cancelAdapter()","_clearQuotes()"])
    assert.ok(accept.includes(action),action);
});
