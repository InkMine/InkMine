#!/usr/bin/env bash
# Dry-run the Ink Sepolia deploy script. Never broadcasts.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export PATH="$HOME/.foundry/bin:$PATH"

if [[ "${1:-}" == "--broadcast" ]] || [[ "${BROADCAST:-}" == "1" ]]; then
  echo "Refusing to broadcast. Ink Sepolia deployment needs explicit user approval."
  exit 1
fi

if ! command -v forge >/dev/null; then
  echo "forge not found. Install Foundry first."
  exit 1
fi

forge build

RPC_URL="${INK_SEPOLIA_DRY_RUN_RPC_URL:-http://127.0.0.1:8545}"
CHAIN_ID="$(cast chain-id --rpc-url "$RPC_URL" 2>/dev/null || true)"

if [[ "$RPC_URL" == "http://127.0.0.1:8545" || "$RPC_URL" == "http://localhost:8545" ]]; then
  if [[ "$CHAIN_ID" != "31337" ]]; then
    echo "Local dry-run needs Anvil on chain 31337. Start it with npm run dev, or set INK_SEPOLIA_DRY_RUN_RPC_URL."
    exit 1
  fi
  export INK_SEPOLIA_DRY_RUN=true
  # Public Foundry/Anvil account 0, local simulation only.
  if [[ -z "${PRIVATE_KEY:-}" ]]; then
    PRIVATE_KEY="$(cast wallet private-key --mnemonic 'test test test test test test test test test test test junk' --mnemonic-index 0)"
    export PRIVATE_KEY
  fi
else
  if [[ "$CHAIN_ID" == "57073" ]]; then
    echo "Refusing Ink mainnet."
    exit 1
  fi
  if [[ "$CHAIN_ID" != "763373" ]]; then
    echo "RPC chain id is '${CHAIN_ID:-unknown}', expected Ink Sepolia 763373. Refusing to continue."
    exit 1
  fi
  export INK_SEPOLIA_DRY_RUN=false
  if [[ -z "${PRIVATE_KEY:-}" ]]; then
    echo "No PRIVATE_KEY set. Using a dummy key for simulation only. Nothing will be broadcast."
    export PRIVATE_KEY=1
  fi
fi

echo "Dry-running DeployInkSepoliaV2 against $RPC_URL (chain ${CHAIN_ID}). No transactions will be broadcast."
forge script script/DeployInkSepoliaV2.s.sol:DeployInkSepoliaV2 --rpc-url "$RPC_URL"

echo
echo "Wrote frontend/deployments/ink-sepolia-v2.plan.json from the simulation."
echo "This is not a live deployment. A later approved broadcast also needs INK_SEPOLIA_BROADCAST_APPROVED=true."
