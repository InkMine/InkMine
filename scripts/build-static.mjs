import {stageMetadata} from "./gem-review.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = process.env.INKMINE_ENV || "local";
if (!["local", "ink-sepolia"].includes(env)) throw new Error("Unsupported environment");
const name = process.env.INKMINE_DIST || (env === "local" ? "dist" : "dist-sepolia");
// Explicit allowlist; do not resolve arbitrary user input into recursive deletion.
if (!["dist", "dist-sepolia"].includes(name)) throw new Error("INKMINE_DIST must be dist or dist-sepolia");
const out = path.join(root, name);
if (fs.existsSync(out) && fs.lstatSync(out).isSymbolicLink()) throw new Error("Output must not be a symlink");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "deployments"), { recursive: true });
for (const entry of ["index.html", "styles.css", "app.js", "quicknet.mjs", "ledger.mjs", "diagnostics.mjs", "apr.mjs", "rates.mjs", "rates.css", "stake.css", "explore.css", "v5.css", "explore.mjs", "wallet.mjs", "fairness.mjs", "claim.mjs", "refine.mjs", "assets", "vendor", "abi"]) fs.cpSync(path.join(root, "frontend", entry), path.join(out, entry), { recursive: true });
stageMetadata(path.join(out,"assets"));
if (env === "local") {
 fs.copyFileSync(path.join(root,"frontend/anvil-local.mjs"),path.join(out,"anvil-local.mjs"));
 fs.copyFileSync(path.join(root, "frontend/config.json"), path.join(out, "config.json"));
 const file = path.join(root, "frontend/deployments/local.json");
 if (fs.existsSync(file)) fs.copyFileSync(file, path.join(out, "deployments/local.json"));
} else {
 fs.writeFileSync(path.join(out,"config.json"), JSON.stringify({environment:env,deploymentFile:"./deployments/ink-sepolia.json",allowLocalMiner:false,chainId:763373,rpcUrl:"https://rpc-gel-sepolia.inkonchain.com",chainName:"Ink Sepolia",explorer:"https://explorer-sepolia.inkonchain.com",blockTimeSeconds:1}, null, 2));
 const deployed = path.join(root,"frontend/deployments/ink-sepolia-v5.json");
 fs.copyFileSync(path.join(root,"frontend/deployments/legacy.json"),path.join(out,"deployments/legacy.json"));
 const template = JSON.parse(fs.readFileSync(path.join(root,"frontend/deployments/ink-sepolia.template.json")));
 const manifest = JSON.parse(JSON.stringify(template));
 if (fs.existsSync(deployed)) {
   const d = JSON.parse(fs.readFileSync(deployed));
   if (d.chainId !== 763373 || d.environment !== env || d.mock !== true || d.allowLocalMiner !== false ||
       d.version !== 5 || d.useBurnSink !== false || ![d.startedAt,d.deployedAtBlock].every(n=>Number.isSafeInteger(n) && n>0) ||
       d.randomness !== "drand-quicknet" || d.ready !== true) throw Error("Unverified Sepolia manifest");
   for (const field of ["registry","burnPool","autoMiner","gameToken","mine","usdc","hkt","quotron","vault","swap","admin","keeper","verifier"]) {
     if (!/^0x[0-9a-f]{40}$/i.test(d[field]) || /^0x0{40}$/i.test(d[field])) throw Error("Invalid "+field);
     manifest[field] = d[field];
   }
   for (const field of ["version","startedAt","deployedAtBlock","useBurnSink"]) manifest[field] = d[field];
   manifest.ready = true;
   manifest.randomness = d.randomness;
 }
 fs.writeFileSync(path.join(out,"deployments/ink-sepolia.json"),JSON.stringify(manifest,null,2)+"\n");
 // Some static hosts serve .mjs as binary. Use a normal JS module for browsers.
 const app = path.join(out,"app.js");
 let browser = fs.readFileSync(app,"utf8");
 for (const module of ["quicknet","ledger","diagnostics","apr","rates","explore","wallet","fairness","claim","refine"]) {
   fs.renameSync(path.join(out,module+".mjs"),path.join(out,module+".js"));
   browser = browser.replace('"./'+module+'.mjs"','"./'+module+'.js"');
 }
 const {buildEmailWallet}=await import("../web-auth/build.mjs");
 await buildEmailWallet(path.join(out, "privy.js"));
 const index = path.join(out,"index.html");
 const html = fs.readFileSync(index,"utf8");
 if (!html.includes('id="emailNotices" hidden') || !html.includes('href="./licenses.txt"'))
   throw Error("Missing email wallet license link");
 fs.writeFileSync(index,html.replace('id="emailNotices" hidden','id="emailNotices"'));
 browser=browser.replace('"./wallet.js"','"./wallet.js?v=8"');
 if (/0x[0-9a-f]{64}/i.test(browser)) throw Error("Unexpected embedded key in the browser build");
 fs.writeFileSync(app,browser);
 fs.rmSync(path.join(out,"abi/.gitkeep"),{force:true});
}
console.log("Static frontend built:", out);
