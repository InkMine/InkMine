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
for (const entry of ["index.html", "styles.css", "app.js", "quicknet.mjs", "assets", "vendor", "abi"]) fs.cpSync(path.join(root, "frontend", entry), path.join(out, entry), { recursive: true });
if (env === "local") {
 fs.copyFileSync(path.join(root, "frontend/config.json"), path.join(out, "config.json"));
 const file = path.join(root, "frontend/deployments/local.json");
 if (fs.existsSync(file)) fs.copyFileSync(file, path.join(out, "deployments/local.json"));
} else {
 fs.writeFileSync(path.join(out,"config.json"), JSON.stringify({environment:env,deploymentFile:"./deployments/ink-sepolia.json",allowLocalMiner:false,chainId:763373,rpcUrl:"https://rpc-gel-sepolia.inkonchain.com",chainName:"Ink Sepolia",explorer:"https://explorer-sepolia.inkonchain.com",blockTimeSeconds:1}, null, 2));
 const deployed = path.join(root,"frontend/deployments/ink-sepolia.json");
 fs.copyFileSync(fs.existsSync(deployed) ? deployed : path.join(root,"frontend/deployments/ink-sepolia.template.json"),path.join(out,"deployments/ink-sepolia.json"));
}
console.log("Static frontend built:", out);
