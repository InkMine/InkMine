const ANVIL_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const LOCAL_CHAIN_ID = 31337n;
const INK_SEPOLIA_CHAIN_ID = 763373n;
const INK_MAINNET_CHAIN_ID = 57073n;
const USDC_DECIMALS = 6;
const USDC_ABI = [
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
  "function decimals() view returns (uint8)",
];
const GEM_ABI = USDC_ABI;
const stakeAmtInput = document.getElementById("stakeAmt");
const selected = new Set();

const honey = document.getElementById("honey");
const amtInput = document.getElementById("amt");
const selection = document.getElementById("selection");
const countEl = document.getElementById("count");
const toastEl = document.getElementById("toast");

let chain = null;
let state = null;
let busy = false;
let toastTimer = 0;
let refreshInFlight = false;
let connectionVersion = 0;

function $(id) {
  return document.getElementById(id);
}

function toast(msg) {
  toastEl.hidden = false;
  toastEl.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 4000);
}

function fmt(n, digits = 4) {
  const x = Number(n);
  if (!Number.isFinite(x)) return "0";
  if (x === 0) return "0";
  return x.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function shortAddr(addr) {
  if (!addr) return "Connect";
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function hexSize() {
  const styles = getComputedStyle(document.documentElement);
  return {
    w: parseFloat(styles.getPropertyValue("--hex-w")) || 118,
    h: parseFloat(styles.getPropertyValue("--hex-h")) || 136,
  };
}

function layout() {
  const preferred = hexSize();
  const available = Math.max(200, honey.parentElement.clientWidth - 24);
  const w = Math.min(preferred.w, available / 5.5 - 4);
  const h = w * 1.1547;
  honey.style.setProperty("--hex-w", w + "px");
  honey.style.setProperty("--hex-h", h + "px");
  const stepX = w + 4;
  const stepY = h * 0.75 + 4;
  honey.style.width = `${stepX * 5 + stepX / 2}px`;
  honey.style.height = `${stepY * 4 + h}px`;
  [...honey.querySelectorAll(".hex")].forEach((el, i) => {
    const row = Math.floor(i / 5);
    const col = i % 5;
    el.style.left = `${col * stepX + (row % 2 === 1 ? stepX / 2 : 0)}px`;
    el.style.top = `${row * stepY}px`;
  });
}

function amount() {
  const n = Number(amtInput.value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function updateSelection() {
  const n = selected.size;
  const total = n * amount();
  countEl.textContent = String(n);
  selection.textContent = `Selected ${n} tile${n === 1 ? "" : "s"} · ${total ? fmt(total, 4) : "0"} USDC`;
}

function renderBoard() {
  const tiles = state?.tiles || Array(25).fill(0);
  const miners = state?.miners || Array(25).fill(0);
  const mine = state?.mine || Array(25).fill(0);
  const winning = state?.winningIndex ?? -1;
  const focusedTile = honey.contains(document.activeElement) ? [...honey.children].indexOf(document.activeElement) : -1;
  honey.innerHTML = "";
  for (let i = 0; i < 25; i++) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "hex";
    if (selected.has(i)) b.classList.add("sel");
    if (mine[i] > 0) b.classList.add("mine");
    if (winning === i) b.classList.add("win");
    const label = String(i + 1).padStart(2, "0");
    const count = Number(miners[i] || 0);
    b.setAttribute("aria-pressed", selected.has(i) ? "true" : "false");
    b.setAttribute("aria-label", `Tile ${label}, ${fmt(tiles[i] || 0, 3)} USDC, ${count} miners${winning === i ? ", winner" : ""}`);
    b.innerHTML = `<span class="skin"></span><span class="n">#${label}</span><span class="amt">${fmt(tiles[i] || 0, 3)}</span><span class="ppl">${count} miner${count === 1 ? "" : "s"}</span>`;
    b.addEventListener("click", () => {
      if (selected.has(i)) selected.delete(i);
      else selected.add(i);
      render();
    });
    honey.appendChild(b);
  }
  layout();
  updateSelection();
  if (focusedTile >= 0) honey.children[focusedTile]?.focus({ preventScroll: true });
}

function render() {
  $("connectBtn").disabled = busy;
  renderBoard();
  if (!state) {
    $("deploy").disabled = true;
    $("claim").disabled = true;
    $("claim").textContent = "Nothing to claim";
    $("stakeBtn").disabled = true;
    $("unstakeBtn").disabled = true;
    $("claimYield").disabled = true;
    return;
  }
  $("modeBadge").textContent = state.mode;
  $("accountLine").textContent = shortAddr(state.account);
  $("roundLabel").textContent = `Round ${state.roundId}`;
  $("timer").textContent = state.timer;
  $("roundStatus").textContent = state.status;
  $("motherlode").innerHTML = `${fmt(state.motherlode, 4)} <small>GEM</small>`;
  $("motherlodeHkt").innerHTML = `${fmt(state.motherlodeHkt, 4)} <small>HKT</small>`;
  $("motherlodeHit").textContent = state.motherlodeHit;
  $("jackpotBal").textContent = fmt(state.jackpotBal, 4);
  const pct = Math.min(100, Number(state.jackpotBal) * 100);
  $("jackpotFill").style.width = `${pct}%`;
  $("jackpotPct").textContent = `${Math.round(pct)}%`;
  $("usdcClaim").textContent = fmt(state.usdcClaim);
  $("unrefined").textContent = fmt(state.unrefined);
  $("hktClaim").textContent = fmt(state.hktClaim);
  $("gemBal").textContent = fmt(state.gemBal);
  $("stakedBal").textContent = fmt(state.stakedBal);
  $("stakeYield").textContent = `${fmt(state.stakeYield)} USDC`;
  $("deploy").disabled = busy || !chain || state.canDeploy === false || !selected.size || !amount();
  $("deploy").textContent = busy ? "Confirming…" : "Deploy USDC";
  const claimable = Number(state.usdcClaim) > 0 || Number(state.unrefined) > 0 || Number(state.hktClaim) > 0;
  $("claim").disabled = busy || !chain || !claimable;
  $("claim").textContent = claimable ? "Claim" : "Nothing to claim";
  $("stakeBtn").disabled = busy || !chain;
  $("unstakeBtn").disabled = busy || !chain || Number(state.stakedBal) <= 0;
  $("claimYield").disabled = busy || !chain || Number(state.stakeYield) <= 0;
}

async function loadDeployment() {
  const runtime = await loadRuntimeConfig();
  const file = runtime.deploymentFile || "./deployments/local.json";
  try {
    const res = await fetch(file, { cache: "no-store" });
    if (!res.ok) return { ...runtime, ready: false };
    const deployment = await res.json();
    return {
      ...runtime,
      ...deployment,
      rpcUrl: deployment.rpcUrl || runtime.rpcUrl,
      chainId: Number(deployment.chainId || runtime.chainId),
      allowLocalMiner: Boolean(
        deployment.allowLocalMiner ?? runtime.allowLocalMiner ?? Number(deployment.chainId || runtime.chainId) === 31337
      ),
    };
  } catch {
    return { ...runtime, ready: false };
  }
}

function formatTimer(blocksLeft, open, blockTimeSeconds = 1) {
  if (!open) return "--:--";
  const secs = Math.max(0, Math.round((Number(blocksLeft) || 0) * (Number(blockTimeSeconds) || 1)));
  const mm = String(Math.floor(secs / 60)).padStart(2, "0");
  const ss = String(secs % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function chainIdHex(chainId) {
  return `0x${BigInt(chainId).toString(16)}`;
}

async function loadRuntimeConfig() {
  if (window.INKMINE_CONFIG) return window.INKMINE_CONFIG;
  try {
    const res = await fetch("./config.json", { cache: "no-store" });
    if (res.ok) return await res.json();
  } catch {
    // Fall through to the local default.
  }
  return {
    environment: "local",
    deploymentFile: "./deployments/local.json",
    allowLocalMiner: true,
    chainId: 31337,
    rpcUrl: "http://127.0.0.1:8545",
    chainName: "Anvil",
    blockTimeSeconds: 1,
  };
}

function assertPlayableDeployment(deployment) {
  if (!deployment || deployment.ready === false || !deployment.mine) {
    throw new Error("This frontend is not pointed at a live deployment yet");
  }
  if (BigInt(deployment.chainId) === INK_MAINNET_CHAIN_ID) {
    throw new Error("Ink mainnet is disabled in this test package");
  }
}

async function connectLocal(deployment) {
  assertPlayableDeployment(deployment);
  if (!deployment.allowLocalMiner || BigInt(deployment.chainId) !== LOCAL_CHAIN_ID) {
    throw new Error("Connect an injected wallet for this network");
  }
  const ethers = window.ethers;
  const abi = await (await fetch("./abi/InkGridMine.json")).json();
  const provider = new ethers.JsonRpcProvider(deployment.rpcUrl);
  if ((await provider.getNetwork()).chainId !== LOCAL_CHAIN_ID) throw new Error("Local RPC chain mismatch");
  await provider.getBlockNumber();
  const wallet = new ethers.Wallet(ANVIL_KEY, provider);
  const mine = new ethers.Contract(deployment.mine, abi, wallet);
  const vault = new ethers.Contract(deployment.vault, ["function quotronBalance() view returns (uint256)"], provider);
  const usdc = new ethers.Contract(deployment.usdc, USDC_ABI, wallet);
  const gem = new ethers.Contract(deployment.gameToken, GEM_ABI, wallet);
  chain = { ethers, provider, wallet, mine, vault, usdc, gem, deployment, kind: "local miner" };
}

async function connectInjected(deployment) {
  assertPlayableDeployment(deployment);
  if (!window.ethereum) throw new Error("No injected wallet");
  const ethers = window.ethers;
  const abi = await (await fetch("./abi/InkGridMine.json")).json();
  let provider = new ethers.BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);
  const expected = BigInt(deployment.chainId);
  const network = await provider.getNetwork();
  if (network.chainId !== expected) {
    const hexId = chainIdHex(expected);
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: hexId }],
      });
    } catch (err) {
      if (expected === INK_SEPOLIA_CHAIN_ID) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [{
            chainId: hexId,
            chainName: deployment.chainName || "Ink Sepolia",
            nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
            rpcUrls: [deployment.rpcUrl],
            blockExplorerUrls: deployment.explorer ? [deployment.explorer] : [],
          }],
        });
      } else {
        throw new Error(`Switch the wallet to chain ${deployment.chainId}`);
      }
    }
  }
  provider = new ethers.BrowserProvider(window.ethereum);
  if ((await provider.getNetwork()).chainId !== expected) throw new Error("Wallet network does not match deployment");
  const signer = await provider.getSigner();
  const mine = new ethers.Contract(deployment.mine, abi, signer);
  const vault = new ethers.Contract(deployment.vault, ["function quotronBalance() view returns (uint256)"], provider);
  const usdc = new ethers.Contract(deployment.usdc, USDC_ABI, signer);
  const gem = new ethers.Contract(deployment.gameToken, GEM_ABI, signer);
  chain = {
    ethers,
    provider,
    wallet: signer,
    mine,
    vault,
    usdc,
    gem,
    deployment,
    kind: "wallet",
    account: await signer.getAddress(),
  };
}

