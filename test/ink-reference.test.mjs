import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash,generateKeyPairSync,sign} from "node:crypto";
import {readFileSync} from "node:fs";
import {ZeroAddress,ZeroHash} from "ethers";
import {createInkReferenceClient} from "../scripts/ink-reference.mjs";
import {reviewInkQuotes} from "../scripts/ink-quotes.mjs";
import {HKT_POOL} from "../frontend/ledger.mjs";

// Disposable in-memory signing fixtures for the reference message only.
const keys=generateKeyPairSync("ed25519");
const net=JSON.parse(readFileSync(new URL("../config/networks.json",import.meta.url))).inkMainnet;
const at=1_800_000_000;
const config={endpoint:"https://quotes.example.invalid/ink",sourceId:"test-a",independenceReviewed:true,
  publicKey:keys.publicKey.export({format:"der",type:"spki"}).toString("base64")};
const address=n=>"0x"+String(n).repeat(40);
const hash=n=>"0x"+String(n).repeat(64);

function setup() {
  const deployment={chainId:57073,mine:address(1),adapter:address(2),gem:address(3),vault:address(4),
    autoMiner:address(5),keeper:address(6),hashes:{mine:hash(1),adapter:hash(2),gem:hash(3),vault:hash(4),autoMiner:hash(5)},
    market:{launchId:12n,poolId:hash(7)}};
  const amounts={miner:120000n,motherlode:120000n,prize:300000n,buyback:400000n};
  const tokens={HKT:net.hkt,GEM:deployment.gem,QUOTRON:net.quotron};
  const snapshot={mode:"observed",chainId:57073,block:65000000,hash:hash(8),timestamp:at,mine:deployment.mine,
    adapter:deployment.adapter,keeper:deployment.keeper,amounts,tokens,processing:false,allocating:false,
    live:Object.fromEntries(Object.keys(tokens).map(k=>[k,{rate:0n,until:0n}])),
    legs:Object.fromEntries(Object.entries(amounts).map(([k,input])=>[k,{input,out:100n*input}]))};
  return {snapshot,deployment};
}

const mime={"content-type":"application/json"};
const response=value=>new Response(JSON.stringify(value),{headers:mime});
function fixture(url,{changeRequest,changeQuote,changeEnvelope}={}) {
  const params=new URL(url).searchParams;
  const original=Buffer.from(params.get("request"),"base64url");
  const request=JSON.parse(original);
  changeRequest?.(request);
  const quote={
    requestHash:createHash("sha256").update(JSON.stringify(request)).digest("hex"),
    observedAt:at,validUntil:at+29,
    outputs:request.orders.map(({name,input})=>({name,out:String(100n*BigInt(input))}))
  };
  changeQuote?.(quote);
  const bytes=Buffer.from("InkMine/net-output/v1\n"+JSON.stringify(quote));
  const envelope={quote,signature:sign(null,bytes,keys.privateKey).toString("base64")};
  changeEnvelope?.(envelope);
  return {request,envelope};
}

const client=(fetchImpl,now=()=>at)=>createInkReferenceClient(config,{fetchImpl,now});
const service=changes=>url=>response(fixture(url,changes).envelope);

test("signed, size-specific net outputs reach the existing HKT, prize and buyback review",async()=>{
  const context=setup();
  context.snapshot.nonceJournal="never send";
  const references=await client((url,options)=>{
    assert.equal(options.method,"GET");
    assert.equal(options.credentials,"omit");
    assert.equal(options.redirect,"error");
    assert.equal(options.cache,"no-store");
    assert.ok(options.signal instanceof AbortSignal);
    const {request:r,envelope}=fixture(url);
    assert.equal(r.domain,"InkMine/net-output/v1");
    assert.equal(r.sourceId,"test-a");
    assert.equal(r.chainId,57073);
    assert.equal(r.hash,context.snapshot.hash);
    assert.equal(r.deployment.keeper,context.deployment.keeper);
    assert.equal(r.deployment.market.launchId,"12");
    assert.equal(Buffer.from(r.challenge,"base64url").length,32);
    assert.doesNotMatch(JSON.stringify(r),/"out"|"live"|nonceJournal/);
    assert.deepEqual(r.orders.map(o=>o.name),["miner","motherlode","prize","buyback"]);
    assert.deepEqual(r.orders[0].path,[net.usdc,net.hkt]);
    assert.deepEqual(r.orders[2].path,[net.usdc,ZeroAddress,net.quotron]);
    assert.deepEqual(r.orders[3].path,[net.usdc,net.hkt,context.deployment.gem]);
    assert.deepEqual(r.orders[3].pools,[HKT_POOL,context.deployment.market.poolId]);
    return response(envelope);
  })(context);
  assert.ok(Object.isFrozen(references) && Object.isFrozen(references.miner));
  assert.equal(references.buyback.out,40000000n);
  const result=reviewInkQuotes(context.snapshot,references,at);
  assert.ok(Object.values(result.decisions).every(d=>d.status==="review" && d.validUntil===at+29));
  assert.equal(result.executable,false);
  const divergent=await client(service({changeQuote:q=>q.outputs[3].out="1"}))(context);
  assert.equal(reviewInkQuotes(context.snapshot,divergent,at).decisions.GEM.status,"defer");
});

