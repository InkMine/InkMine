// Windows console launcher. The Foundry CLI owns the terminal while importing.
// This program only reads the menu choice. No key or password is passed via argv or stdin pipes.
import {createHash} from "node:crypto";
import {readFileSync,existsSync} from "node:fs";
import {join} from "node:path";
import {createInterface} from "node:readline/promises";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {home,initAccounts,accountInventory,roles,verifyUnlockedAddress} from "./ink-accounts.mjs";
import {inspectDraft} from "./check-ink.mjs";

const draft=JSON.parse(readFileSync(new URL("../config/gem-draft.json",import.meta.url),"utf8"));
const cast=join(home,"..","bin","cast-1.7.1.exe");
const keyDir=join(home,"keystores");
const bin=join(home,"..","bin");
const digest="b2541a63789931fc4c170e2502c16c3be259f2da4daba1a8d05ea5cfa7729baa";
function verify() {
  if(!existsSync(cast) || createHash("sha256").update(readFileSync(cast)).digest("hex")!==digest)
    throw Error("请核对 Windows 版 Foundry cast 1.7.1。");
  const {addresses:local,files}=accountInventory();
  inspectDraft({...draft,...local});
  console.table(Object.fromEntries(Object.entries(roles).map(([role,field])=>[role,{
    "公开地址":local[field]??"未配置",
    "本机状态":role==="dev"?"仅收款，无需导入":files[role]==="no local keystore"?"未导入":"加密文件存在，待解锁核对"
  }])));
  return local;
}

function launch(choice,local) {
  const role=({1:"deployer",2:"owner",3:"keeper",5:"deployer",6:"owner",7:"keeper"})[choice];
  if (!role) throw Error("无效选项");
  const name="inkmine-"+role;
  const path=join(keyDir,name);
  // Only the Foundry binary receives terminal input. Do not inherit wallet or password variables.
  const env=Object.fromEntries(["SystemRoot","ProgramData","USERPROFILE","LOCALAPPDATA","TEMP","TMP","APPDATA"]
    .filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
  if (Number(choice)>=5) {
    if (!existsSync(path)) throw Error("此角色没有本机加密文件。");
    if (!local[roles[role]]) throw Error("请先填写此角色的公开地址。");
    console.log("本次仅核对 "+role+" 地址。请在 Foundry 提示下输入该钱包的解锁密码。不会签名或广播。");
    // Let Foundry prompt on the real terminal. Its only normal stdout is the public address.
    const result=spawnSync(cast,["wallet","address","--keystore",path],
      {cwd:bin,env,stdio:["inherit","pipe","inherit"],encoding:"utf8",shell:false});
    if (result.status!==0) throw Error("未能完成解锁核对。文件保持原样，请勿重复导入。");
    const matched=verifyUnlockedAddress(local[roles[role]],result.stdout);
    console.log(role+" 核对成功，加密钱包对应 "+matched+"。未签名或广播。");
    return true;
  }
  if (existsSync(path)) throw Error("加密文件已存在，请选 5、6 或 7 核对。不会覆盖旧文件。");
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
  console.log("地址文件",file);
  if (process.argv[2]==="--check") return;
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error("请在本机独立终端运行。");
  if (process.argv[2]==="--verify-deployer" && process.argv.length===3) return launch("5",local);
  if (process.argv.length!==2) throw Error("无效选项");
  console.log("仅输入菜单编号。私钥只能在 Foundry 的隐藏提示中输入，不能填进地址文件。");
  console.log("1  导入部署钱包 Deployer     2  导入管理钱包 Owner（可保留在硬件钱包）");
  console.log("3  导入报价钱包 Keeper       4  用记事本填写公开地址（含 Dev）     0  退出");
  console.log("5  核对 Deployer 地址        6  核对 Owner 地址        7  核对 Keeper 地址");
  const ui=createInterface({input:process.stdin,output:process.stdout});
  const choice=(await ui.question("选择编号 > ")).trim();
  ui.close();
  if (choice==="0") return;
  if (choice==="4") {
    const r=spawnSync(join(process.env.SystemRoot,"System32","notepad.exe"),[file],{shell:false});
    if (r.error) throw Error("打开记事本失败。");
  } else if (["1","2","3","5","6","7"].includes(choice)) {
    if (launch(choice,local)) return;
  }
  else throw Error("请输入编号");
  verify();
  console.log("导入后可用 5、6 或 7 解锁核对。未签署或发送交易。");
}

if(process.argv[1]===fileURLToPath(import.meta.url)) main().catch(error=>{
  console.error(error.message);
  process.exitCode=1;
});
