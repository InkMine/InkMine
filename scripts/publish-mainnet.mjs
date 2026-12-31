// Pin the existing Porkbun branch. Publish only the reviewed static mainnet build.
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync,lstatSync,readdirSync,realpathSync} from "node:fs";
import {join,resolve,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {isDeepStrictEqual} from "node:util";
import {setDefaultResultOrder} from "node:dns";
import {mainnetHtml,verifiedSite} from "./build-mainnet.mjs";
import {productionRead} from "../ops/keeper/production/transport.mjs";
setDefaultResultOrder("ipv4first");
const root=fileURLToPath(new URL("../",import.meta.url));
const dest=resolve(root,"../../outputs/InkMine-Mainnet");
const remote="https://github.com/InkMine/InkMine.git",ref="refs/heads/porkbun-sepolia";
const check=(ok,m)=>{if(!ok)throw Error(m);};
const sha=body=>createHash("sha256").update(body).digest("hex");
const read=p=>readFileSync(join(dest,p),"utf8");
const git=(args,input)=>execFileSync("git",args,{input,encoding:"utf8",cwd:root,windowsHide:true,
  env:{...process.env,GIT_TERMINAL_PROMPT:"0"}}).trim();
const [mode,stage,parent,review]=process.argv.slice(2);
check(["--preview","--publish","--verify"].includes(mode)&&/^mainnet-site-[A-Za-z0-9]{6}$/.test(stage)&&
  /^[a-f0-9]{40}$/.test(parent)&& (mode!=="--publish"||/^[a-f0-9]{40}$/.test(review)),"Expected action, stage folder name, base commit and reviewed tree for publish");
const folder=join(root,"out",stage);
check(lstatSync(folder).isDirectory()&&realpathSync(folder)===join(realpathSync(root),"out",stage),"Unsafe stage");
const files=["index.html","ink-privy.js","licenses.txt","styles.css","rates.css","stake.css","explore.css","v5.css","vendor/ethers.umd.min.js",
  ...["gem-metadata.json","eth-icon.png","favicon.png","gem-icon.png","hkt-icon.png","ibmplexmono-OFL.txt","ibmplexmono.woff2",
    "ink-avatar-purple.svg","ink-logo-white.svg","inkmine-icon.png","power.svg","quotron-icon.png",
    "spacegrotesk-OFL.txt","spacegrotesk.woff2","usdc-icon.png","usdc.svg"].map(n=>"assets/"+n)];
const entries=readdirSync(folder,{recursive:true,withFileTypes:true});
const names=entries.map(e=>{
  const p=join(e.parentPath??e.path,e.name);
  const name=p.slice(folder.length+1).split(sep).join("/");
  check(realpathSync(p)===p&&(e.isFile()||e.isDirectory()&&["assets","vendor"].includes(name)),"Unsafe file");
  return name;
});
const script=names.find(f=>/^ink-[a-f0-9]{16}\.js$/.test(f));
check(!!script,"Missing production app");
files.push(script);
check(isDeepStrictEqual([...files,"assets","vendor"].sort(),names.sort()),"Unexpected public assets");
const items=files.sort().map(p=>{
 const file=join(folder,p),body=readFileSync(file);
 check(body.length>0&&body.length<16*1024*1024,"File size");
 return {path:p,sha256:sha(body),oid:git(["hash-object","-w","--stdin"],body)};
});
const text=p=>readFileSync(join(folder,p),"utf8");
const deployment=JSON.parse(read("deployment.json"));
const app=text(script);
check(text("index.html")===mainnetHtml(script)&&script==="ink-"+sha(app).slice(0,16)+".js"&&
  [deployment.mine,deployment.gem,deployment.autoMiner,deployment.hashes.mine,deployment.market.poolId,"57073","ink-privy.js"].every(s=>app.includes(s))&&
  !/sepolia|763373|\/\/(?:localhost|127\.0\.0\.1|\[::1\])|connectLocal|PRIVATE_KEY|resetSeason/i.test(app),"Unexpected app");
for(let i=1;i<=7;i++){
  const receipt=JSON.parse(read(i+"-verified.json"));
  check(receipt.index===i-1&&receipt.hash===JSON.parse(read(i+"-tx.json")).hash&&
    (i!==7||isDeepStrictEqual(receipt.deployment,deployment)),"Missing verified deployment");
}
function makeTree(prefix){
 const lines=[],directories=new Set();
 for(const item of items.filter(i=>i.path.startsWith(prefix))){
   const name=item.path.slice(prefix.length);
   if(name.includes("/"))directories.add(name.split("/")[0]);
   else lines.push("100644 blob "+item.oid+"\t"+name);
 }
 for(const d of directories)lines.push("040000 tree "+makeTree(prefix+d+"/")+"\t"+d);
 return git(["mktree"],lines.join("\n")+"\n");
}
const tree=makeTree("");
const log=join(dest,"site-"+tree+".json");
if(mode==="--verify"){
  const report=JSON.parse(readFileSync(log,"utf8"));
  check(report.commit&&report.tree===tree&&isDeepStrictEqual(report.items,items),"Missing release record");
  const failed=[];
  for(let i=0;i<items.length;i+=4)await Promise.all(items.slice(i,i+4).map(async item=>{
    const p=item.path==="index.html"?"":item.path;
    try{
      const response=await fetch("https://inkmine.ink/"+p,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(30000)});
      if(response.status!==200||sha(Buffer.from(await response.arrayBuffer()))!==item.sha256)failed.push(item.path);
    }catch{failed.push(item.path);}
  }));
  console.log(JSON.stringify({commit:report.commit,tree,checked:items.length,failed}));
  if(failed.length)process.exitCode=1;
}else{
 const head=git(["ls-remote","--heads",remote,ref]).split(/\s+/)[0];
 check(head===parent,"Hosting branch changed since review");
 const current=await verifiedSite(deployment,{read:productionRead});
 const report={ref,parent,tree,stage,script,chainId:current.chainId,block:current.verifiedAt,paused:current.pausedAtVerification,items};
 if(mode==="--preview")writeFileSync(log,JSON.stringify(report,null,2)+"\n");
 else{
   const preview=JSON.parse(readFileSync(log,"utf8"));
   check(tree===review&&preview.parent===parent&&preview.stage===stage&&preview.paused===report.paused&&
     isDeepStrictEqual(preview.items,items),"Release differs from review");
   git(["cat-file","-e",parent+"^{commit}"]);
   report.commit=git(["-c","user.name=InkMine Dev","-c","user.email=161802589+biskitslover@users.noreply.github.com",
     "commit-tree",tree,"-p",parent,"-m","Publish verified InkMine mainnet app on Ink 57073"]);
   writeFileSync(log,JSON.stringify(report,null,2)+"\n");
   git(["push",remote,report.commit+":"+ref]);
   check(git(["ls-remote","--heads",remote,ref]).split(/\s+/)[0]===report.commit,"Check remote release");
 }
 console.log(JSON.stringify({...report,items:items.length}));
}
