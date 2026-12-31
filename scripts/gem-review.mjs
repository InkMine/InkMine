// Selected rehearsal terms and content checks only. No wallet or transaction serialization.
import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {pathToFileURL} from "node:url";
import {prepareHkt} from "./prepare-hkt.mjs";

const read=file=>readFileSync(new URL("../"+file,import.meta.url));
const selected=JSON.parse(read("config/gem-rehearsal.json"));
const expected={mode:"rehearsal",pair:"GEM/HKT",quoteSeedRaw:"0",minQuoteSeedRaw:"0",devBuyQuoteIn:"0",
  combinedFeeBps:500,miningStartsPaused:true,requireVerifiedSellDepth:true,
  metadataCandidate:"https://inkmine.ink/assets/gem-metadata.json"};
const sha256=b=>createHash("sha256").update(b).digest("hex");
const metadata=JSON.parse(read("config/gem-metadata.draft.json"));
const json=Buffer.from(JSON.stringify(metadata,null,2)+"\n");
const png=read("frontend/assets/gem-icon.png");
const assert=ok=>{if(!ok)throw Error("Review the GEM scenario and content before proceeding");};
const flags={status:"BLOCKED",readOnly:true,executable:false,authorizeIssuance:false,openMining:false};

function checkContent(){
  assert(isDeepStrictEqual(selected,expected) &&
    metadata.name==="Gem" && metadata.symbol==="GEM" &&
    metadata.external_url==="https://inkmine.ink/" && metadata.image==="https://inkmine.ink/assets/gem-icon.png" &&
    png.subarray(0,8).toString("hex")==="89504e470d0a1a0a");
}

export function gemScenario(report,plan=selected){
  checkContent();
  assert(isDeepStrictEqual(plan,expected));
  const r=prepareHkt({devIssuer:true,zeroSeed:true,report});
  const {params,terms}=r.launchOpen;
  const {basePreview,hook,autoBurn,deepen,creator}=r.feeBps;
  assert(r.executable===false && r.syntheticActorsOnly && !r.funding.hktApprovalRequired &&
    r.funding.requiresEthForLaunch && r.roles.creatorMatchesGameRecipient &&
    terms.quoteSeed===plan.quoteSeedRaw && terms.minQuoteSeed===plan.minQuoteSeedRaw &&
    params.devBuyQuoteIn===plan.devBuyQuoteIn && params.minDevBuyTokensOut==="0" &&
    basePreview===100 && hook===400 && autoBurn===100 && deepen===100 && creator===200 &&
    basePreview+hook===plan.combinedFeeBps && r.snapshot.previewMaxFeeBps===plan.combinedFeeBps);
  return {...flags,...plan,syntheticDevIssuer:true,reviewHash:r.hashes.reviewHash,
    quoteBlock:r.snapshot.block,indicativeHktPerGem:r.reference.hktPerGem,
    indicativeStartFdvQuoteRaw:terms.startFdvQuote,token:"GEM",totalSupply:"100000",lpGem:"10000",
    miningReserveGem:"90000",targetPriceUsdc:"4",hktApprovalRequired:false,launchFeeStillRequired:true,
    feeBps:r.feeBps,metadataSha256:sha256(json),imageSha256:sha256(png),
    sellChecksGem:["0.9","4.5","9"],
    note:"Synthetic Dev rehearsal with placeholder URI. Requote and check actual terms before a separate decision."};
}

// Call only in an existing local staging directory. Never replace a file or publish it.
export function stageMetadata(assetsDir) {
  checkContent();
  writeFileSync(join(assetsDir,"gem-metadata.json"),json,{flag:"wx"});
  return sha256(json);
}

export async function checkGemMetadata(fetchImpl=globalThis.fetch){
  checkContent();
  async function verify(url,bytes,mime){
    const row={url,sha256:sha256(bytes),verified:false};
    try{
      const res=await fetchImpl(url,{redirect:"error",cache:"no-store",credentials:"omit",
        signal:AbortSignal.timeout(9500)});
      row.httpStatus=res.status;
      if(res.status!==200 || res.redirected || res.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!==mime){
        await res.body?.cancel();return row;
      }
      // Stop at the first unexpected byte. Never persist a remote response.
      let pos=0;
      for await(const chunk of res.body){
        if(pos+chunk.length>bytes.length || !bytes.subarray(pos,pos+chunk.length).equals(chunk))return row;
        pos+=chunk.length;
      }
      row.verified=pos===bytes.length;
    }catch{row.unavailable=true;}
    return row;
  }
  const [document,image]=await Promise.all([
    verify(selected.metadataCandidate,json,"application/json"),verify(metadata.image,png,"image/png")
  ]);
  return {...flags,document,image,contentVerified:document.verified && image.verified};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try{
    assert(process.argv.length===2);
    const report=await checkGemMetadata();
    console.log(JSON.stringify(report,null,2));
    process.exitCode=report.contentVerified?0:2;
  }catch{console.error("GEM metadata check unavailable");process.exitCode=1;}
}
