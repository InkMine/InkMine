import test from "node:test";
import assert from "node:assert/strict";
import {ethers as E} from "ethers";
import {
  ageText, relativeTime, historyFilter, historyNav, hitPage, minerResults, sortMiners,
  displayUnits, readMinerRows
} from "../frontend/explore.mjs";

const A = E.getAddress(E.toBeHex(101,20)), B = E.getAddress(E.toBeHex(102,20)), C = E.getAddress(E.toBeHex(103,20));
const row = {id:12,players:3n,tile:1,budget:200n,allocated:true,hkt:12n};
const event = (name,args,index,hash="tx")=>({name,args:{roundId:12n,...args},index,blockNumber:50,transactionHash:hash});
const deploy = (miner,amountPerTile,tiles,index,hash)=>event("Deployed",{miner,amountPerTile,tiles},index,hash);
const entries = [
  deploy(A,1n,[0],1,"first"),deploy(B,3n,[1],2),event("Played",{player:B},3),
  deploy(A,4n,[0,1],4),event("Played",{player:A},5),deploy(C,1n,[6,7,8],6,"manual")
];
const settled = event("RoundSettled",{winningTile:1n,roundReward:9n,motherlodePaid:5n,motherlodeHktPaid:3n},7);
const totals = Array(25).fill(0n);
totals[0] = 5n; totals[1] = 7n; totals[6] = totals[7] = totals[8] = 1n;

