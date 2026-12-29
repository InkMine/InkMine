const ANVIL_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const selected = new Set();
let state = null;
let chain = null;

const $ = (id) => document.getElementById(id);

function toast(msg) {
  const el = $("toast");
  el.hidden = false;
  el.textContent = msg;
  setTimeout(() => { el.hidden = true; }, 4000);
}

function fmt(n, digits = 4) {
  const x = Number(n);
  if (!Number.isFinite(x)) return "0";
  return x.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function renderGrid(tiles, soloMask, winning) {
  const grid = $("grid");
  grid.innerHTML = "";
  for (let i = 0; i < 25; i++) {
    const btn = document.createElement("button");
    const solo = (BigInt(soloMask) & (1n << BigInt(i))) !== 0n;
    btn.className = `tile ${solo ? "solo" : "split"} ${selected.has(i) ? "picked" : ""} ${winning === i ? "won" : ""}`;
    btn.type = "button";
    btn.innerHTML = `<span>#${i}</span><small>${solo ? "SOLO" : "SPLIT"}</small><small>${fmt(tiles[i] || 0, 3)} ETH</small>`;
    btn.onclick = () => {
      if (selected.has(i)) selected.delete(i);
      else selected.add(i);
      render();
    };
    grid.appendChild(btn);
  }
}

function render() {
  if (!state) return;
  $("gameName").textContent = state.gameName;
  document.querySelectorAll(".sym").forEach((el) => { el.textContent = state.tokenSymbol; });
  $("modeBadge").textContent = state.mode;
  $("roundId").textContent = state.roundId;
  $("roundStatus").textContent = state.status;
  $("blocksLeft").textContent = state.blocksLeft;
  $("winningTile").textContent = state.winningTile;
  $("ethClaim").textContent = fmt(state.ethClaim);
  $("unrefined").textContent = fmt(state.unrefined);
  $("hktClaim").textContent = fmt(state.hktClaim);
  $("streak").textContent = state.streak;
  $("rewardPool").textContent = fmt(state.rewardPool, 2);
  $("motherlode").textContent = fmt(state.motherlode, 4);
  $("motherlodeHit").textContent = state.motherlodeHit;
  $("jackpotBal").textContent = fmt(state.jackpotBal, 4);
  $("jackpotFill").style.width = `${Math.min(100, Number(state.jackpotBal) * 100)}%`;
  $("jackpotMeta").textContent = state.jackpotMeta;
  $("jackpotWinner").textContent = state.jackpotWinner ? `Last winner ${state.jackpotWinner}` : "";
  $("accountLine").textContent = state.account || "No account";
  const per = Number($("amountPerTile").value || 0);
  $("deployHint").textContent = `Selected ${selected.size} tiles · ${fmt(per * selected.size, 4)} ETH`;
  renderGrid(state.tiles, state.soloMask, state.winningIndex);
}

async function loadDeployment() {
  try {
    const res = await fetch("./deployments/local.json", { cache: "no-store" });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function mockState() {
  if (!mockState.mem) {
    const soloMask = 0b1010101010101010101010101n & ((1n << 25n) - 1n);
    mockState.mem = {
      roundId: 1,
      end: Date.now() + 60000,
      soloMask,
      tiles: Array(25).fill(0),
      ethClaim: 0,
      unrefined: 0,
      hktClaim: 0,
      streak: 0,
      rewardPool: 600000,
      motherlode: 0,
      jackpotBal: 0.15,
      winningIndex: -1,
      lastWin: "—",
      motherlodeHit: "—",
      account: "mock-miner",
    };
  }
  return mockState.mem;
}

async function refreshMock() {
  const m = mockState();
  const leftMs = Math.max(0, m.end - Date.now());
  if (leftMs === 0 && m.winningIndex < 0) {
    m.winningIndex = Math.floor(Math.random() * 25);
    m.lastWin = String(m.winningIndex);
    const solo = (m.soloMask & (1n << BigInt(m.winningIndex))) !== 0n;
    let payout = m.rewardPool / 60000;
    m.rewardPool -= payout + payout / 5;
    m.motherlode += payout / 5;
    const hit = Math.random() < 1 / 500;
    if (hit) {
      payout += m.motherlode;
      m.motherlode = 0;
    }
    m.motherlodeHit = hit ? "hit" : "miss";
    for (let i = 0; i < 25; i++) {
      const amt = m.tiles[i];
      if (!amt) continue;
      m.ethClaim += i === m.winningIndex ? amt * 0.99 : amt * 0.891;
      if (i !== m.winningIndex) m.jackpotBal += amt * 0.01 * 100 / 1; // mock fill units
    }
    if (m.tiles[m.winningIndex] > 0) m.unrefined += payout;
    m.hktClaim += 0.01;
    m.streak += 1;
    if (m.jackpotBal >= 1) {
      m.jackpotBal -= 1;
      m.jackpotWinner = m.account;
    }
    setTimeout(() => {
      m.roundId += 1;
      m.tiles = Array(25).fill(0);
      m.winningIndex = -1;
      m.end = Date.now() + 60000;
    }, 4000);
  }
  state = {
    mode: "mock",
    gameName: "InkGrid",
    tokenSymbol: "INKGRID",
    roundId: m.roundId,
    status: m.winningIndex >= 0 ? "Settled" : "Open",
    blocksLeft: Math.ceil(leftMs / 1000) + "s",
    winningTile: m.lastWin,
    winningIndex: m.winningIndex,
    tiles: m.tiles,
    soloMask: m.soloMask,
    ethClaim: m.ethClaim,
    unrefined: m.unrefined,
    hktClaim: m.hktClaim,
    streak: m.streak,
    rewardPool: m.rewardPool,
    motherlode: m.motherlode,
    motherlodeHit: m.motherlodeHit,
    jackpotBal: Math.min(1, m.jackpotBal),
    jackpotMeta: "Mock tickets update after each simulated round.",
    jackpotWinner: m.jackpotWinner,
    account: m.account,
  };
  render();
}

async function connectChain(deployment) {
  const { ethers } = await import("https://cdn.jsdelivr.net/npm/ethers@6.13.4/+esm");
  const abi = await (await fetch("./abi/InkGridMine.json")).json();
  const provider = new ethers.JsonRpcProvider(deployment.rpcUrl);
  await provider.getBlockNumber();
  const wallet = new ethers.Wallet(ANVIL_KEY, provider);
  const mine = new ethers.Contract(deployment.mine, abi, wallet);
  const vaultAbi = ["function wiredBalance() view returns (uint256)"];
  const vault = new ethers.Contract(deployment.vault, vaultAbi, provider);
  chain = { ethers, provider, wallet, mine, vault, deployment };
  $("connectBtn").textContent = "Local miner ready";
}

async function refreshChain() {
  const { ethers, provider, wallet, mine, vault, deployment } = chain;
  const account = wallet.address;
  const [
    roundId, roundOpen, endBlock, soloMask, rewardPool, motherlode, ethClaim, unrefined, hktClaim, streak,
    settled, winning, motherHit, jackpotOpen, lastWinner, block,
  ] = await Promise.all([
    mine.roundId(),
    mine.roundOpen(),
    mine.endBlock(),
    mine.roundId().then(async (id) => (id === 0n ? 0n : mine.soloMask(id))),
    mine.rewardPool(),
    mine.motherlodePot(),
    mine.ethClaimable(account),
    mine.unrefinedOf(account),
    mine.hktClaimable(account),
    mine.streakOf(account),
    mine.roundId().then(async (id) => (id === 0n ? false : mine.roundSettled(id))),
    mine.roundId().then(async (id) => (id === 0n ? 0 : Number(await mine.winningTileOf(id)))),
    mine.roundId().then(async (id) => (id === 0n ? false : mine.motherlodeHitOf(id))),
    mine.jackpotDrawOpen(),
    mine.lastJackpotWinner(),
    provider.getBlockNumber(),
  ]);

  let tiles = Array(25).fill(0);
  if (roundId > 0n) {
    const totals = await mine.getTileTotals(roundId);
    tiles = totals.map((v) => Number(ethers.formatEther(v)));
  }
  const jackpotBal = Number(ethers.formatEther(await vault.wiredBalance()));
  const blocksLeft = roundOpen ? Math.max(0, Number(endBlock) - block) : 0;
  state = {
    mode: "local chain",
    gameName: deployment.gameName,
    tokenSymbol: deployment.tokenSymbol,
    roundId: roundId.toString(),
    status: roundOpen ? (block >= Number(endBlock) ? "Awaiting reveal" : "Open") : settled ? "Settled" : "Idle — first deploy opens",
    blocksLeft,
    winningTile: settled ? String(winning) : "—",
    winningIndex: settled ? winning : -1,
    tiles,
    soloMask,
    ethClaim: ethers.formatEther(ethClaim),
    unrefined: ethers.formatEther(unrefined),
    hktClaim: ethers.formatEther(hktClaim),
    streak: streak.toString(),
    rewardPool: ethers.formatEther(rewardPool),
    motherlode: ethers.formatEther(motherlode),
    motherlodeHit: settled ? (motherHit ? "hit" : "miss") : "—",
    jackpotBal,
    jackpotMeta: jackpotOpen ? "Draw open. Keeper will reveal with a separate commit." : "Fills from the losing-tile WIRED slice.",
    jackpotWinner: lastWinner === ethers.ZeroAddress ? "" : lastWinner,
    account,
  };
  render();
}

async function deploy() {
  const per = $("amountPerTile").value;
  if (selected.size === 0) return toast("Pick at least one tile");
  if (chain) {
    try {
      const tiles = [...selected].sort((a, b) => a - b);
      const value = chain.ethers.parseEther(per) * BigInt(tiles.length);
      const tx = await chain.mine.deploy(tiles, { value });
      await tx.wait();
      toast("Deployed");
      await refreshChain();
    } catch (err) {
      toast(err.shortMessage || err.message);
    }
    return;
  }
  const m = mockState();
  if (m.winningIndex >= 0) return toast("Round settling");
  for (const i of selected) m.tiles[i] += Number(per);
  toast("Mock deploy recorded");
  await refreshMock();
}

async function claim(kind) {
  if (chain) {
    try {
      const fn = kind === "eth" ? "claimEth" : kind === "hkt" ? "claimHkt" : "claimTokens";
      const tx = await chain.mine[fn]();
      await tx.wait();
      toast("Claimed");
      await refreshChain();
    } catch (err) {
      toast(err.shortMessage || err.message);
    }
    return;
  }
  const m = mockState();
  if (kind === "eth") m.ethClaim = 0;
  if (kind === "hkt") m.hktClaim = 0;
  if (kind === "token") {
    m.unrefined = 0;
  }
  toast("Mock claim");
  await refreshMock();
}

$("deployBtn").onclick = deploy;
$("claimEthBtn").onclick = () => claim("eth");
$("claimTokBtn").onclick = () => claim("token");
$("claimHktBtn").onclick = () => claim("hkt");
$("clearBtn").onclick = () => { selected.clear(); render(); };
$("selectAllBtn").onclick = () => { for (let i = 0; i < 25; i++) selected.add(i); render(); };
$("amountPerTile").oninput = render;
$("connectBtn").onclick = async () => {
  if (chain) return toast("Already using the local anvil miner");
  toast("Start the local chain with npm run dev to leave mock mode");
};

const deployment = await loadDeployment();
if (deployment) {
  try {
    await connectChain(deployment);
    await refreshChain();
    setInterval(() => refreshChain().catch((err) => console.error(err)), 1500);
  } catch (err) {
    console.warn("chain unavailable, using mock", err);
    await refreshMock();
    setInterval(() => refreshMock(), 500);
  }
} else {
  await refreshMock();
  setInterval(() => refreshMock(), 500);
}