async function refreshChain() {
  if (!chain || busy || refreshInFlight) return;
  refreshInFlight = true;
  const session = chain;
  const version = connectionVersion;
  try {
  const { ethers, provider, wallet, mine, vault } = session;
  const account = chain.account || wallet.address || (await wallet.getAddress());
  session.account = account;
  const [
    roundId, roundOpen, endBlock, rewardPool, motherlode, motherlodeHkt, usdcClaim, unrefined, hktClaim,
    jackpotOpen, lastWinner, block, roundBlocks, gemBal, stakedBal, stakeYield,
  ] = await Promise.all([
    mine.roundId(),
    mine.roundOpen(),
    mine.endBlock(),
    mine.rewardPool(),
    mine.motherlodePot(),
    mine.motherlodeHktPot(),
    mine.usdcClaimable(account),
    mine.unrefinedOf(account),
    mine.hktClaimable(account),
    mine.jackpotDrawOpen(),
    mine.lastJackpotWinner(),
    provider.getBlockNumber(),
    mine.roundBlocks(),
    session.gem.balanceOf(account),
    mine.stakedOf(account),
    mine.stakingRewardOf(account),
  ]);

  const processing = await mine.settling() || await mine.refunding();
  const settled = roundId === 0n ? false : await mine.roundSettled(roundId);
  const winning = settled ? Number(await mine.winningTileOf(roundId)) : -1;
  const motherHit = settled ? await mine.motherlodeHitOf(roundId) : false;
  const voided = roundId === 0n ? false : await mine.roundVoided(roundId);

  let tiles = Array(25).fill(0);
  let miners = Array(25).fill(0);
  let mineAmt = Array(25).fill(0);
  if (roundId > 0n) {
    const [totals, counts, mineDeploys] = await Promise.all([
      mine.getTileTotals(roundId),
      mine.getTileMinerCounts(roundId),
      mine.getMinerTileDeploys(roundId, account),
    ]);
    tiles = totals.map((v) => Number(ethers.formatUnits(v, USDC_DECIMALS)));
    miners = counts.map((v) => Number(v));
    mineAmt = mineDeploys.map((v) => Number(ethers.formatUnits(v, USDC_DECIMALS)));
  }

  const jackpotBal = Number(ethers.formatEther(await vault.quotronBalance()));
  const blocksLeft = roundOpen ? Math.max(0, Number(endBlock) - Number(block)) : 0;
  const awaiting = roundOpen && Number(block) >= Number(endBlock);
  let status = "Idle";
  if (roundOpen && !awaiting) status = "Open";
  else if (awaiting) status = "Reveal";
  else if (voided) status = "Refunded";
  else if (settled) status = "Settled";

  if (chain !== session || version !== connectionVersion) return;
  if (processing) status = "Settling";
  state = {
    mode: session.deployment.environment === "ink-sepolia"
      ? "Ink Sepolia"
      : session.kind === "wallet" ? "wallet" : "local chain",
    roundId: roundId === 0n ? "—" : roundId.toString(),
    status,
    timer: awaiting || settled || voided ? "00:00" : formatTimer(blocksLeft, roundOpen, session.deployment.blockTimeSeconds),
    blocksLeft,
    roundBlocks: Number(roundBlocks),
    winningIndex: settled && !roundOpen ? winning : -1,
    tiles,
    miners,
    mine: mineAmt,
    usdcClaim: ethers.formatUnits(usdcClaim, USDC_DECIMALS),
    unrefined: ethers.formatEther(unrefined),
    hktClaim: ethers.formatEther(hktClaim),
    gemBal: ethers.formatEther(gemBal),
    stakedBal: ethers.formatEther(stakedBal),
    stakeYield: ethers.formatUnits(stakeYield, USDC_DECIMALS),
    rewardPool: ethers.formatEther(rewardPool),
    motherlode: ethers.formatEther(motherlode),
    motherlodeHkt: ethers.formatEther(motherlodeHkt),
    motherlodeHit: settled ? (motherHit ? "hit" : "miss") : "—",
    jackpotBal,
    jackpotOpen,
    jackpotWinner: lastWinner === ethers.ZeroAddress ? "" : lastWinner,
    account,
    canDeploy: !awaiting && !processing,
  };
  $("chainBanner").hidden = true;
  render();
  } finally { refreshInFlight = false; }
}