test("relative timestamps roll over from minutes to hours and days without fabricating missing times",()=>{
  for (const [elapsed,expected] of [[-10,"Just now"],[59,"Just now"],[60,"1 min ago"],[3599,"59 min ago"],
    [3600,"1h ago"],[86399,"23h ago"],[86400,"1d ago"],[5*86400,"5d ago"]]) {
    assert.equal(ageText(1000,1000+elapsed),expected);
  }
  assert.equal(relativeTime(undefined),"—");
  assert.equal(relativeTime("bad"),"—");
  assert.match(relativeTime(1700000000),/data-round-time="1700000000".*datetime="2023-11-14T22:13:20.000Z".*title="/);
});

test("Motherlode filter visits all played positions, skips idle windows and only rechecks appended rounds",async()=>{
  const session={deployment:{},mine:{}}, lengths=[];
  const batch=async(s,calls)=>{
    assert.equal(s,session);
    lengths.push(calls.length);
    return calls.map(([,method,arg])=>method==="playedRounds" ? BigInt((arg+1)*17) : arg%(17*9)===0);
  };
  const read = (end,page)=>hitPage({session,batch,end,page});
  const first = await read(202,1);
  assert.equal(first.total,22);
  assert.deepEqual(first.ids,Array.from({length:10},(_,i)=>(22-i)*9*17));
  assert.equal(session.positions.get(22*9*17),198);
  assert.deepEqual(lengths,[96,96,96,96,10,10]);
  assert.deepEqual((await read(202,3)).ids,[18*17,9*17]);
  assert.deepEqual((await read(202,4)).ids,[]);
  assert.equal(lengths.length,6);
  const updated=await read(207,1);
  assert.equal(updated.total,23);assert.equal(updated.ids[0],207*17);
  assert.deepEqual(lengths.slice(6),[5,5]);
  assert.match(historyFilter("hits-3"),/hits-1" aria-current="page"/);
  assert.match(historyNav(2,23,true),/hits-1.*23 hits.*hits-3/);
});

test("stale and legacy scans do not publish invalid pages",async()=>{
  const session={deployment:{legacy:true}};
  let current=true;
  const batch=async(_,calls)=>{
    assert(calls.every(([,method])=>method==="motherlodeHitOf"));
    current=false;
    return calls.map(()=>true);
  };
  await assert.rejects(hitPage({session,batch,end:9,page:1,current:()=>current}),/changed/);
  const empty=await hitPage({session,batch:async(_,calls)=>calls.map(()=>false),end:9,page:1});
  assert.deepEqual(empty,{total:0,ids:[]});
});

test("archive uses first winning-tile entry order, per-component remainders and per-tile refund floors",()=>{
  const streaks = new Map([[A.toLowerCase(),3n],[B.toLowerCase(),1n]]);
  const miners = minerResults({row,totals,logs:[settled,...entries].reverse(),streaks,version:4});
  const [a,b,c]=miners;
  assert.deepEqual(miners.map(m=>m.user),[A,B,C]);
  assert.deepEqual(miners.map(m=>m.mode),["Mixed","Auto","Manual"]);
  assert.deepEqual(miners.map(m=>m.status),["Won","Won","Miss"]);
  // B reached the winning tile first. A gets the remainder in all four pots.
  assert.deepEqual([b.gem,b.hkt],[3n+2n,1n+3n]);
  assert.deepEqual([a.gem,a.hkt],[6n+3n,2n+6n]);
  assert.equal(a.deployed,9n);assert.equal(a.tiles,2);
  assert.equal(a.payout,4n+3n);assert.equal(c.payout,0n);
  assert.equal(a.power,27n+112n);assert.equal(b.power,78n);
  assert.equal(c.power,null);assert.equal(c.gem,0n);assert.equal(c.hkt,0n);
  assert.deepEqual(sortMiners(miners,"power",false).map(m=>m.user),[B,A,C]);
  assert.deepEqual(sortMiners(miners,"power",true).map(m=>m.user),[A,B,C]);
  assert.deepEqual(sortMiners(miners,"tiles",true).map(m=>m.user),[C,A,B]);
  assert.equal(displayUnits(1n,18),"<0.000001");
  assert.equal(displayUnits(9007199254740993123456n,6),"9,007,199,254,740,993.123456");
});

test("V5 event credits override inferred earnings, including partial HKT allocation",()=>{
  const exact = [
    ...entries,...[A,B,C].map((miner,i)=>event("MinerSettled",{miner,refund:BigInt(3-i),power:BigInt(50+i)},8+i)),
    event("MinerReward",{miner:A,gem:4n,motherGem:1n,motherHkt:2n},12),
    event("MinerReward",{miner:B,gem:2n,motherGem:1n,motherHkt:1n},13),
    settled,event("MinerHkt",{miner:A,amount:8n},14)
  ];
  const [a,b,c] = minerResults({row:{...row,allocated:false,hkt:undefined},totals,logs:exact,version:5});
  assert.deepEqual([a.gem,a.hkt,a.payout,a.power,a.pending],[5n,10n,3n,50n,false]);
  assert.deepEqual([b.gem,b.hkt,b.pending],[3n,null,true]);
  assert.deepEqual([c.hkt,c.pending,c.power],[0n,false,52n]);
  const noHkt=minerResults({row,totals,logs:exact.filter(l=>l.name!=="MinerHkt"),version:5});
  assert.equal(noHkt[0].hkt,null);
  assert.equal(noHkt[0].pending,false);
});

test("V5 preserves settled Power including boosts, shows pre-Refine GEM, and leaves absent credits unknown",()=>{
  const round={...row,players:1n,budget:0n,hkt:0n};
  const board=Array(25).fill(0n);board[1]=2000000n;
  const deploys=[deploy(A,2000000n,[1],1,"one"),settled];
  const streaks=new Map([[A.toLowerCase(),1n]]);
  const input={row:round,totals:board,streaks,logs:deploys};
  assert.equal(minerResults({...input,version:4})[0].power,52000000n);
  for(const version of [5,undefined]){
    const [missing]=minerResults({...input,version});
    assert.deepEqual([missing.power,missing.gem,missing.hkt,missing.payout],[null,null,null,null]);
  }
  for (const power of [520000n,1040000n,0n]) {
    const [actual]=minerResults({...input,version:5,logs:[
      ...deploys,event("MinerSettled",{miner:A,power,refund:1980000n},3),
      event("MinerReward",{miner:A,gem:E.parseEther("1"),motherGem:0n,motherHkt:0n},4)
    ]});
    assert.equal(actual.power,power);
    assert.equal(actual.gem,E.parseEther("1"));
    assert.equal(actual.hkt,0n);
    assert.equal(actual.payout,1980000n);
  }
});

test("voids refund each full deployment, and incomplete logs are never presented as a full round",()=>{
  const refunds = minerResults({row:{...row,tile:null,voided:true},totals,logs:entries,version:5});
  for(const m of refunds){
    assert.equal(m.payout,m.deployed);
    assert.deepEqual([m.gem,m.hkt,m.power,m.status],[0n,0n,0n,"Refunded"]);
  }
  assert.throws(()=>minerResults({row,totals,logs:entries.slice(0,-1)}),/Incomplete round/);
  assert.throws(()=>minerResults({row,totals,logs:entries.filter(e=>e.index!==2)}),/Unmatched automatic/);
});

test("reader queries indexed round IDs and the separate AutoMiner, pins historical Power to the outcome block",async()=>{
  const mine=E.getAddress(E.toBeHex(201,20)), autoMiner=E.getAddress(E.toBeHex(202,20));
  const abi = new E.Interface([
    "event Deployed(uint256 indexed roundId,address indexed miner,uint256 amountPerTile,uint8[] tiles)",
    "event Played(address indexed player,uint256 indexed id,uint256 remaining)",
    "event RoundSettled(uint256 indexed roundId,uint8 winningTile,bool motherlodeHit,uint256 roundReward,uint256 motherlodePaid,uint256 motherlodeHktPaid,uint256 protocolFee)"
  ]);
  const log=(name,args,index)=>({...abi.encodeEventLog(name,args),index,blockNumber:920,transactionHash:"0xabc"});
  const session={ethers:E,mine:{target:mine},deployment:{chainId:31337,autoMiner,version:4}};
  const queried=[];
  const rpc={
    getBlock:async()=>({number:1250,timestamp:4000}),getTransactionReceipt:async()=>({blockNumber:920}),
    getLogs:async filter=>{
      queried.push(filter.address);
      assert.equal(filter.fromBlock,410);assert.equal(filter.toBlock,1250);
      assert.equal(filter.topics.at(-1),E.toBeHex(12,32));
      return filter.address===mine ? [log("Deployed",[12,A,100,[1]],1),log("RoundSettled",[12,1,false,20,0,0,2],3)] :
        [log("Played",[A,12,2],2)];
    },
    call:async({to,data,blockTag})=>{
      assert.equal(to,mine);assert.equal(blockTag,920);
      return E.toBeHex(data.startsWith(E.id("lastPlayedRound(address)").slice(0,10)) ? 12 : 4,32);
    }
  };
  const totals=Array(25).fill(0n);totals[1]=100n;
  const options={session,totals,row:{...row,tx:"0xabc",players:1n,budget:0n},current:()=>true,beaconTime:()=>3600};
  const [miner]=await readMinerRows(options,rpc);
  assert.deepEqual(queried,[mine,autoMiner]);
  assert.deepEqual([miner.mode,miner.gem,miner.power,miner.payout],["Auto",20n,2900n,99n]);
  const [unknown] = await readMinerRows(options,{...rpc,call:async()=>E.toBeHex(13,32)});
  assert.equal(unknown.power,null);
  assert.deepEqual(await readMinerRows({...options,current:()=>false},rpc),[]);
});
