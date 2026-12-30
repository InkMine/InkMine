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

// One submission at a time. If a receipt wait fails, the transaction may
// already be mined. Reconcile it before doing more work from a fresh upkeep()
// snapshot. Never resend a queued transaction or route a nonce lookup elsewhere.
export function submissionGate(wallet, provider, clock = Date.now) {
  let pending, submitting = false;
  async function ready() {
    if (submitting) return false;
    if (!pending) return true;
    const {hash, nonce, since} = pending;
    const mined = (hash && await provider.getTransactionReceipt(hash)) ||
      (await wallet.signer.getNonce("latest")) > nonce;
    if (!mined) {
      // Allow the primary to propagate a timed-out broadcast. Do not free a
      // nonce that is still in use, even if one RPC returned a null receipt.
      if (clock()-since < 120000 || (hash && await provider.getTransaction(hash)) ||
          await wallet.signer.getNonce("pending") > nonce) return false;
    }
    pending = null;
    wallet.reset();
    return true;
  }
  async function send(submit) {
    if (pending || submitting) throw Error("Awaiting previous keeper transaction");
    submitting = true;
    let nonce;
    try {
      nonce = await wallet.getNonce("pending");
      const tx = await submit();
      pending = {hash:tx.hash, nonce:tx.nonce, since:clock()};
      if (!await tx.wait(1,30000)) throw Error("Missing keeper receipt");
      pending = null;
    } catch (error) {
      if (error.receipt) pending = null;
      // A failed estimate never broadcast anything. Only an uncertain
      // submission or a consumed nonce must hold up subsequent writes.
      else if (!pending && nonce != null && error.action !== "estimateGas" &&
          error.code !== "CALL_EXCEPTION" &&
          (["TIMEOUT","NETWORK_ERROR","SERVER_ERROR","NONCE_EXPIRED"].includes(error.code) ||
           /timed? ?out|already known|nonce (already|too low)|socket hang up/i.test(error.message))) {
        pending = {nonce, since:clock()};
      }
      if (!pending) wallet.reset();
      throw error;
    } finally {
      submitting = false;
    }
  }
  return {ready, send};
}

// Each budget is swapped in full or deferred by the mine. The two HKT buys
// share inventory, but either can succeed independently of the other.
export async function serviceBuys({mine, deployment, now, allocating, send, contract}) {
  if (allocating) {
    await send(() => mine.executeBuys());
    return true;
  }
  if (deployment.mock !== true) throw Error("Automatic quoting is only configured for mock deployments");
  if (!Number.isSafeInteger(now) || now <= 0) throw Error("Missing upkeep timestamp");
  const [address, hkt, mother, quotron, buyback] = await Promise.all([
    mine.swapAdapter(), mine.pendingHktUsdc(), mine.pendingMotherlodeHktUsdc(),
    mine.pendingQuotronUsdc(), mine.pendingBuybackUsdc()
  ]);
  const adapter = contract(address, [
    "function tokensPerUsdc(address) view returns(uint256)", "function failSwaps() view returns(bool)"
  ]);
  const budgets = [[deployment.hkt,[hkt,mother]], [deployment.quotron,[quotron]],
    [deployment.gameToken,[buyback]]].filter(([,amounts])=>amounts.some(amount=>amount>0n));
  if (!budgets.length) return false;
  const [disabled, checks] = await Promise.all([
    adapter.failSwaps(),
    Promise.allSettled(budgets.map(async ([token,amounts]) => {
      const asset = contract(token, ["function balanceOf(address) view returns(uint256)"]);
      const [rate,stock,validUntil,minimum] = await Promise.all([
        adapter.tokensPerUsdc(token), asset.balanceOf(address),
        mine.quoteValidUntil(token), mine.minOutputPerUsdc(token)
      ]);
      // Respect an existing live bound until its normal refresh window.
      const refresh = validUntil < now+60;
      const floor = refresh ? rate : minimum;
      const funded = amounts.some(amount => {
        const out = amount * rate / 1000000n;
        const minOut = amount * floor / 1000000n;
        return minOut > 0n && out >= minOut && out <= stock;
      });
      return funded && {token, rate, refresh};
    }))
  ]);
  if (disabled) return false;
  const funded = checks.filter(check=>check.status==="fulfilled" && check.value);
  if (!funded.length) {
    const failure = checks.find(check=>check.status==="rejected");
    if (failure) throw failure.reason;
    return false;
  }
  for (const {value:{token,rate,refresh}} of funded) {
    if (refresh) await send(() => mine.setSwapBounds(token,rate,now+1800));
  }
  await send(() => mine.executeBuys());
  return true;
}

export async function serviceAuto(auto, send) {
  if (!auto) return false;
  // V5 due() returns zero while paused. Existing settlement, draw and buy
  // work stays live throughout maintenance.
  const [id] = await auto.due();
  if (id === 0n) return false;
  await send(() => auto.run(id,3));
  console.log("AutoMiner batch confirmed in round",id.toString());
  return true;
}

