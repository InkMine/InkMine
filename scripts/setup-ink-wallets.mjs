// Windows console launcher. The Foundry CLI owns the terminal while importing.
// This program only reads the menu choice. No key or password is passed via argv or stdin pipes.
import {createHash} from "node:crypto";
import {readFileSync,existsSync} from "node:fs";
import {join} from "node:path";
import {createInterface} from "node:readline/promises";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {home,initAccounts,localRoles} from "./ink-accounts.mjs";
import {inspectDraft} from "./check-ink.mjs";

const draft=JSON.parse(readFileSync(new URL("../config/gem-draft.json",import.meta.url),"utf8"));
const cast=join(home,"..","bin","cast-1.7.1.exe");
const keyDir=join(home,"keystores");
const bin=join(home,"..","bin");
const digest="b2541a63789931fc4c170e2502c16c3be259f2da4daba1a8d05ea5cfa7729baa";
function verify() {
  if(!existsSync(cast) || createHash("sha256").update(readFileSync(cast)).digest("hex")!==digest)
    throw Error("请核对 Windows 版 Foundry cast 1.7.1。");
  const local=localRoles();
  inspectDraft({...draft,...local});
  return local;
}

function launch(choice) {
  const role=({1:"deployer",2:"owner",3:"keeper"})[choice];
  if (!role) throw Error("无效选项");
  const name="inkmine-"+role;
  if (existsSync(join(keyDir,name))) throw Error("此角色已导入，已停止以防覆盖。");
  // Only the Foundry binary receives terminal input. Do not inherit wallet or password variables.
  const env=Object.fromEntries(["SystemRoot","USERPROFILE","LOCALAPPDATA","TEMP","TMP","APPDATA"]
    .filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
  console.log("即将打开 Foundry 的隐藏输入。确认角色为 "+role+"。仅使用未泄露的新钱包。");
  const r=spawnSync(cast,["wallet","import",name,"--keystore-dir",keyDir,"--interactive"],
    {cwd:bin,env,stdio:"inherit",shell:false});
  if (r.status!==0) throw Error("导入已取消或未完成。");
  if(!existsSync(join(keyDir,name))) throw Error("未找到预期的加密钱包文件。");
}

async function main(){
  if (process.platform!=="win32") throw Error("This helper requires Windows.");
  const file=initAccounts();
  const local=verify();
  console.table(local);
  console.log("地址文件",file);
  if (process.argv[2]==="--check") return;
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.argv.length!==2) throw Error("请在本机独立终端运行。");
  console.log("仅输入菜单编号。私钥只能在 Foundry 的隐藏提示中输入，不能填进地址文件。");
  console.log("1  导入部署钱包 Deployer     2  导入管理钱包 Owner（可保留在硬件钱包）");
  console.log("3  导入报价钱包 Keeper       4  用记事本填写公开地址（含 Dev）     0  退出");
  const ui=createInterface({input:process.stdin,output:process.stdout});
  const choice=(await ui.question("选择编号 > ")).trim();
  ui.close();
  if (choice==="0") return;
  if (choice==="4") {
    const r=spawnSync(join(process.env.SystemRoot,"System32","notepad.exe"),[file],{shell:false});
    if (r.error) throw Error("打开记事本失败。");
  } else if (["1","2","3"].includes(choice)) launch(choice);
  else throw Error("请输入编号");
  console.table(verify());
  console.log("仅核对地址。未签署或发送交易。");
}

if(process.argv[1]===fileURLToPath(import.meta.url)) main().catch(error=>{
  console.error(error.message);
  process.exitCode=1;
});
