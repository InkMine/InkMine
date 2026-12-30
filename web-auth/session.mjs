// The injected wallet and an embedded wallet can both be present. Only use
// the primary embedded Ethereum address linked to this signed-in Privy user.
export function findEmbedded(user, wallets) {
  const linked = user?.linkedAccounts?.find(a => a.type === "wallet" &&
    a.chainType === "ethereum" && a.walletClientType === "privy" && !a.walletIndex);
  if (!linked?.address) return null;
  return wallets.find(w => w.walletClientType === "privy" &&
    w.address.toLowerCase() === linked.address.toLowerCase()) || null;
}

export async function connectEmbedded(wallet) {
  await wallet.switchChain(763373);
  const provider = await wallet.getEthereumProvider();
  const chain = await provider.request({method: "eth_chainId"});
  if (BigInt(chain) !== 763373n) throw Error("Expected Ink Sepolia");
  const accounts = await provider.request({method: "eth_accounts"});
  if (!wallet.address || wallet.address.toLowerCase() !== accounts[0]?.toLowerCase())
    throw Error("Email wallet changed");
  return {provider, address: wallet.address};
}
