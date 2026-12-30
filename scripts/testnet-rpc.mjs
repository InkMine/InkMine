import { FetchRequest, JsonRpcProvider } from "ethers";

const publicReads = new Set(["eth_call","eth_getBlockByNumber","eth_getTransactionReceipt","eth_blockNumber"]);

function incomplete(call, response) {
  if (!response) return true;
  if (response.error) return false;
  // A pending transaction legitimately has no receipt yet. A missing latest
  // block, by contrast, would later fail during fee or timestamp calculation.
  if (call.method === "eth_getBlockByNumber")
    return call.params?.[0] === "latest" && response.result?.timestamp == null;
  return call.method !== "eth_getTransactionReceipt" && response.result == null;
}

function transient(error) {
  return error && !/revert/i.test(error.message) &&
    (error.code === 429 || error.code === -32005 ||
      /timed? ?out|rate limit|overloaded|temporarily unavailable/i.test(error.message));
}

// The secondary endpoint sees only public reads. Never reroute nonces, estimates,
// chain identification, writes or a mixed batch. Contract reverts are definitive.
export async function withReadFallback(payload, primary, alternate) {
  const calls = [].concat(payload);
  const safe = calls.length && calls.every(c=>publicReads.has(c.method));
  try {
    const results = await primary(payload);
    if (!safe || results.some(r => r.error && !transient(r.error))) return results;
    if (!calls.some(c => {
      const r = results.find(item => item.id === c.id);
      return transient(r?.error) || incomplete(c,r);
    })) return results;
  }
  catch (error) {
    if (!safe || error.code === "CALL_EXCEPTION" || /revert/i.test(error.message)) throw error;
  }
  const probe={jsonrpc:"2.0",id:-1,method:"eth_chainId",params:[]};
  const results=await alternate([...calls,probe]);
  const network=results.find(r=>r.id===-1);
  if (!network?.result || BigInt(network.result)!==763373n) throw Error("Unexpected fallback chain");
  return calls.map(c=>{
    const item=results.find(r=>r.id===c.id);
    if (incomplete(c,item)) throw Error("Incomplete fallback response");
    return item;
  });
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
