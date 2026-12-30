// Compute the two domain-separated outcomes from a verifier-accepted Quicknet proof.
export function proofRoll(E, random, chainId, address, roundId, tileDomain, motherDomain) {
  const hash = (types, data) => E.keccak256(E.AbiCoder.defaultAbiCoder().encode(types, data));
  const seed = hash(["bytes32","uint256","address","uint256"], [random,chainId,address,roundId]);
  const draw = domain => hash(["bytes32","bytes32"], [seed,domain]);
  const digest = draw(motherDomain);
  return {digest, tile:Number(BigInt(draw(tileDomain))%25n), roll:Number(BigInt(digest)%625n)};
}

export function describeHistory(s) {
  if (!s) return "Reading round history…";
  if (s.archive) return "Archived season · Played rounds only";
  const last = s.lastPlayed;
  const gap = Math.max(0,Number(s.roundId) - last - 1);
  const skipped = gap === 1 ? " · #"+(last+1)+" empty" :
    gap > 1 ? " · #"+(last+1)+"–"+(Number(s.roundId)-1)+" empty" : "";
  if (s.active) return "Round #"+last+(s.processing ? " settling" : s.awaiting ? " awaiting proof" : " in progress");
  return (last ? "Last played #"+last+(s.lastVoid ? " refunded" : " settled") : "No played rounds yet") +
    (s.paused ? " · Maintenance" : skipped+" · #"+s.roundId+" open");
}

export function animateRoll(root, proof, motion) {
  const digits = root.querySelectorAll(".rollDigit");
  const final = String(proof.roll).padStart(3,"0");
  digits.forEach((box,i)=>{
    box.getAnimations().forEach(a=>a.cancel());
    const strip = document.createElement("span");
    const values = motion ? [...proof.digest.slice(2+8*i,10+8*i)].map(h=>parseInt(h,16)%10) : [];
    for (const value of [...values,final[i]]) {
      const digit = document.createElement("i");
      digit.textContent = value;
      strip.append(digit);
    }
    box.replaceChildren(strip);
    strip.style.transform = "translateY(-"+values.length+"em)";
    if (motion) strip.animate([{transform:"translateY(0)"},{transform:strip.style.transform}],
      {duration:870+i*235,easing:"cubic-bezier(.17,.67,.15,1)"});
  });
  root.classList.toggle("motherHit",proof.roll===0);
  root.setAttribute("aria-label","Motherlode roll "+final+" of 000 to 624");
}
