#!/usr/bin/env node
/** Local/testnet keeper. Persist before sending; never log secrets or keys. */
import { ethers } from "ethers";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const deployment = JSON.parse(fs.readFileSync(process.env.DEPLOYMENT_FILE || path.join(root, "frontend/deployments/local.json"), "utf8"));
const chainId = Number(deployment.chainId);
if (![31337, 763373].includes(chainId)) throw new Error("Keeper only supports local and Ink Sepolia test deployments");
const provider = new ethers.JsonRpcProvider(process.env.RPC_URL || deployment.rpcUrl);
const actual = await provider.getNetwork();
if (actual.chainId !== BigInt(chainId)) throw new Error("RPC chain does not match deployment; refusing to sign");
const pk = process.env.KEEPER_KEY || (chainId === 31337 ? "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" : "");
if (!pk) throw new Error("Set KEEPER_KEY for testnet");
const rawWallet = new ethers.Wallet(pk, provider);
const wallet = new ethers.NonceManager(rawWallet);
const abi = JSON.parse(fs.readFileSync(path.join(root, "frontend/abi/InkGridMine.json"), "utf8"));
const mine = new ethers.Contract(deployment.mine, abi, wallet);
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
let saved = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, "utf8")) : {};
function persist() {
  fs.writeFileSync(stateFile + ".tmp", JSON.stringify(saved), { mode: 0o600 });
  fs.renameSync(stateFile + ".tmp", stateFile);
}
const commitmentOf = secret => ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["bytes32"], [secret]));
async function send(tx) { try { await (await tx).wait(); } catch (error) { wallet.reset(); throw error; } }
async function commit(kind) {
  saved[kind] = ethers.hexlify(ethers.randomBytes(32));
  persist(); // Durable before broadcast, including the crash-between-send-and-receipt case.
  await send(kind === "tile" ? mine.commit(commitmentOf(saved[kind])) : mine.commitJackpot(commitmentOf(saved[kind])));
}
let nextBuys = 0;
async function serviceBuys() {
  const allocating = await mine.hktAllocationPending();
  if (allocating) { await send(mine.executeBuys()); return; }
  if (Date.now() < nextBuys) return;
  const budgets = await Promise.all([mine.pendingHktUsdc(), mine.pendingMotherlodeHktUsdc(), mine.pendingQuotronUsdc(), mine.pendingBuybackUsdc()]);
  if (budgets.every(n => n === 0n)) return;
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
async function tick() {
  if ((await provider.getNetwork()).chainId !== BigInt(chainId)) throw new Error("RPC chain changed");
  if (await mine.settling() || await mine.refunding()) { await send(mine.processSettlement()); return; }
  const block = BigInt(await provider.getBlockNumber());
  const timeout = await mine.revealTimeout();
  const open = await mine.roundOpen();
  const tileCommit = await mine.tileCommitment();
  if (open) {
    const end = await mine.endBlock();
    if (block > end + timeout || block > end + 256n) await send(mine.voidRound());
    else if (block > end && saved.tile && commitmentOf(saved.tile) === tileCommit) await send(mine.reveal(saved.tile));
    // Missing/mismatched state waits for the public timeout refund, never guesses a secret.
  } else if (tileCommit === ethers.ZeroHash) await commit("tile");
  else if (!saved.tile || commitmentOf(saved.tile) !== tileCommit) await commit("tile");
  if (await mine.settling() || await mine.refunding()) return;
  if (await mine.jackpotDrawOpen()) {
    const draw = await mine.jackpotDrawBlock();
    if (block > draw + timeout) await send(mine.voidJackpotDraw());
    else if (block > draw && saved.jackpot && commitmentOf(saved.jackpot) === await mine.jackpotCommitment()) await send(mine.revealJackpot(saved.jackpot));
  } else {
    const current = await mine.jackpotCommitment();
    if (current === ethers.ZeroHash || !saved.jackpot || commitmentOf(saved.jackpot) !== current) await commit("jackpot");
  }
  await serviceBuys();
}
let stopped = false;
process.on("SIGINT", () => { stopped = true; });
process.on("SIGTERM", () => { stopped = true; });
console.log("InkMine keeper ready", chainId, deployment.mine);
while (!stopped) {
  try { await tick(); } catch (error) { console.error("Keeper operation deferred:", error.shortMessage || error.message); }
  if (!stopped) await delay(1000);
}
await provider.destroy();
