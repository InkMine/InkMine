// Only the mainnet builder imports this module. Both deployment and ABI are
// bundled with the application, never loaded from a mutable runtime config.
const deployment = Object.freeze(INK_PUBLIC_DEPLOYMENT);
export const mineABI = INK_PUBLIC_ABI;
export function loadDeployment() { return deployment; }
export function chooseSeason(d) { assertPlayableDeployment(d); return d; }
export function assertPlayableDeployment(d) {
  if (d !== deployment || d.chainId !== 57073 || d.environment !== "ink-mainnet" ||
      d.mock !== false || !d.ready || d.allowLocalMiner !== false || d.useBurnSink !== false) {
    throw Error("Expected the verified Ink mainnet deployment");
  }
}

export async function checkRuntime(provider) {
  assertPlayableDeployment(deployment);
  const [id,code] = await Promise.all([provider.send("eth_chainId",[]),provider.getCode(deployment.mine)]);
  if (BigInt(id) !== 57073n || window.ethers.keccak256(code) !== deployment.mineHash)
    throw Error("Wrong network or mine contract");
}

// Recheck the connected network at each signature, including transactions
// following an approval. Only allow direct game calls and exact token approvals.
export function guardedWallet(injected) {
  const E = window.ethers;
  const d = deployment;
  const approval = new E.Interface(["function approve(address,uint256) returns(bool)"]);
  const mine = new E.Interface(mineABI);
  const targets = new Set([d.mine,d.burnPool,d.autoMiner]);
  return {async request(payload) {
    if (payload.method === "eth_sendTransaction") {
      const tx = payload.params[0], to = E.getAddress(tx.to);
      if (BigInt(tx.value || 0) !== 0n || (tx.chainId != null && BigInt(tx.chainId) !== 57073n))
        throw Error("Unexpected transfer");
      if (to === d.usdc || to === d.gameToken) {
        const [spender,amount] = approval.decodeFunctionData("approve",tx.data);
        if (!(spender === d.mine || spender === (to === d.usdc ? d.autoMiner : d.burnPool)) ||
            !amount || amount === E.MaxUint256) throw Error("Unexpected approval");
      } else if (!targets.has(to)) throw Error("Unexpected contract");
      const [chain,accounts,code] = await Promise.all([
        injected.request({method:"eth_chainId"}),
        injected.request({method:"eth_accounts"}),
        injected.request({method:"eth_getCode",params:[d.mine,"latest"]})
      ]);
      if (BigInt(chain) !== 57073n || E.getAddress(accounts[0]) !== E.getAddress(tx.from) ||
          E.keccak256(code) !== d.mineHash) throw Error("Wallet changed. Reconnect to Ink.");
      if (to === d.mine && mine.getFunction(tx.data.slice(0,10))?.name === "setPaused" &&
          E.getAddress(tx.from) !== d.admin) throw Error("Owner required");
      return injected.request({...payload, params:[{...tx,chainId:"0xdef1"}]});
    }
    return injected.request(payload);
  }};
}