async function deploy() {
  if (!chain) return toast("Connect a wallet first");
  const per = amtInput.value.trim();
  if (selected.size === 0) return toast("Pick at least one tile");
  if (!amount()) return toast("Enter USDC per tile");
  busy = true;
  render();
  try {
    const tiles = [...selected].sort((a, b) => a - b);
    const value = chain.ethers.parseUnits(per, USDC_DECIMALS) * BigInt(tiles.length);
    const account = chain.account || chain.wallet.address || (await chain.wallet.getAddress());
    const allowance = await chain.usdc.allowance(account, chain.deployment.mine);
    if (allowance < value) {
      const approveTx = await chain.usdc.approve(chain.deployment.mine, value);
      await approveTx.wait();
    }
    const tx = await chain.mine.deploy(tiles, value);
    await tx.wait();
    selected.clear();
    toast("Deployed");
  } catch (err) {
    toast(err.shortMessage || err.message);
  } finally {
    busy = false;
    await refreshChain().catch((err) => console.error(err));
  }
}

async function claimAll() {
  if (!chain) return toast("Connect a wallet first");
  busy = true;
  render();
  try {
    const account = chain.account;
    const [usdcAmt, gem, hkt] = await Promise.all([
      chain.mine.usdcClaimable(account),
      chain.mine.unrefinedOf(account),
      chain.mine.hktClaimable(account),
    ]);
    let claimed = 0;
    if (usdcAmt > 0n) {
      await (await chain.mine.claimUsdc()).wait();
      claimed += 1;
    }
    if (gem > 0n) {
      await (await chain.mine.claimTokens()).wait();
      claimed += 1;
    }
    if (hkt > 0n) {
      await (await chain.mine.claimHkt()).wait();
      claimed += 1;
    }
    toast(claimed ? "Claimed" : "Nothing to claim");
  } catch (err) {
    toast(err.shortMessage || err.message);
  } finally {
    busy = false;
    await refreshChain().catch((err) => console.error(err));
  }
}

