#!/usr/bin/env node
/** Local/testnet keeper. Public Quicknet relayer and test-only swap operator. */
import { beaconTime, fetchProof } from "../frontend/quicknet.mjs";
import { ethers } from "ethers";
import fs from "node:fs";
import path from "node:path";
import { sepoliaProvider } from "./testnet-rpc.mjs";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const deployment = JSON.parse(fs.readFileSync(process.env.DEPLOYMENT_FILE || path.join(root, "frontend/deployments/local.json"), "utf8"));
const chainId = Number(deployment.chainId);
if (![31337, 763373].includes(chainId)) throw new Error("Keeper only supports local and Ink Sepolia test deployments");
const splitRewards = chainId === 763373 && deployment.version === 4;
if (splitRewards && (deployment.ready !== true || deployment.mock !== true || !deployment.registry ||
    !deployment.burnPool || deployment.useBurnSink !== false)) throw Error("Unverified V4 deployment");
const url = process.env.RPC_URL || deployment.rpcUrl;
const provider = chainId === 763373
  ? sepoliaProvider(url, JSON.parse(fs.readFileSync(path.join(root,"config/networks.json"),"utf8")).inkSepolia)
  : new ethers.JsonRpcProvider(url);
const actual = await provider.getNetwork();
if (actual.chainId !== BigInt(chainId)) throw new Error("RPC chain does not match deployment; refusing to sign");
const pk = process.env.KEEPER_KEY || (chainId === 31337 ? "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" : "");
if (!pk) throw new Error("Set KEEPER_KEY for testnet");
const rawWallet = new ethers.Wallet(pk, provider);
const wallet = new ethers.NonceManager(rawWallet);
const abi = JSON.parse(fs.readFileSync(path.join(root, "frontend/abi/InkGridMine.json"), "utf8"));
let mine = new ethers.Contract(deployment.mine, abi, wallet);
if ((await mine.keeper()).toLowerCase() !== rawWallet.address.toLowerCase()) throw new Error("Wallet is not this mine's keeper");
const stateDir = path.resolve(process.env.KEEPER_STATE_DIR || path.join(root, ".keeper"));
fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
const stateFile = path.join(stateDir, chainId + "-" + deployment.mine.toLowerCase() + ".json");
const lockFile = stateFile + ".lock";
try {
  const fd = fs.openSync(lockFile, "wx", 0o600); fs.writeFileSync(fd, String(process.pid)); fs.closeSync(fd);
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  const pid = Number(fs.readFileSync(lockFile, "utf8"));
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error("Invalid keeper lock; inspect it before restarting");
  let running = true;
  try { process.kill(pid, 0); } catch (error) { if (error.code === "ESRCH") running = false; else throw error; }
  if (running) throw new Error("A keeper already holds this deployment lock");
  fs.unlinkSync(lockFile);
  const fd = fs.openSync(lockFile, "wx", 0o600); fs.writeFileSync(fd, String(process.pid)); fs.closeSync(fd);
}
process.on("exit", () => { try { fs.unlinkSync(lockFile); } catch {} });
async function send(tx) { try { await (await tx).wait(); } catch (error) { wallet.reset(); throw error; } }
let nextBuys = 0;
async function serviceBuys(allocating) {
  if (allocating) { await send(mine.executeBuys()); return; }
  if (Date.now() < nextBuys) return;
  nextBuys = Date.now() + 30000;
  // Only explicitly marked mock deployments can obtain their bounds from fixed mock rates.
  // Real adapters need independent quotes/oracles and a separate reviewed deployment path.
  if (deployment.mock !== true) throw new Error("Automatic quoting is only configured for mock deployments");
  const adapter = new ethers.Contract(await mine.swapAdapter(), ["function tokensPerUsdc(address) view returns(uint256)"], provider);
  const now = (await provider.getBlock("latest")).timestamp;
  for (const token of [deployment.hkt, deployment.quotron, deployment.gameToken]) {
    if (Number(await mine.quoteValidUntil(token)) < now + 60) {
      const rate = await adapter.tokensPerUsdc(token);
      if (rate === 0n) throw new Error("Missing mock output rate");
      await send(mine.setSwapBounds(token, rate, now + 1800));
    }
  }
  await send(mine.executeBuys());
}
const registry = deployment.registry && new ethers.Contract(deployment.registry,
  ["function season() view returns(uint256)", "function mines(uint256) view returns(address)"], provider);
