import { FetchRequest, JsonRpcProvider } from "ethers";

const publicReads = new Set(["eth_call","eth_getBlockByNumber","eth_getTransactionReceipt","eth_blockNumber"]);

// The secondary endpoint sees only public reads. Never reroute nonces, estimates,
// chain identification, writes or a mixed batch. Contract reverts are definitive.
export async function withReadFallback(payload, primary, alternate) {
  try { return await primary(payload); }
  catch (error) {
    const calls = [].concat(payload);
    if (!calls.length || !calls.every(c=>publicReads.has(c.method))) throw error;
    const probe={jsonrpc:"2.0",id:-1,method:"eth_chainId",params:[]};
    const results=await alternate([...calls,probe]);
    const network=results.find(r=>r.id===-1);
    if (!network?.result || BigInt(network.result)!==763373n) throw Error("Unexpected fallback chain");
    return calls.map(c=>{
      const item=results.find(r=>r.id===c.id);
      if (!item) throw Error("Incomplete fallback response");
      return item;
    });
  }
}

export function sepoliaProvider(url, network) {
  if (network.chainId!==763373) throw Error("Ink Sepolia only");
  const secondary=url.startsWith(network.rpcUrlSecondary) ? network.rpcUrl : network.rpcUrlSecondary;
  const request=new FetchRequest(url);
  request.timeout=9000;
  class TestProvider extends JsonRpcProvider {
    async _send(payload) {
      return withReadFallback(payload, requests=>super._send(requests), async requests=>{
        const res=await fetch(secondary,{method:"POST",headers:{"content-type":"application/json"},
          body:JSON.stringify(requests),signal:AbortSignal.timeout(7000)});
        if (!res.ok) throw Error("Backup RPC unavailable");
        return res.json();
      });
    }
  }
  return new TestProvider(request);
}