$("all").onclick = () => {
  for (let i = 0; i < 25; i++) selected.add(i);
  render();
};
$("plus").onclick = () => {
  for (let i = 0; i < 25; i++) {
    if (!selected.has(i)) { selected.add(i); break; }
  }
  render();
};
$("minus").onclick = () => {
  const ids = [...selected].sort((a, b) => b - a);
  if (ids.length) selected.delete(ids[0]);
  render();
};
async function ensureGemApproval(amount) {
  const account = chain.account || chain.wallet.address || (await chain.wallet.getAddress());
  const allowance = await chain.gem.allowance(account, chain.deployment.mine);
  if (allowance < amount) {
    const approveTx = await chain.gem.approve(chain.deployment.mine, chain.ethers.MaxUint256);
    await approveTx.wait();
  }
}

async function stakeGem() {
  if (!chain) return toast("Connect a wallet first");
  if (busy) return;
  busy = true;
  render();
  try {
    const raw = stakeAmtInput.value.trim();
    const amount = chain.ethers.parseEther(raw || "0");
    if (amount <= 0n) throw new Error("Enter GEM to stake");
    await ensureGemApproval(amount);
    await (await chain.mine.stake(amount)).wait();
    toast("Staked");
  } catch (err) {
    toast(err.shortMessage || err.message);
  } finally {
    busy = false;
    await refreshChain().catch((err) => console.error(err));
  }
}