test("operator authorization and fixed HTTPS endpoint are required",()=>{
  for (const endpoint of ["http://example.org","https://a@b.example","https://a.example/#f","https://127.0.0.1",
    "https://[::1]","https://example.internal","https://localhost","https://example.org/?secret=1","https://example.org:81"]) {
    assert.throws(()=>createInkReferenceClient({...config,endpoint}));
  }
  for(const invalid of [{sourceId:""},{independenceReviewed:false},{independenceReviewed:"true"},{publicKey:"abc"},
    {publicKey:Buffer.alloc(44).toString("base64")},{independent:true}]) {
    assert.throws(()=>createInkReferenceClient({...config,...invalid}));
  }
});

test("forgery, unapproved signer, duplicate fields, replay and altered request details fail",async()=>{
  const context=setup();
  const alternate=generateKeyPairSync("ed25519").publicKey.export({format:"der",type:"spki"}).toString("base64");
  await assert.rejects(createInkReferenceClient({...config,publicKey:alternate},
    {now:()=>at,fetchImpl:service()})(context),/signature/);
  for(const changeEnvelope of [e=>e.quote.outputs[1].out="42",e=>e.quote.validUntil++,e=>e.signature="abc",e=>e.authenticated=true]) {
    await assert.rejects(client(service({changeEnvelope}))(context));
  }
  for(const changeRequest of [
    r=>r.chainId++,r=>r.block++,r=>r.hash=hash(1),r=>r.sourceId="test-b",r=>r.deployment.mine=address(9),
    r=>r.deployment.hashes.vault=hash(2),r=>r.deployment.market.poolId=hash(1),
    r=>r.orders[0].input="125000",r=>r.orders[2].path[1]=net.hkt,r=>r.orders[3].path[2]=net.quotron,
    r=>r.orders[2].pools.reverse(),r=>r.orders[0].name="motherlode"
  ]) await assert.rejects(client(service({changeRequest}))(context),/request/);
  let old;
  const fetchSame=url=>response(old??=fixture(url).envelope);
  const read=client(fetchSame);
  await read(context);
  await assert.rejects(read(context),/replayed/);
  await assert.rejects(client(fetchSame)(context),/replayed/);
  await assert.rejects(client(url=>{
    const json=JSON.stringify(fixture(url).envelope).replace('"outputs":','"outputs":[],"outputs":');
    return new Response(json,{headers:mime});
  })(context),/compact/);
});

test("strict amounts, timing, completeness and leg ordering apply even to valid signatures",async()=>{
  for(const changeQuote of [
    q=>q.observedAt=at+1,q=>q.observedAt=at-31,q=>q.validUntil=at+5,q=>q.validUntil=at+61,
    q=>q.outputs.reverse(),q=>q.outputs.pop(),q=>q.outputs[1].name="miner",q=>q.outputs[0].token=net.hkt,
    q=>q.outputs[0].out="0",q=>q.outputs[0].out="02",q=>q.outputs[0].out=1,q=>q.outputs[0].out=String(1n<<127n),
    q=>q.independent=true
  ]) await assert.rejects(client(service({changeQuote}))(setup()));
  let time=at;
  await assert.rejects(client(url=>{
    time+=21;
    return response(fixture(url).envelope);
  },()=>time)(setup()),/stale/);
});

test("missing or stale deployment context never triggers a request, later mutations fail",async()=>{
  let calls=0;
  const noFetch=client(()=>{calls++;throw Error("unexpected network");});
  for(const mutate of [
    s=>s.mode="example",s=>s.chainId=1,s=>s.timestamp=at-21,s=>s.timestamp=at+4,s=>s.hash=ZeroHash,
    s=>s.tokens.HKT=net.quotron,s=>s.tokens.QUOTRON=net.hkt,s=>s.mine=address(7),s=>s.keeper=address(8),
    (s,d)=>d.chainId=1,(s,d)=>d.hashes.mine=ZeroHash,(s,d)=>d.market=null,(s,d)=>d.vault=d.gem,
    s=>s.amounts.miner++,s=>s.amounts.newLeg=1n,s=>s.amounts.prize=1n<<127n
  ]) {
    const context=setup();
    mutate(context.snapshot,context.deployment);
    await assert.rejects(noFetch(context));
  }
  const idle=setup();
  for(const leg of Object.keys(idle.snapshot.amounts)) idle.snapshot.amounts[leg]=0n;
  assert.deepEqual(await noFetch(idle),{});
  assert.equal(calls,0);
  const mixed=setup();
  mixed.snapshot.amounts.buyback=0n;
  delete mixed.deployment.market;
  assert.deepEqual(Object.keys(await client(service())(mixed)),["miner","motherlode","prize"]);
  const context=setup();
  await assert.rejects(client(url=>{
    context.snapshot.block++;
    return response(fixture(url).envelope);
  })(context),/changed in flight/);
});

test("HTTPS errors, extra data, redirects and oversized bodies never yield a fallback price",async()=>{
  for(const fetchImpl of [
    ()=>{throw Error("timeout");},
    ()=>new Response("{}",{status:302,headers:mime}),
    ()=>new Response("{}",{status:500,headers:mime}),
    url=>new Response(JSON.stringify(fixture(url).envelope),{headers:{"content-type":"text/plain"}}),
    ()=>new Response("{",{headers:mime}),
    ()=>new Response("x".repeat(8193),{headers:mime}),
    ()=>new Response("{}",{headers:{...mime,"content-length":"8193"}})
  ]) await assert.rejects(client(fetchImpl)(setup()));
});
