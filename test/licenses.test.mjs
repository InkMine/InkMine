import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dependencyNotices, siteNotices } from "../web-auth/licenses.mjs";

// Small local npm fixtures let the default suite run without the optional wallet SDK.
function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "inkmine-notices-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const root = path.join(tmp,"web-auth");
  const packages = {};
  const inputs = { "privy.jsx":{bytesInOutput:40}, "session.mjs":{bytesInOutput:20} };
  const metafile = { outputs:{ "privy.js":{ inputs } } };
  function add(key, files, {version="1.0.0", license="MIT", bytes=10} = {}) {
    const name = key.split("node_modules/").at(-1);
    const dir = path.join(root,key);
    fs.mkdirSync(dir,{recursive:true});
    packages[key] = {version,license};
    fs.writeFileSync(path.join(dir,"package.json"),JSON.stringify({name,version,license}));
    for (const [file,content] of Object.entries(files)) fs.writeFileSync(path.join(dir,file),content);
    fs.writeFileSync(path.join(root,"package-lock.json"),JSON.stringify({packages}));
    inputs[key+"/index.js"] = {bytesInOutput:bytes};
  }
  return {root, inputs, metafile, add, generate:()=>dependencyNotices(metafile,root)};
}

test("notices follow emitted files, distinguish nested versions and merge identical terms", t => {
  const {add,generate,inputs,root} = fixture(t);
  add("node_modules/example", {"LICENSE":"Shared terms\n", "NOTICE.txt":"Credit retained"});
  add("node_modules/example/node_modules/@test/tool", {"LICENCE.md":"Shared terms\r\n"});
  add("node_modules/@test/tool", {"LICENSE-MIT":"Different terms"}, {version:"2.0.0"});
  add("node_modules/unused", {"LICENSE":"Not bundled"}, {bytes:0});
  inputs["node_modules/example/extra.js"] = {bytesInOutput:9};
  const value = generate();
  assert.match(value,/example@1\.0\.0/);
  assert.match(value,/@test\/tool@1\.0\.0/);
  assert.match(value,/@test\/tool@2\.0\.0/);
  assert.equal(value.split("Shared terms").length,2);
  assert.ok(value.includes("Credit retained") && value.includes("Different terms"));
  assert.ok(!value.includes(root));
  assert.doesNotMatch(value,/Not bundled|node_modules|unused/);
  assert.equal(generate(),value);
});

test("unrecognized dependencies, missing notices and lockfile drift stop the build", t => {
  const {add,generate,inputs,root} = fixture(t);
  add("node_modules/example", {});
  assert.throws(generate,/Missing license/);
  add("node_modules/example", {"LICENSE":"Terms"});
  inputs["node_modules/unknown/entry.js"] = {bytesInOutput:1};
  assert.throws(generate,/Unrecognized dependency/);
  delete inputs["node_modules/unknown/entry.js"];
  fs.writeFileSync(path.join(root,"node_modules/example/package.json"),
    JSON.stringify({name:"example",version:"2.0.0"}));
  assert.throws(generate,/differs from lockfile/);
});

test("only reviewed versions may use declared license terms without a separate file", t => {
  const {add,generate,root} = fixture(t);
  fs.writeFileSync(path.join(root,"../LICENSE"),"MIT License\n\nCopyright Example\n\nPermission is hereby granted");
  add("node_modules/uint8arrays", {}, {version:"3.1.1"});
  const text = generate();
  assert.match(text,/uint8arrays@3\.1\.1 \(MIT declared in package metadata\)/);
  assert.match(text,/Permission is hereby granted/);
  assert.doesNotMatch(text,/Copyright Example/);
  add("node_modules/uint8arrays", {}, {version:"3.1.2"});
  assert.throws(generate,/Missing license/);
});

test("the site ships both community agreements, project, font and browser notices", t => {
  const {add,metafile,root} = fixture(t);
  const read = relative => fs.readFileSync(new URL("../"+relative,import.meta.url),"utf8");
  for (const file of ["LICENSE","THIRD_PARTY_NOTICES.md","frontend/assets/ibmplexmono-OFL.txt","frontend/assets/spacegrotesk-OFL.txt"]) {
    const dest = path.join(root,"..",file);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,read(file));
  }
  add("node_modules/@reown/appkit", {"LICENSE.md":"REOWN COMMUNITY LICENSE AGREEMENT"});
  assert.throws(()=>siteNotices(metafile,root),/community license/);
  add("node_modules/@walletconnect/core", {"LICENSE.md":"WALLETCONNECT COMMUNITY LICENSE AGREEMENT"});
  const text = siteNotices(metafile,root);
  for (const term of ["Portions © 2025 Reown, Inc. All Rights Reserved","WALLETCONNECT COMMUNITY LICENSE AGREEMENT",
    "REOWN COMMUNITY LICENSE AGREEMENT","InkMine contributors","@adraffy/ens-normalize","IBM Plex Mono","Space Grotesk"]) {
    assert.ok(text.includes(term),term);
  }
  const html = read("frontend/index.html");
  assert.match(html,/id="emailNotices" hidden>Portions © 2025 Reown, Inc\. All Rights Reserved/);
  assert.ok(html.includes('href="./licenses.txt"'));
  assert.ok(read("scripts/porkbun.mjs").includes('"licenses.txt"'));
});
