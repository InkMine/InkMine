// All amounts are token base units. A reconstructed split never changes the deployed fee rule.
export function gemQuote(gross, principal, version, history = null) {
  if (typeof gross !== "bigint" || gross < 0n) throw Error("Invalid GEM balance");
  let split = null, fee = null, note = "";
  if (typeof principal === "bigint" && principal >= 0n) {
    const unrefined = principal < gross ? principal : gross;
    split = {unrefined, refined: gross - unrefined};
    fee = unrefined / 10n;
    note = "10% on Unrefined GEM only. Refined GEM pays no fee.";
  } else if (version === 5) {
    if (history && history.unrefined >= 0n && history.refined >= 0n &&
        history.unrefined + history.refined === gross) split = history;
    fee = gross / 10n;
    note = "Live V5 charges 10% on both amounts.";
  } else {
    note = "Legacy mine · 10% unless you are the last holder. Check the fee before claiming.";
  }
  if (gross === 0n) {
    split = {unrefined: 0n, refined: 0n};
    fee = 0n;
  }
  return {gross, split, fee, net: fee === null ? null : gross - fee, note};
}
