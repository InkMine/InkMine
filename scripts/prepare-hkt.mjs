// Read-only comparison against the two HktRouteTest launchOpen fixtures.
// Only the synthetic addresses below may appear as participants.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {AbiCoder, Interface, getAddress, id, keccak256, parseEther, toBeHex} from "ethers";
import {HKT_POOL} from "../frontend/ledger.mjs";
import {hktReference, hookPreviewConfig, inspect, inspectDraft} from "./check-ink.mjs";

const read = path => JSON.parse(readFileSync(new URL("../config/"+path,import.meta.url),"utf8"));
const net=read("networks.json").inkMainnet;
const draft=read("gem-draft.json");
const coder=AbiCoder.defaultAbiCoder();
const check=(ok,message)=>{ if(!ok) throw Error(message); };
const addr=n=>getAddress(toBeHex(n,20));
const actors={launcher:addr(0x88888888888n),feeRecipient:addr(0xaa03)};
const placeholder="https://example.invalid/fork-only.json";
const abi=new Interface([
  "function launchOpen((string name,string symbol,string metadataURI,uint256 totalSupply,"+
  "(address quote,uint16 bps)[] markets,int24 tickSpacing,uint32 hookId,bytes hookConfig,"+
  "uint256 devBuyQuoteIn,uint256 minDevBuyTokensOut),(uint256 startFdvQuote,uint256 quoteSeed,"+
  "uint256 minQuoteSeed,uint256 launchTaxBuy,uint256 launchTaxSell,uint256 steadyTaxBps,"+
  "uint256 lockSeconds,(address to,uint256 amount,bytes data)[] allocations)) payable returns(uint256,address,bytes32)"
]);
const fn=abi.getFunction("launchOpen");

// Ink eth_getBlockByNumber and eth_call at one pinned block. Reproduce via
// getSlot0(USDC_HKT), Factory V3 getters and previewLaunch(config,false,1).
const historical={
  block:65129447, blockHash:"0x72401ef86101b3f9ecfe481ef98d59cee7c0161ec7c59f52ec90586a349a3238",
  time:"2026-12-30T10:50:58.000Z", hktSqrtPriceX96:"894267387179730871132475913381647070",
  hookit:{minimumPoolBps:1000,defaultHookId:12,launchFeeETH:"0.0005",previewMaxFeeBps:500,pairs:{HKT:true}}
};

function reviewQuote(report) {
  check(net.chainId===57073 && net.enabled===false &&
    getAddress(net.openFactory)==="0x30889B9CFd9AdCDd1aF95EBA34EFce855ED55A97" &&
    getAddress(net.openHook)==="0x8C7bcD647CC0A0fC98bee8574D602Be5BC9b7fFf" &&
    getAddress(net.hkt)==="0xcf010BA185Fd6ee6027b141e2C32614D673f8258" &&
    getAddress(net.usdc)==="0x2D270e6886d130D724215A266106e6832161EAEd" &&
    HKT_POOL==="0xf0b0751f8b4cc7778bd8238a1eeb50537137a82b0c78161b4a812c6a2216dbed",
    "Review Ink network, factory, hook or USDC/HKT pool changes");
  const {block,blockHash,time,hktSqrtPriceX96,hookit}=report;
  const timestamp=Date.parse(time);
  check(Number.isSafeInteger(block) && block>0 && /^0x[0-9a-f]{64}$/i.test(blockHash) &&
    !/^0x0+$/i.test(blockHash) && Number.isFinite(timestamp) && new Date(timestamp).toISOString()===time,
    "Missing block identity or timestamp");
  check(hookit?.pairs?.HKT===true && hookit.minimumPoolBps===1000 && hookit.defaultHookId===12 &&
    hookit.previewMaxFeeBps===draft.baseFeeBps+draft.hookTaxBps && hookit.launchFeeETH===historical.hookit.launchFeeETH,
    "Review changed quote permission, LP minimum, hook or fees");
  const policy=inspectDraft(draft,hookit.minimumPoolBps);
  check(policy.illustrativeSeedUsdc==="150","Revisit the synthetic seed fixture");
  check(typeof hktSqrtPriceX96==="string" && /^[1-9][0-9]{0,38}$/.test(hktSqrtPriceX96) &&
    BigInt(hktSqrtPriceX96)<(1n<<128n),"Missing or invalid raw HKT spot for HktRouteTest");
  const reference=hktReference(BigInt(hktSqrtPriceX96),policy);
  if(report!==historical) {
    check(report.chainId===57073 && report.status==="BLOCKED" && report.mode==="read-only" &&
      report.tokens?.HKT?.address===net.hkt && report.tokens.HKT.decimals===18 &&
      report.tokens?.USDC?.address===net.usdc && report.tokens.USDC.decimals===6,
      "Expected read-only Ink preflight");
    const age=Date.now()-timestamp;
    check(age>=0 && age<180000,"Stale or future quote. Rerun the public checks and verify the clock");
    check(Object.entries(reference).every(([k,v])=>report.hktReference?.[k]===v),
      "HKT reference does not match the preflight");
  }
  return {policy,reference,snapshot:{block,blockHash,time,hktSqrtPriceX96,pool:HKT_POOL,
    minimumPoolBps:hookit.minimumPoolBps,defaultHookId:hookit.defaultHookId,previewMaxFeeBps:hookit.previewMaxFeeBps,
    launchFeeWei:parseEther(hookit.launchFeeETH).toString()}};
}

