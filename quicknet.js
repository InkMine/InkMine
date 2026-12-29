// The contract pins the verifier and beacon number. Mirrors only transport the proof.
export const beaconTime = n => 1692803367 + 3 * (Number(n) - 1);
const mirrors = ["api.drand.sh", "api2.drand.sh", "api3.drand.sh"];
export const beaconURL = (n, host = mirrors[0]) =>
  "https://" + host + "/v2/beacons/quicknet/rounds/" + n;

export async function fetchProof(n, request = fetch) {
  if (!Number.isSafeInteger(Number(n)) || Number(n) < 1) throw Error("Invalid Quicknet round");
  for (const host of mirrors) {
    try {
      const response = await request(beaconURL(n, host), { signal: AbortSignal.timeout(3500) });
      if (!response.ok) continue;
      const data = await response.json();
      if (String(data.round) === String(n) && /^[a-f0-9]{96}$/i.test(data.signature))
        return "0x" + data.signature;
    } catch { /* Try another mirror for this exact round only. */ }
  }
  throw Error("Waiting for Quicknet #" + n + ". Try again shortly.");
}