async function unstakeGem() {
  if (!chain) return toast("Connect a wallet first");
  if (busy) return;
  busy = true;
  render();
  try {
    const raw = stakeAmtInput.value.trim();
    const amount = chain.ethers.parseEther(raw || "0");
    if (amount <= 0n) throw new Error("Enter GEM to unstake");
    await (await chain.mine.unstake(amount)).wait();
    toast("Unstaked");
  } catch (err) {
    toast(err.shortMessage || err.message);
  } finally {
    busy = false;
    await refreshChain().catch((err) => console.error(err));
  }
}

async function claimYield() {
  if (!chain) return toast("Connect a wallet first");
  busy = true;
  render();
  try {
    await (await chain.mine.claimStakingRewards()).wait();
    toast("Yield claimed");
  } catch (err) {
    toast(err.shortMessage || err.message);
  } finally {
    busy = false;
    await refreshChain().catch((err) => console.error(err));
  }
}

$("deploy").onclick = deploy;
$("claim").onclick = claimAll;
$("stakeBtn").onclick = stakeGem;
$("unstakeBtn").onclick = unstakeGem;
$("claimYield").onclick = claimYield;
amtInput.addEventListener("input", render);
window.addEventListener("resize", layout);

$("connectBtn").onclick = async () => {
  const deployment = await loadDeployment();
  if (!deployment || deployment.ready === false || !deployment.mine) {
    return toast("No deployment is configured for this frontend yet");
  }
  try {
    if (window.ethereum) await connectInjected(deployment);
    else if (deployment.allowLocalMiner) await connectLocal(deployment);
    else throw new Error("Connect an injected wallet");
    await refreshChain();
    toast(chain.kind === "wallet" ? "Wallet connected" : "Local miner connected");
  } catch (err) {
    if (deployment.allowLocalMiner) {
      try {
        await connectLocal(deployment);
        await refreshChain();
        toast("Using the local Anvil miner");
        return;
      } catch (inner) {
        toast(inner.shortMessage || inner.message || err.message);
        return;
      }
    }
    toast(err.shortMessage || err.message);
  }
};

