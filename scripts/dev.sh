#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export PATH="$HOME/.foundry/bin:$PATH"

if ! command -v anvil >/dev/null; then
  echo "anvil not found. Install Foundry first."
  exit 1
fi

mkdir -p frontend/deployments frontend/abi

if ! curl -sf -X POST http://127.0.0.1:8545 -H 'content-type: application/json' \
  --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' >/dev/null; then
  echo "Starting anvil..."
  anvil --block-time 1 --host 127.0.0.1 --port 8545 > /tmp/inkgrid-anvil.log 2>&1 &
  echo $! > /tmp/inkgrid-anvil.pid
  for i in $(seq 1 30); do
    if curl -sf -X POST http://127.0.0.1:8545 -H 'content-type: application/json' \
      --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' >/dev/null; then
      break
    fi
    sleep 0.2
  done
fi

forge build
forge inspect InkGridMine abi --json > frontend/abi/InkGridMine.json
# forge inspect --json is required; the default table output is not valid ABI JSON.

forge script script/DeployLocal.s.sol:DeployLocal --rpc-url http://127.0.0.1:8545 --broadcast --skip-simulation

if [ ! -d node_modules/ethers ]; then
  npm install
fi

pkill -f "scripts/keeper.mjs" >/dev/null 2>&1 || true
node scripts/keeper.mjs > /tmp/inkgrid-keeper.log 2>&1 &
echo $! > /tmp/inkgrid-keeper.pid

pkill -f "http.server 8422" >/dev/null 2>&1 || true
python3 -m http.server 8422 --directory frontend > /tmp/inkgrid-frontend.log 2>&1 &
echo $! > /tmp/inkgrid-frontend.pid

echo "InkGrid local frontend: http://127.0.0.1:8422"
echo "Anvil RPC: http://127.0.0.1:8545"
echo "This is a local mock stack. Nothing is deployed to Ink."
