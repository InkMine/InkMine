#!/usr/bin/env bash
# Build a static InkMine frontend that can be hosted later. Does not publish.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

ENV_NAME="${INKMINE_ENV:-local}"
OUT="${INKMINE_DIST:-dist}"

rm -rf "$OUT"
mkdir -p "$OUT/deployments" "$OUT/assets" "$OUT/vendor" "$OUT/abi"

cp frontend/index.html frontend/styles.css frontend/app.js "$OUT/"
cp frontend/assets/favicon.png frontend/assets/inkmine-icon.png frontend/assets/quotron-icon.png \
  frontend/assets/usdc-icon.png frontend/assets/gem-icon.png frontend/assets/hkt-icon.png "$OUT/assets/"
cp frontend/vendor/ethers.umd.min.js "$OUT/vendor/"
cp frontend/abi/InkGridMine.json "$OUT/abi/"

if [[ "$ENV_NAME" == "ink-sepolia" ]]; then
  cat > "$OUT/config.json" <<'EOF'
{
  "environment": "ink-sepolia",
  "deploymentFile": "./deployments/ink-sepolia.json",
  "allowLocalMiner": false,
  "chainId": 763373,
  "rpcUrl": "https://rpc-gel-sepolia.inkonchain.com",
  "chainName": "Ink Sepolia",
  "explorer": "https://explorer-sepolia.inkonchain.com",
  "blockTimeSeconds": 1
}
EOF
  if [[ -f frontend/deployments/ink-sepolia.json ]]; then
    cp frontend/deployments/ink-sepolia.json "$OUT/deployments/ink-sepolia.json"
  else
    cp frontend/deployments/ink-sepolia.template.json "$OUT/deployments/ink-sepolia.json"
  fi
elif [[ "$ENV_NAME" == "local" ]]; then
  cp frontend/config.json "$OUT/config.json"
  if [[ -f frontend/deployments/local.json ]]; then
    cp frontend/deployments/local.json "$OUT/deployments/local.json"
  fi
else
  echo "INKMINE_ENV must be local or ink-sepolia"
  exit 1
fi

echo "Static InkMine frontend written to $OUT (environment: $ENV_NAME)."
echo "Serve it with: python3 -m http.server 8422 --directory $OUT"
echo "This does not publish a site or deploy contracts."