document.querySelectorAll(".nav a").forEach((link) => {
  link.addEventListener("click", () => {
    document.querySelectorAll(".nav a").forEach((el) => el.classList.remove("on"));
    link.classList.add("on");
  });
});

render();

function showOffline(deployment) {
  $("chainBanner").hidden = false;
  $("modeBadge").textContent = "offline";
  state = null;
  $("accountLine").textContent = "Connect wallet";
  for (const id of ["usdcClaim", "unrefined", "hktClaim", "gemBal", "stakedBal"]) $(id).textContent = "—";
  $("stakeYield").textContent = "— USDC";
  render();
  if (deployment?.environment === "ink-sepolia") {
    $("chainBanner").innerHTML = "Ink Sepolia contracts are not deployed yet. This static build is ready to point at a later approved test deployment.";
    $("footerNote").textContent = "Commit-reveal randomness. Ink Sepolia test package. Nothing here is a live Ink mainnet deployment.";
  } else {
    $("chainBanner").innerHTML = "The mine is offline. Connect when the test network is available.";
    $("footerNote").textContent = "Commit-reveal randomness. Local mock chain only. Nothing here is a live Ink deployment.";
  }
}

const deployment = await loadDeployment();
if (deployment?.environment === "ink-sepolia") {
    $("footerNote").textContent = "Commit-reveal randomness. Ink Sepolia test package with mock HKT, QUOTRON, and swap. Nothing here is a live Ink mainnet deployment.";
}
if (deployment && deployment.ready !== false && deployment.mine) {
  try {
    if (deployment.allowLocalMiner) await connectLocal(deployment);
    else throw new Error("Connect your wallet to start");
    await refreshChain();

  } catch (err) {
    console.warn("chain unavailable", err);
    showOffline(deployment);
  }
} else {
  showOffline(deployment);
}

// Refresh is read-only and also starts after a successful reconnect.
setInterval(() => refreshChain().catch(error => {
  console.warn("Refresh unavailable", error.shortMessage || error.message);
  $("chainBanner").textContent = "Connection interrupted. Displayed balances may be out of date.";
  $("chainBanner").hidden = false;
}), 2000);
function invalidateWallet() {
  if (chain?.kind !== "wallet") return;
  connectionVersion++;
  chain = null;
  selected.clear();
  showOffline(deployment);
  $("chainBanner").textContent = "Wallet account or network changed. Reconnect to refresh balances.";
}
window.ethereum?.on?.("accountsChanged", invalidateWallet);
window.ethereum?.on?.("chainChanged", invalidateWallet);
window.ethereum?.on?.("disconnect", invalidateWallet);