export async function runKeeper() {
  const deployment = JSON.parse(fs.readFileSync(process.env.DEPLOYMENT_FILE || path.join(root, "frontend/deployments/local.json"), "utf8"));
  const chainId = Number(deployment.chainId);
  if (![31337, 763373].includes(chainId)) throw new Error("Keeper only supports local and Ink Sepolia test deployments");
  const splitRewards = chainId === 763373 && [4,5].includes(deployment.version);
  if (chainId === 763373 && !splitRewards) throw Error("Unsupported Ink Sepolia keeper version");
  if (splitRewards && (deployment.ready !== true || deployment.mock !== true || !deployment.registry ||
      !deployment.burnPool || !deployment.autoMiner || deployment.useBurnSink !== false)) throw Error("Unverified split-pool deployment");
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
  const {ready, send} = submissionGate(wallet, provider);
  const contract = (target, iface) => new ethers.Contract(target,iface,provider);
  let nextBuys = 0, buyDelay = 30000;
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

  async function followSeason(observed) {
    if (!registry) return;
    const latest = observed ?? await registry.season();
    if (!latest || latest < currentSeason) throw Error("Stale registry season");
    if (latest === currentSeason) return;
    const next = new ethers.Contract(await registry.mines(latest),abi,wallet);
    if ((await next.keeper()).toLowerCase() !== rawWallet.address.toLowerCase() ||
        ethers.getAddress(await next.owner()) !== ethers.getAddress(deployment.registry)) throw Error("Season mismatch");
    const [hkt,quotron,gameToken] = await Promise.all([next.hkt(),next.quotron(),next.gameToken()]);
    if (splitRewards) {
      // The mine funds BurnPool at settlement. The keeper never moves pool funds.
      const [address,usdc] = await Promise.all([next.burnPool(),next.usdc(),
        deployment.version === 5 ? next.paused() : null]);
      if (latest === 1n && (address !== ethers.getAddress(deployment.burnPool) ||
          next.target !== ethers.getAddress(deployment.mine))) throw Error("Launch registry mismatch");
      const pool = new ethers.Contract(address, [
        "function mine() view returns(address)", "function gameToken() view returns(address)",
        "function usdc() view returns(address)", "function useBurnSink() view returns(bool)"
      ],provider);
      const [source,gem,currency,sink] = await Promise.all([pool.mine(),pool.gameToken(),pool.usdc(),pool.useBurnSink()]);
      if (source !== next.target || gem !== gameToken || currency !== usdc || sink) throw Error("Season BurnPool mismatch");
    }
    await attachAuto(next);
    Object.assign(deployment,{hkt,quotron,gameToken});
    mine = next;
    nextBuys = 0;
    buyDelay = 30000;
    wallet.reset();
    currentSeason = latest;
    console.log("Following test season",latest.toString(),mine.target);
  }
  if (splitRewards) await followSeason();
  const timeout = Number(await mine.revealTimeout());
  async function resolve(number, now, prize) {
    const due = beaconTime(number);
    if (now < due) return false;
    if (now > due + timeout) {
      await send(() => prize ? mine.voidJackpotDraw() : mine.voidRound());
    } else {
      const proof = await fetchProof(number);
      await send(() => prize ? mine.resolveJackpot(proof) : mine.resolve(proof));
    }
    return true;
  }
  let stopped = false;
  process.on("SIGINT", () => { stopped = true; });
  process.on("SIGTERM", () => { stopped = true; });
  console.log("InkMine Quicknet relayer ready", chainId, mine.target);
  async function attempt(fn) {
    try { return await fn(); }
    catch (error) {
      failed = true;
      console.error("Operation deferred:", error.code || error.shortMessage || error.message);
    }
  }
  async function tick() {
    if (!await ready()) return 5000;
    const [season, upkeep] = await Promise.all([registry ? registry.season() : null, mine.upkeep()]);
    if (season != null && season !== currentSeason) {
      await followSeason(season);
      return 1000;
    }
    const [at, round, draw, processing, buys, allocating] = upkeep;
    const now = Number(at);
    if (!Number.isSafeInteger(now) || now <= 0) throw Error("Missing upkeep timestamp");
    // Independent work queues. A deferred proof must never prevent refunds, draws or swaps.
    if (processing) await attempt(() => send(() => mine.processSettlement()));
    const resolved = !processing && round && await attempt(() => resolve(round, now, false));
    // A successful settlement may have just opened a new window.
    const ran = await attempt(() => serviceAuto(auto,send));
    if (draw) await attempt(() => resolve(draw, now, true));
    // executeBuys reverts during settlement. Check newly created budgets on
    // the following pass even if an older, unfunded output was backing off.
    if (processing || resolved) {
      nextBuys = 0;
      buyDelay = 30000;
    } else if (allocating || (buys && Date.now() >= nextBuys)) {
      const serviced = await attempt(() => serviceBuys({mine,deployment,now,allocating,send,contract}));
      buyDelay = serviced === false ? Math.min(300000,buyDelay*2) : 30000;
      nextBuys = Date.now()+buyDelay;
    }
    if (processing || resolved || allocating || ran) return 1000;
    const next = Math.min(...[round, draw].filter(Boolean).map(beaconTime));
    return Math.min(10000, Math.max(2000, (next - now) * 1000));
  }
  let failed = false, backoff = 0;
  while (!stopped) {
    failed = false;
    let cooldown = 10000;
    await attempt(async () => { cooldown = await tick(); });
    backoff = failed ? Math.min(30000, backoff ? 2*backoff : 3000) : 0;
    if (!stopped) await delay(Math.max(cooldown,backoff));
  }
  await provider.destroy();
}

if (process.argv[1] && path.relative(fileURLToPath(import.meta.url),process.argv[1]) === "")
  await runKeeper();