export function prepareHkt({devIssuer=false,zeroSeed=false,report=historical}={}) {
  check(typeof devIssuer==="boolean","Select exactly one synthetic issuer");
  check(typeof zeroSeed==="boolean","Select an explicit boolean for zeroSeed");
  const {policy,reference:baseline,snapshot}=reviewQuote(report);
  // Validate the original quote first. A zero seed still needs the HKT spot for FDV.
  const reference=zeroSeed ? {...baseline,illustrativeSeedUsdc:"0",illustrativeSeedHkt:"0"} : baseline;
  const issuer=devIssuer ? actors.feeRecipient : actors.launcher;
  const params={
    name:draft.name,symbol:draft.symbol,metadataURI:placeholder,totalSupply:String(parseEther(policy.totalSupply)),
    markets:[{quote:policy.quoteToken,bps:10000}],tickSpacing:60,hookId:0,hookConfig:hookPreviewConfig(draft),
    devBuyQuoteIn:"0",minDevBuyTokensOut:"0"
  };
  const terms={
    startFdvQuote:String(parseEther(reference.startFdvQuoteHkt)),quoteSeed:String(parseEther(reference.illustrativeSeedHkt)),
    minQuoteSeed:"0",launchTaxBuy:"0",launchTaxSell:"0",steadyTaxBps:"0",lockSeconds:"0",
    allocations:[{to:actors.launcher,amount:String(parseEther(policy.miningReserve)),data:"0x"}]
  };
  const args=[params,terms];
  const callHash=keccak256(abi.encodeFunctionData(fn,args));
  // Identical calldata can name different creators. Bind the outside context
  // in a separate review digest. This is not an Ethereum transaction hash.
  const reviewHash=keccak256(coder.encode(
    ["uint256","address","address","address","address","address","uint256","bytes32","uint160","uint32","bytes32"],
    [net.chainId,net.openFactory,net.openHook,issuer,actors.feeRecipient,actors.launcher,snapshot.launchFeeWei,
      snapshot.blockHash,snapshot.hktSqrtPriceX96,snapshot.defaultHookId,callHash]));
  return {
    status:"BLOCKED",mode:report===historical?"historical-fixture":"public-preflight-fixture",
    executable:false,approvedSeedUsdc:null,syntheticActorsOnly:true,chainId:net.chainId,
    factory:net.openFactory,previewHook:net.openHook,snapshot,reference,
    roles:{
      scenario:devIssuer?"dev-issuer":"deployer-issuer",issuer,hookitCreator:issuer,
      gameFeeRecipient:actors.feeRecipient,creatorMatchesGameRecipient:issuer===actors.feeRecipient,
      deployer:actors.launcher,miningAllocationRecipient:actors.launcher
    },
    funding:{
      balancesVerified:false,seedMode:zeroSeed?"zero-seed":"illustrative-150-usdc",
      hktApprovalRequired:!zeroSeed,hktSeedPayer:zeroSeed?null:issuer,
      issuerFundsHktAndLaunchFee:zeroSeed?null:issuer,
      launchFeePayer:issuer,requiresEthForLaunch:true,
      launchGasPayer:issuer,deploymentGasPayer:actors.launcher,
      distinctGasPayers:[...new Set([issuer,actors.launcher])]
    },
    feeBps:{basePreview:policy.assumedBaseFeeBps,hook:policy.hookTaxBps,autoBurn:100,deepen:100,creator:200},
    launchOpen:{params,terms},
    hashes:{signature:fn.format(),selector:fn.selector,signatureHash:id(fn.format()),
      configHash:keccak256(params.hookConfig),argumentsHash:keccak256(coder.encode(fn.inputs,args)),callHash,reviewHash},
    blockers:[
      "Synthetic participants only. This report never authorizes a launch or a transfer.",
      ...(zeroSeed ? [
        "Zero HKT seed and zero dev buy. No HKT approval is needed in this fixture. The ETH launch fee and gas still apply.",
        "A GEM sale before the first buy or additional HKT liquidity may revert or return no HKT. Test both directions before opening mining."
      ] : ["150 USDC is a fixture, not an approved seed or the HKT deposited. Confirm actual funding, bounds and custody."]),
      report===historical?"Historical quote. It must not be used for a live launch.":"Block spot is indicative only. Recheck liquidity and quotes before any decision.",
      "The .invalid metadata URI is a placeholder. Publish and check the final name, symbol, content digest and availability.",
      "Verify ETH gas separately for issuance and deployment. The launch fee and synthetic ETH balances are not gas estimates.",
      devIssuer?"Confirm the Dev issuer, Creator credit and separate 90,000 GEM delivery to Deployer in a fresh fork."
        :"Creator credit goes to Deployer. This does not meet the Dev payout target.",
      "Review zero minQuoteSeed, lockSeconds and default hook selection, then verify launch permissions and fee preview.",
      ...policy.missing, "Independent review and explicit release approval remain outstanding."
    ]
  };
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const flags=process.argv.slice(2);
  try {
    check(new Set(flags).size===flags.length && flags.every(f=>["--dev-issuer","--zero-seed","--current","--strict"].includes(f)),
      "Use --dev-issuer, --zero-seed, --current and --strict at most once each");
    const report=flags.includes("--current") ? await inspect() : historical;
    console.log(JSON.stringify(prepareHkt({devIssuer:flags.includes("--dev-issuer"),zeroSeed:flags.includes("--zero-seed"),report}),null,2));
    if(flags.includes("--strict")) process.exitCode=2;
  } catch(error) {
    console.error(JSON.stringify({status:"BLOCKED",error:error.message.slice(0,300)}));
    process.exitCode=1;
  }
}
