import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
function run(file,env={},timeoutMs=15000) {
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[file],{cwd:root,env:{...process.env,...env},windowsHide:true});
  let output=''; child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
  const timeout=setTimeout(()=>{child.kill();reject(new Error('Child timeout: '+output));},timeoutMs);
  child.on('error',reject);child.on('close',code=>{clearTimeout(timeout);resolve({code,output});});
 });
}
test('static builder rejects parent, root and arbitrary output paths before writing',async()=>{
 for(const value of ['..','/','C:\\','frontend','dist/../frontend','../sentinel']) {
  const result=await run('scripts/build-static.mjs',{INKMINE_DIST:value});
  assert.notEqual(result.code,0); assert.match(result.output,/INKMINE_DIST must be/);
 }
 assert.match(await fs.readFile(path.join(root,'frontend/index.html'),'utf8'),/InkMine/);
});
test('static builder rejects an unsupported environment',async()=>{
 const result=await run('scripts/build-static.mjs',{INKMINE_ENV:'mainnet'});
 assert.notEqual(result.code,0);assert.match(result.output,/Unsupported environment/);
});
test('keeper refuses unsupported chain before requesting a key or signing',async()=>{
 const dir=await fs.mkdtemp(path.join(root,'../runtime-test-'));
 try {
  const file=path.join(dir,'deployment.json');await fs.writeFile(file,JSON.stringify({chainId:57073}));
  const result=await run('scripts/keeper.mjs',{DEPLOYMENT_FILE:file,KEEPER_KEY:''});
  assert.notEqual(result.code,0);assert.match(result.output,/only supports local/);
 } finally {await fs.rm(dir,{recursive:true,force:true});}
});
test('keeper verifies actual RPC chain and sends no transaction on mismatch',async()=>{
 const methods=[];
 const server=http.createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;
  const parsed=JSON.parse(body);const response=call=>{methods.push(call.method);return {jsonrpc:'2.0',id:call.id,result:'0xdef1'};};
  res.setHeader('content-type','application/json');res.end(JSON.stringify(Array.isArray(parsed)?parsed.map(response):response(parsed)));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const dir=await fs.mkdtemp(path.join(root,'../runtime-test-'));
 try {
  const file=path.join(dir,'deployment.json');await fs.writeFile(file,JSON.stringify({chainId:31337,rpcUrl:'http://127.0.0.1:'+server.address().port}));
  const result=await run('scripts/keeper.mjs',{DEPLOYMENT_FILE:file,KEEPER_KEY:''});
  assert.notEqual(result.code,0);assert.match(result.output,/RPC chain does not match/);
  assert.ok(methods.includes('eth_chainId'));assert.ok(methods.every(m=>m==='eth_chainId'));
 } finally {await fs.rm(dir,{recursive:true,force:true});await new Promise(resolve=>server.close(resolve));}
});

test('Quicknet retries only the pinned round, even when a mirror serves a different valid-looking round',async()=>{
 const {fetchProof,beaconTime}=await import('../frontend/quicknet.mjs');
 const urls=[];
 const hex='ab'.repeat(48);
 const proof=await fetchProof(42,async url=>{
   urls.push(url);
   return {ok:true,json:async()=>({round:urls.length===1?43:42,signature:hex})};
 });
 assert.equal(proof,'0x'+hex);
 assert.equal(urls.length,2);
 assert.ok(urls.every(url=>url.endsWith('/rounds/42')));
 assert.equal(beaconTime(42),1692803367+41*3);
 await assert.rejects(fetchProof(42,async()=>({ok:true,json:async()=>({round:42,signature:'bad'})})),/Waiting/);
});
test('Sepolia helper refuses an unrecognized mode without sending transactions',async()=>{
 const result=await run('scripts/sepolia.mjs');
 assert.notEqual(result.code,0);
 assert.match(result.output,/Choose check/);
});

test('public site excludes local signing fixtures and uses a static-host compatible Quicknet module',async()=>{
 // This case bundles Privy and gathers third-party notices on a cold filesystem.
 const result=await run('scripts/build-static.mjs',{INKMINE_ENV:'ink-sepolia',INKMINE_DIST:'dist-sepolia'},60000);
 assert.equal(result.code,0);
 const dir=path.join(root,'dist-sepolia');
 const files=await fs.readdir(dir,{recursive:true});
 assert(!files.some(name=>/\.env|\.mjs|local\.json|\.plan\.|\.gitkeep/.test(name)));
 const app=await fs.readFile(path.join(dir,'app.js'),'utf8');
 assert.match(app,/from "\.\/quicknet\.js"/);
 for (const file of ['apr.js','rates.js','rates.css','diagnostics.js']) assert(files.includes(file));
 assert(app.includes('from "./apr.js"') && app.includes('from "./rates.js"'));
 assert(!app.includes('burnStake(') && !app.includes('totalStakeWeight('));
 assert.doesNotMatch(app,/0x[0-9a-f]{64}/i);
 const config=JSON.parse(await fs.readFile(path.join(dir,'config.json')));
 const manifest=JSON.parse(await fs.readFile(path.join(dir,config.deploymentFile)));
 assert.equal(config.chainId,763373);
 assert.equal(manifest.allowLocalMiner,false);
 assert.equal(manifest.rpcUrl,'https://rpc-gel-sepolia.inkonchain.com');
 assert.equal(manifest.mock,true);
 if (manifest.ready) {
   assert.equal(manifest.version,5);
   assert.equal(manifest.useBurnSink,false);
   assert.match(manifest.burnPool,/^0x[0-9a-f]{40}$/i);
   assert(manifest.startedAt>0 && manifest.deployedAtBlock>0);
 }
});