let currentSeason = 0n;
let auto;
async function attachAuto(target) {
  if (chainId !== 31337 && !deployment.autoMiner) return; // Archived registries
  const candidate = new ethers.Contract(await target.autoMiner(), [
    "function mine() view returns(address)", "function due() view returns(uint256,uint256)",
    "function run(uint256,uint256)"
  ],wallet);
  if (await candidate.mine() !== ethers.getAddress(target.target)) throw Error("AutoMiner mine mismatch");
  auto = candidate;
}
if (!registry) await attachAuto(mine);

async function serviceAuto() {
  if (!auto) return false;
  const [id] = await auto.due();
  if (id === 0n) return false;
  await send(auto.run(id,3));
  console.log("AutoMiner batch confirmed in round",id.toString());
  return true;
}
async function followSeason() {
  if (!registry) return;
  const latest = await registry.season();
  if (latest === currentSeason) return;
  const next = new ethers.Contract(await registry.mines(latest),abi,wallet);
  if ((await next.keeper()).toLowerCase() !== rawWallet.address.toLowerCase() ||
      ethers.getAddress(await next.owner()) !== ethers.getAddress(deployment.registry)) throw Error("Season mismatch");
  const [hkt,quotron,gameToken] = await Promise.all([next.hkt(),next.quotron(),next.gameToken()]);
  if (splitRewards) {
    // The mine funds BurnPool at settlement. The keeper never moves pool funds.
    const [address,usdc] = await Promise.all([next.burnPool(),next.usdc()]);
    if (latest === 1n && (address !== ethers.getAddress(deployment.burnPool) ||
        next.target !== ethers.getAddress(deployment.mine))) throw Error("V4 launch registry mismatch");
    const pool = new ethers.Contract(address, [
      "function mine() view returns(address)", "function gameToken() view returns(address)",
      "function usdc() view returns(address)", "function useBurnSink() view returns(bool)"
    ],provider);
    const [source,gem,currency,sink] = await Promise.all([pool.mine(),pool.gameToken(),pool.usdc(),pool.useBurnSink()]);
    if (source !== next.target || gem !== gameToken || currency !== usdc || sink) throw Error("V4 season BurnPool mismatch");
  }
  await attachAuto(next);
  Object.assign(deployment,{hkt,quotron,gameToken});
  mine = next;
  nextBuys = 0;
  wallet.reset();
  currentSeason = latest;
  console.log("Following test season",latest.toString(),mine.target);
}
if (splitRewards) await followSeason();
const timeout = Number(await mine.revealTimeout());
async function resolve(number, now, prize) {
  const due = beaconTime(number);
  if (now < due) return;
  if (now > due + timeout) {
    await send(prize ? mine.voidJackpotDraw() : mine.voidRound());
    return;
  }
  const proof = await fetchProof(number);
  await send(prize ? mine.resolveJackpot(proof) : mine.resolve(proof));
}
let stopped = false;
process.on("SIGINT", () => { stopped = true; });
process.on("SIGTERM", () => { stopped = true; });
console.log("InkMine Quicknet relayer ready", chainId, mine.target);
async function attempt(fn) {
  try { await fn(); }
  catch (error) { console.error("Operation deferred:", error.shortMessage || error.message); }
}
async function tick() {
  await followSeason();
  const [at, round, draw, processing, buys, allocating] = await mine.upkeep();
  const now = Number(at);
  // Independent work queues. A deferred proof must never prevent refunds, draws or swaps.
  if (processing) await attempt(() => send(mine.processSettlement()));
  else if (round) await attempt(() => resolve(round, now, false));
  // A successful settlement may have just opened a new window.
  let ran = false;
  await attempt(async () => { ran = await serviceAuto(); });
  if (draw) await attempt(() => resolve(draw, now, true));
  if (allocating || buys) await attempt(() => serviceBuys(allocating));
  if (processing || allocating || ran) return 1000;
  const next = Math.min(...[round, draw].filter(Boolean).map(beaconTime));
  return Math.min(10000, Math.max(2000, (next - now) * 1000));
}
while (!stopped) {
  let cooldown = 10000;
  await attempt(async () => { cooldown = await tick(); });
  if (!stopped) await delay(cooldown);
}
await provider.destroy();
