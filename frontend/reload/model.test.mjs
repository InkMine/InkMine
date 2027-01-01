import {test} from "node:test";
import assert from "node:assert/strict";
import {mountReload} from "./index.mjs";
import {RELEASE} from "./release.mjs";
import {action,verified,gemBreakdown,planPreview,units,fmt} from "./model.mjs";
import {addr,draft,ether,release,snapshot,usdc} from "./fixtures.test-data.mjs";

const now=1871000000;
const fixture=mode=>snapshot(mode,now);
const run=(s,method,changes={},when=now)=>action(release,s,{...draft,...changes},method,when);

test("undeployed code does not mount or request a wallet even with a valid-looking injected manifest",{skip:!!RELEASE},()=>{
  const host={hidden:false};
  const ui=mountReload(host,{release,submit(){throw Error("unexpected submit");}});
  assert.equal(ui.update(fixture("running")),false);
  assert.deepEqual(host,{hidden:true});
  ui.destroy();
});

test("fails closed on wrong chain, bytes, roles, token wiring, copied miner or inconsistent due window",()=>{
  const s=fixture("running");
  assert.equal(verified(release,s),true);
  for(const patch of [{chainId:763373},{mine:addr(4)},{accountOf:addr(9)},{wallet:addr(8)},
    {factoryHash:"0x"+"cc".repeat(32)},{factoryMine:addr(7)},{factoryVersion:2n}]){
    assert.equal(verified(release,{...s,...patch}),false);
  }
  for(const patch of [{owner:addr(9)},{registered:false},{runtimeChecked:false},{factory:addr(9)},
    {usdc:addr(3)},{quotron:addr(7)},{mine:addr(7)},{address:addr(7)},
    {due:{...s.miner.due,revision:20n}},{plan:{...s.miner.plan,tiles:[1,1]}}]){
    assert.equal(verified(release,{...s,miner:{...s.miner,...patch}}),false);
  }
  assert.throws(()=>run(s,"run",{},now+19),/fresh chain/);
  assert.throws(()=>run({...s,busy:true},"run"),/current transaction/);
  assert.throws(()=>run(s,"transfer"),/Unsupported/);
});

test("cash, refunds and deposits use integer micro-units, with separate gross deployment cap",()=>{
  const s=fixture("new");
  assert.equal(units(".000001"),1n);
  assert.equal(fmt(1012345678n),"1,012.345678");
  assert.equal(fmt(1n,18),"<0.000001");
  for(const v of ["","-1","1e9","0.0000001","1,234","Infinity",String(2n**256n)])assert.equal(units(v),null);
  const create=run(fixture("create"),"create");
  assert.equal(create.to,s.factory);
  assert.equal(create.approval,null);
  assert.throws(()=>run(fixture("create"),"create",{enabled:false}));
  assert.equal(planPreview(s,draft).missing,1500000n);
  assert.equal(planPreview(s,draft).limit,80n*usdc);
  const start=run(s,"start");
  assert.equal(start.to,s.miner.address);
  assert.deepEqual(start.args,[51n,[0,4],usdc,40n,2500000n]);
  assert.deepEqual(start.approval,{token:release.usdc,spender:s.miner.address,amount:2500000n});
  assert.ok(Object.isFrozen(start.args[1]));
  assert.throws(()=>run(s,"start",{deposit:"1.499999"}),/1.5 USDC/);
  s.miner.surplus=100n*usdc;
  assert.throws(()=>run(s,"start",{deposit:""}),/1.5 USDC/);
  s.miner.funds.cash=1500000n;
  assert.equal(run(s,"start",{deposit:""}).approval,null);
  for(const rounds of ["0","1001","3.1","-1"]) assert.throws(()=>run(s,"start",{rounds}));
  for(const rounds of ["1","1000"])assert.equal(run(s,"start",{rounds}).args[3],BigInt(rounds));
  for (const changes of [{tiles:[]},{tiles:[4,4]},{tiles:[25]},{tiles:[-1]},{perTile:9999n},
    {round:50n},{entryOpen:false},{retired:true},{paused:true},{closesAt:BigInt(now)},{settling:true}])
    assert.throws(()=>run({...s,...changes},"start"));
});

test("manual top-up never changes rounds, due execution is version-bound, exits recover late refunds",()=>{
  const s=fixture("running");
  const top=run(s,"topUp");
  assert.deepEqual(top.args,[625000n]);
  assert.equal(top.approval.amount,625000n);
  assert.equal(run(fixture("paused"),"topUp").approval.amount,625000n);
  assert.throws(()=>run({...s,retired:true},"topUp"));
  for (const topUp of ["","0","50.000001","-1"])assert.throws(()=>run(s,"topUp",{topUp}));
  assert.deepEqual(run(s,"run").args,[51n,21n]);
  assert.throws(()=>run(fixture("low"),"run"));
  assert.throws(()=>run(s,"withdraw"));
  for(const [state,method] of [[s,"stop"],[s,"pause"],[s,"run"],[fixture("paused"),"resume"],
    [fixture("paused"),"withdraw"],[{...s,paused:true},"withdraw"],[{...s,retired:true},"stop"],
    [fixture("new"),"withdraw"]]) assert.equal(run(state,method).approval,null);
  const stray=fixture("new");stray.miner.funds.pendingUsdc=0n;stray.miner.surplus=2n*usdc;
  assert.match(run(stray,"withdraw").detail,/2 USDC/);
  assert.throws(()=>run({...fixture("paused"),paused:true},"resume"));
});

test("miner rewards and manual draw remain separate",()=>{
  const s=fixture("paused");
  assert.deepEqual(gemBreakdown(s.miner.funds),{raw:10n*ether,refined:2n*ether,fee:ether,net:11n*ether});
  assert.equal(gemBreakdown({...s.miner.funds,principalGem:13n*ether}).fee,12n*ether/10n);
  for(const method of ["claimTokens","claimHkt","claimQuotron","enterDraw"]){
    const a=run(s,method);
    assert.equal(a.approval,null);assert.equal(a.to,s.miner.address);
  }
  assert.throws(()=>run({...s,settling:true},"claimTokens"));
  assert.deepEqual(run(s,"enterDraw").args,[9n,100000n]);
  assert.throws(()=>run({...s,drawClosesAt:BigInt(now)},"enterDraw"));
  for(const power of ["-1","0","4.000001","1.0000001"])assert.throws(()=>run(s,"enterDraw",{power}));
  assert.notEqual(run(s,"enterDraw").review,run({...s,epoch:10n},"enterDraw").review);
});
