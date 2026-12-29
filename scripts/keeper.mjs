#!/usr/bin/env node
/**
 * Local keeper for InkMine. Commits and reveals mock-chain rounds.
 * Not for mainnet. Secrets stay in this process.
 */
import { ethers } from "ethers";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const deploymentPath = process.env.DEPLOYMENT_FILE
  || path.join(root, "frontend/deployments/local.json");
const deployment = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
const abi = JSON.parse(fs.readFileSync(path.join(root, "frontend/abi/InkGridMine.json"), "utf8"));

if (Number(deployment.chainId) === 57073) {
  throw new Error("Keeper refuses Ink mainnet. This package is local/testnet only.");
}

const rpc = process.env.RPC_URL || deployment.rpcUrl;
const localDefaultKey = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const pk = process.env.KEEPER_KEY || (Number(deployment.chainId) === 31337 ? localDefaultKey : "");
if (!pk) {
  throw new Error("Set KEEPER_KEY before running the keeper on a non-local network.");
}

const provider = new ethers.JsonRpcProvider(rpc);
const wallet = new ethers.Wallet(pk, provider);
const mine = new ethers.Contract(deployment.mine, abi, wallet);

let tileSecret = ethers.hexlify(ethers.randomBytes(32));
let jackpotSecret = ethers.hexlify(ethers.randomBytes(32));

function hashSecret(secret) {
  return ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["bytes32"], [secret]));
}

async function tick() {
  const [roundOpen, commitment, endBlock, timeout, jackpotOpen, jackpotDrawBlock, jackpotCommitment] =
    await Promise.all([
      mine.roundOpen(),
      mine.tileCommitment(),
      mine.endBlock(),
      mine.revealTimeout(),
      mine.jackpotDrawOpen(),
      mine.jackpotDrawBlock(),
      mine.jackpotCommitment(),
    ]);

  const block = await provider.getBlockNumber();

  if (!roundOpen && commitment === ethers.ZeroHash) {
    tileSecret = ethers.hexlify(ethers.randomBytes(32));
    const tx = await mine.commit(hashSecret(tileSecret));
    await tx.wait();
    console.log("committed tile secret for next round");
  }

  if (jackpotCommitment === ethers.ZeroHash) {
    jackpotSecret = ethers.hexlify(ethers.randomBytes(32));
    const tx = await mine.commitJackpot(hashSecret(jackpotSecret));
    await tx.wait();
    console.log("committed jackpot secret");
  }

  if (roundOpen && BigInt(block) > endBlock && BigInt(block) <= endBlock + timeout) {
    try {
      const tx = await mine.reveal(tileSecret);
      await tx.wait();
      console.log("revealed round");
      try {
        const buy = await mine.executeBuys();
        await buy.wait();
        console.log("executed buys");
      } catch (err) {
        console.log("buys deferred", err.shortMessage || err.message);
      }
    } catch (err) {
      console.log("reveal failed", err.shortMessage || err.message);
    }
  }

  if (jackpotOpen && BigInt(block) > jackpotDrawBlock) {
    try {
      const tx = await mine.revealJackpot(jackpotSecret);
      await tx.wait();
      console.log("revealed jackpot");
    } catch (err) {
      console.log("jackpot reveal failed", err.shortMessage || err.message);
    }
  }
}

console.log("InkMine keeper on", rpc, "chain", deployment.chainId, "mine", deployment.mine);
setInterval(() => {
  tick().catch((err) => console.error(err));
}, 1000);
await tick();
