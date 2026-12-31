// Fixed terms for the approved direct Open V3 GEM/HKT launch. No wallet or RPC here.
import {readFileSync} from "node:fs";
import {AbiCoder, Interface, getAddress, keccak256, parseEther, toQuantity} from "ethers";
import {prepareHkt} from "./prepare-hkt.mjs";
const coder=AbiCoder.defaultAbiCoder();
const spec="tuple(uint16,uint256,uint256,tuple(uint32,uint16,bytes)[])";
const raw=JSON.parse(readFileSync(new URL("../config/gem-metadata.draft.json",import.meta.url)));
const {name,symbol,description,image,twitter,website,github}=raw;
export const info=Object.freeze({name,symbol,description,image,twitter,website,github});
export const metadataURI="data:application/json;base64,"+Buffer.from(JSON.stringify(info)).toString("base64");
export const duration=600,extraBps=1500,hookId=12;
export const approvedFee=500000000000000n;
export const plan=prepareHkt({devIssuer:true,zeroSeed:true});
const abi=new Interface(["function "+plan.hashes.signature+" payable returns(uint256,address,bytes32)"]);
const [header]=coder.decode([spec],plan.launchOpen.params.hookConfig);
const [version,base,vest,plugins]=header;
const expected=(400n<<7n)|(1n<<4n)|(5000n<<55n)|(1n<<111n)|(1n<<112n)|(2500n<<113n)|(2500n<<129n);
if(version!==1n||base!==expected||vest!==0n||plugins.length!==0||metadataURI.length>512||
   plan.hashes.selector!=="0x5715d3c2"||BigInt(plan.snapshot.launchFeeWei)!==approvedFee||
   description!=="Gamified mining protocol on Ink. Stake & Burn $GEM to earn USDC from player deployments."||
   image!=="https://inkmine.ink/assets/gem-icon.png"||twitter!=="https://x.com/MineOnInk"||
   github!=="https://github.com/InkMine/InkMine"||website!=="https://inkmine.ink/"||name!=="Gem"||symbol!=="GEM")throw Error("GEM launch settings changed");
export const packed=base|1n|(BigInt(duration)<<23n)|(BigInt(extraBps)<<95n);
export const hookConfig=coder.encode([spec],[[1,packed,0,[]]]);
export const configHash=keccak256(hookConfig);
export function launchData(deployer,fdv){
 if(typeof fdv!=="bigint"||fdv<=0n)throw Error("Missing opening FDV");
 const p=[name,symbol,metadataURI,parseEther("100000"),[[plan.launchOpen.params.markets[0].quote,10000]],60,hookId,hookConfig,0,0];
 const terms=[fdv,0,0,0,0,0,0,[[getAddress(deployer),parseEther("90000"),"0x"]]];
 return abi.encodeFunctionData("launchOpen",[p,terms]);
}
export function decodeResult(data){
 const [id,token,pool]=abi.decodeFunctionResult("launchOpen",data);
 if(id===0n||BigInt(token)===0n||BigInt(pool)===0n)throw Error("Invalid simulated launch");
 return {id:String(id),token,pool};
}
export function unsigned(dev,deployer,fdv){
 if(getAddress(dev)===getAddress(deployer))throw Error("Roles must be separate");
 return {from:getAddress(dev),to:plan.factory,data:launchData(deployer,fdv),value:toQuantity(approvedFee)};
}
