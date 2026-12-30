// Local address manifest. Only Foundry's interactive terminal may handle key input.
import {existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {getAddress} from "ethers";

export const home = join(homedir(),".inkmine","mainnet");
export const roles = {deployer:"launcher",owner:"owner",dev:"feeRecipient",keeper:"keeper"};
const envKey = name => "INK_"+name.toUpperCase()+"_ADDRESS";
const envName = dir => join(dir,".env");
const keyDir = dir => join(dir,"keystores");
const template = [
  "# InkMine 57073 | PUBLIC ADDRESSES ONLY. No private keys, passwords or seed phrases.",
  "# 只填 0x 开头的 42 位公开地址。不要写私钥、助记词或解锁密码。",
  "# Deployer 发行部署 / Owner 单签管理 / Dev 收款 / Keeper 报价",
  "# 请填写全部角色的公开地址。部分 Foundry 加密钱包不会保存公开地址。Dev 只填地址。",
  "INK_CHAIN_ID=57073",
  ...Object.keys(roles).map(role=>envKey(role)+"="), ""
].join("\n");

function regular(path,dir=false) {
  const s=lstatSync(path);
  if (s.isSymbolicLink() || (dir ? !s.isDirectory() : !s.isFile())) throw Error("Expected a local file or directory without links");
}

export function initAccounts(dir=home) {
  mkdirSync(dir,{mode:0o700,recursive:true});
  regular(dir,true);
  mkdirSync(keyDir(dir),{mode:0o700,recursive:true});
  regular(keyDir(dir),true);
  if (!existsSync(envName(dir))) writeFileSync(envName(dir),template,{mode:0o600,flag:"wx"});
  regular(envName(dir));
  return envName(dir);
}

function publicAddress(input,role) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(input)) throw Error("Expected a public 0x address for "+role);
  try { return getAddress(input); }
  catch { throw Error("Invalid address checksum for "+role); }
}

export function accountInventory(dir=home) {
  regular(dir,true);
  regular(envName(dir));
  regular(keyDir(dir),true);
  const fields = new Map();
  const allowed = ["INK_CHAIN_ID", ...Object.keys(roles).map(envKey)];
  for (const raw of readFileSync(envName(dir),"utf8").split(/\r?\n/)) {
    const line=raw.trim();
    if (!line || line.startsWith("#")) continue;
    const i=line.indexOf("="), k=line.slice(0,i);
    if (i<1 || !allowed.includes(k) || fields.has(k)) throw Error("Unknown or duplicate field. Only the public account template is supported.");
    fields.set(k,line.slice(i+1).trim());
  }
  if (fields.get("INK_CHAIN_ID")!=="57073") throw Error("Expected Ink chain 57073");
  const result={}, files={};
  for (const [role,field] of Object.entries(roles)) {
    const input=fields.get(envKey(role));
    let address=input ? publicAddress(input,role) : null;
    const path=join(keyDir(dir),"inkmine-"+role);
    files[role]=role==="dev" ? "receiving address" : "no local keystore";
    if (role!=="dev" && existsSync(path)) {
      regular(path);
      let file;
      try {file=JSON.parse(readFileSync(path,"utf8"));} catch {throw Error("Invalid encrypted account for "+role);}
      const c=file?.crypto ?? file?.Crypto;
      if (file?.version!==3 || typeof c?.ciphertext!=="string" || !/^[0-9a-f]{64}$/i.test(c.ciphertext)
          || !/^[0-9a-f]{64}$/i.test(c.mac ?? "") || !c.cipher || !c.kdf || !c.kdfparams || !c.cipherparams) {
        throw Error("Invalid encrypted V3 account for "+role);
      }
      // cast wallet import can omit address. An address supplied in the manifest
      // is a target for comparison, never evidence of control of this file.
      files[role]="encrypted, address not embedded";
      if (file.address!=null && file.address!=="") {
        if (typeof file.address!=="string") throw Error("Invalid account metadata for "+role);
        const keyAddress=publicAddress("0x"+file.address.replace(/^0x/,""),role);
        if (address && address!==keyAddress) throw Error("Address and account disagree for "+role);
        address=keyAddress;
        files[role]="encrypted, address metadata only";
      }
    }
    result[field]=address;
  }
  return {addresses:result,files};
}

export function localRoles(dir=home) {
  return accountInventory(dir).addresses;
}

export function verifyUnlockedAddress(expected,output) {
  const derived=publicAddress(String(output).trim(),"unlocked wallet");
  if (!expected) throw Error("请先在地址文件中填写此角色的公开地址。");
  if (publicAddress(expected,"configured wallet")!==derived) throw Error("解锁后的钱包与配置地址不符，请暂停使用并检查钱包角色。");
  return derived;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const args=process.argv.slice(2);
    if (args.length===1 && args[0]==="--init") console.log("Public address file",initAccounts());
    else if (args.length) throw Error("Usage: node scripts/ink-accounts.mjs [--init]");
    const {inspectDraft}=await import("./check-ink.mjs");
    const cfg=JSON.parse(readFileSync(new URL("../config/gem-draft.json",import.meta.url),"utf8"));
    const {addresses:local,files}=accountInventory();
    inspectDraft({...cfg,...local});
    for(const [role,field] of Object.entries(roles)) console.log(role,local[field]??"not configured",files[role]);
    console.log("Address check only. Signing and broadcasting are disabled.");
  } catch(error) {
    console.error(error.message);
    process.exitCode=1;
  }
}
