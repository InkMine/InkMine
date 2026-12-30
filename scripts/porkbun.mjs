// Build a branch containing public files at the root. Never stage the working tree.
import {execFileSync} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const branch = "porkbun-sepolia";
const out = path.join(root,"dist-sepolia");
const push = process.argv[2] === "--publish";
if (process.argv.length !== 3 || ![ "--preview", "--publish" ].includes(process.argv[2])) throw Error("Use --preview or --publish");
const run = (file, args, extra={}) => execFileSync(file,args,{cwd:root,encoding:"utf8",windowsHide:true,...extra}).trim();
const git = (...args) => run("git",args);
if (push) run(process.execPath,["scripts/sepolia.mjs","verify"],{stdio:["ignore","pipe","inherit"]});
run(process.execPath,["scripts/build-static.mjs"],{env:{...process.env, INKMINE_ENV:"ink-sepolia",INKMINE_DIST:"dist-sepolia"}});
const manifest = JSON.parse(fs.readFileSync(path.join(out,"deployments/ink-sepolia.json")));
if (manifest.chainId!==763373 || manifest.allowLocalMiner || !manifest.mock || (push && (!manifest.ready || manifest.version!==5 || !manifest.burnPool))) throw Error("Check Ink Sepolia deployment first.");
const assets = ["index.html","ledger.js","diagnostics.js","rates.css","stake.css","explore.css","v5.css","explore.js","wallet.js","fairness.js","assets/power.svg","apr.js","rates.js","assets/ink-avatar-purple.svg","assets/ink-logo-white.svg",
  "assets/ibmplexmono.woff2","assets/spacegrotesk.woff2",
  "assets/ibmplexmono-OFL.txt","assets/spacegrotesk-OFL.txt","styles.css","app.js","quicknet.js","config.json","deployments/legacy.json","deployments/ink-sepolia.json","abi/InkGridMine.json","assets/usdc.svg","vendor/ethers.umd.min.js",
  ...["eth-icon","favicon","gem-icon","hkt-icon","inkmine-icon","quotron-icon","usdc-icon"].map(s=>"assets/"+s+".png")];
assets.push("privy.js", "licenses.txt", "claim.js", "refine.js");
const items=assets.map(name=>{
  const file=path.join(out,name);
  if (!fs.lstatSync(file).isFile() || !fs.realpathSync(file).startsWith(fs.realpathSync(out)+path.sep)) throw Error("Invalid asset "+name);
  return {path:name,mode:"100644",type:"blob",sha:git("hash-object","-w","--no-filters",file)};
});
const treeAt = prefix => {
 const lines=[];
 const dirs=new Set();
 for (const entry of items.filter(e=>e.path.startsWith(prefix))) {
   const name=entry.path.slice(prefix.length);
   if(name.includes("/")) dirs.add(name.split("/")[0]);
   else lines.push("100644 blob "+entry.sha+"\t"+name);
 }
 for (const dir of dirs) lines.push("040000 tree "+treeAt(prefix+dir+"/")+"\t"+dir);
 return run("git",["mktree"],{input:lines.join("\n")+"\n"});
};
const tree=treeAt("");
if(!push) console.log(JSON.stringify({tree,items,ready:manifest.ready}));
else {
 const remote = "https://github.com/biskitslover/InkMine.git";
 git("fetch","--no-tags",remote,"refs/heads/"+branch);
 const head=git("rev-parse","FETCH_HEAD");
 if(git("rev-parse",head+"^{tree}") === tree) console.log("Porkbun branch already matches this build.");
 else {
   const sha=git("commit-tree",tree,"-p",head,"-m","Publish verified Ink Sepolia frontend for inkmine.ink");
   git("push",remote,sha+":refs/heads/"+branch);
   console.log("Updated",branch,sha);
 }
}
