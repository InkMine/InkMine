// Run from the repository root with Node 22+. Never print environment values or private RPC URLs.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ethers } from "ethers";
import { fetchProof } from "../frontend/quicknet.mjs";

if (fs.existsSync(".env")) process.loadEnvFile(".env");
const env = process.env;
const mode = process.argv[2];
const base = "frontend/deployments/ink-sepolia-v3";
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const rpc = env.INK_SEPOLIA_RPC_URL;
const key = env.INK_SEPOLIA_DEPLOYER_KEY;
const fail = message => { throw new Error(message); };
const requireThat = (ok, message) => { if (!ok) fail(message); };
let provider;
let step = "configuration";
function run(bin, args, extra = {}) {
  const result = spawnSync(bin, args, {env:{...env,...extra}, windowsHide:true, encoding:"utf8"});
  if (result.status !== 0) fail("Command failed at " + step + ". Check local tool paths, RPC and funding.");
  for (const line of result.stdout.split("\n")) {
    if (/^(Estimated total gas used|Estimated amount required|SIMULATION COMPLETE|ONCHAIN EXECUTION COMPLETE)/.test(line)) console.log(line);
  }
}
function wallet(value) {
  try { return new ethers.Wallet(value); } catch { fail("Invalid dedicated testnet key format."); }
}
async function verify(d) {
  step = "post-deployment validation";
  requireThat(d.chainId === 763373 && d.mock && d.environment === "ink-sepolia" && !d.allowLocalMiner, "Invalid deployment plan.");
  const m = new ethers.Contract(d.mine, read("frontend/abi/InkGridMine.json"), provider);
  const vault = new ethers.Contract(d.vault, ["function mine() view returns(address)", "function quotron() view returns(address)"], provider);
  const registry = new ethers.Contract(d.registry, ["function mines(uint256) view returns(address)", "function operator() view returns(address)"],provider);
  requireThat(await registry.mines(1) === ethers.getAddress(d.mine) && await m.owner() === ethers.getAddress(d.registry), "Season registry mismatch.");
  requireThat((await m.currentWindow())[0] > 0n, "Missing round clock.");
  const autoMiner = await m.autoMiner();
  const auto = new ethers.Contract(autoMiner, ["function mine() view returns(address)", "function usdc() view returns(address)"],provider);
  requireThat(await m.roundBlocks()===60n && await auto.mine()===ethers.getAddress(d.mine) &&
    await auto.usdc()===ethers.getAddress(d.usdc), "AutoMiner or clock mismatch.");
  const addr = await m.verifier();
  const v = new ethers.Contract(addr, ["function verify(bytes,uint64) view returns(bytes32)"], provider);
  const proof = await fetchProof(20791007);
  requireThat(await v.verify(proof,20791007) === ethers.sha256(proof), "Quicknet verification failed.");
  const same = (a,b) => ethers.getAddress(a) === ethers.getAddress(b);
  for (const [field,getter] of Object.entries({gameToken:"gameToken",usdc:"usdc",hkt:"hkt",quotron:"quotron",swap:"swapAdapter",vault:"prizeVault",keeper:"keeper",admin:"protocolFeeRecipient"})) {
    requireThat(same(await m[getter](), d[field]), "Mismatch in " + field);
  }
  requireThat(same(await vault.mine(),d.mine) && same(await vault.quotron(),d.quotron), "Vault wiring mismatch.");
  const swap = new ethers.Contract(d.swap, ["function tokensPerUsdc(address) view returns(uint256)"], provider);
  for (const asset of [d.gameToken,d.hkt,d.quotron]) {
    const token = new ethers.Contract(asset,["function balanceOf(address) view returns(uint256)"],provider);
    requireThat(await token.balanceOf(d.swap) > 0n && await swap.tokensPerUsdc(asset) > 0n, "Swap inventory or rate missing.");
  }
  requireThat(await m.rewardPool() + await m.gemReleased() === ethers.parseEther("900000"), "Check the mining reserve.");
  const usdc = new ethers.Contract(d.usdc, ["function decimals() view returns(uint8)"], provider);
  requireThat(await usdc.decimals() === 6n, "Wrong test currency.");
  const ready = {...d, autoMiner, ready:true, verifier:addr, randomness:"drand-quicknet"};
  fs.writeFileSync(base+".json", JSON.stringify(ready,null,2)+"\n");
  run(process.execPath,["scripts/build-static.mjs"],{INKMINE_ENV:"ink-sepolia",INKMINE_DIST:"dist-sepolia"});
  console.log("Verified test mine", d.mine, "and built dist-sepolia.");
}
async function main() {
  requireThat(["check","deploy","verify","keeper"].includes(mode),"Choose check, deploy, verify or keeper.");
  requireThat(rpc && /^https:\/\//.test(rpc), "Configure INK_SEPOLIA_RPC_URL in .env (HTTPS).");
  if (mode==="check" || mode==="deploy") requireThat(key, "Set INK_SEPOLIA_DEPLOYER_KEY locally.");
  step = "Ink Sepolia RPC";
  provider = new ethers.JsonRpcProvider(rpc,763373,{staticNetwork:true});
  requireThat(BigInt(await provider.send("eth_chainId", [])) === 763373n,"Refusing any chain except Ink Sepolia.");
  if (mode==="verify") return verify(read(base+".plan.json"));
  if (mode==="keeper") {
    const d = read(base+".json");
    const operator = env.KEEPER_KEY || key;
    requireThat(d.ready && d.mock && d.chainId===763373 && wallet(operator).address===ethers.getAddress(d.keeper),"Keeper or deployment mismatch.");
    env.KEEPER_KEY = operator;
    env.RPC_URL = rpc;
    env.DEPLOYMENT_FILE = path.resolve(base+".json");
    await provider.destroy();
    provider = undefined;
    step = "keeper startup";
    await import("./keeper.mjs");
    return;
  }
  const account = wallet(key);
  requireThat(!["0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf","0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"].includes(account.address),"Do not use local simulation accounts on public networks.");
  const keeper = env.KEEPER || (env.KEEPER_KEY ? wallet(env.KEEPER_KEY).address : account.address);
  const admin = env.ADMIN || account.address;
  requireThat(!env.KEEPER_KEY || wallet(env.KEEPER_KEY).address===ethers.getAddress(keeper),"KEEPER_KEY does not match KEEPER.");
  for (const address of new Set([account.address,ethers.getAddress(keeper)])) {
    const balance = await provider.getBalance(address);
    console.log("Ink Sepolia", address, ethers.formatEther(balance), "test ETH");
    requireThat(balance>0n, "Fund the test account before deployment.");
  }
  step = "Quicknet HTTP";
  await fetchProof(20791007);
  const bundled = "../validation-tools/node_modules/@foundry-rs/forge-win32-amd64/bin/forge.exe";
  const forge = env.FORGE_BIN || (fs.existsSync(bundled) ? bundled : "forge");
  const solc = env.SOLC_BIN || (fs.existsSync("../validation-tools/solc-0.8.28.exe") ? "../validation-tools/solc-0.8.28.exe" : "");
  const args = ["script","script/DeployInkSepoliaV3.s.sol:DeployInkSepoliaV3","--rpc-url","ink_sepolia"];
  if (solc) args.push("--use",solc);
  const settings = {PRIVATE_KEY:account.privateKey, KEEPER:keeper, ADMIN:admin, INK_SEPOLIA_DRY_RUN:"false"};
  requireThat(!fs.existsSync(base+".json") && !fs.existsSync("broadcast/DeployInkSepoliaV3.s.sol/763373/run-latest.json"),"Existing deployment or receipts detected. Inspect them before redeploying.");
  step = "Foundry fork simulation";
  run(forge,args,{...settings,INK_SEPOLIA_BROADCAST_APPROVED:"false"});
  const plan = read(base+".plan.json");
  requireThat(plan.ready===false && !plan.allowLocalMiner && plan.chainId===763373, "Plan is invalid.");
  console.log("Simulation passed. Planned mine", plan.mine);
  if (mode==="check") return;
  requireThat(env.INK_SEPOLIA_BROADCAST_APPROVED==="true","Set INK_SEPOLIA_BROADCAST_APPROVED=true locally for the approved testnet broadcast.");
  step = "Ink Sepolia broadcast";
  run(forge,[...args,"--broadcast","--slow"],settings);
  await verify(read(base+".plan.json"));
}
try { await main(); }
catch (err) {
  console.error("Stopped during", step, err?.stack?.includes("at fail ") ? err.message : "Check the configuration and connectivity.");
  if (step === "keeper startup") {
    const frame = String(err.stack || "").match(/keeper\.mjs:\d+:\d+/)?.[0];
    console.error("Keeper check:", /^[A-Z_]+$/.test(err.code) ? err.code : err.name, frame || "initialization");
  }
  process.exitCode=1;
} finally { await provider?.destroy(); }
