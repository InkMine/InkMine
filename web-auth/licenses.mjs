import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const noticeFile = /^(?:licen[cs]e|copying|notice|copyright(?:notice)?)(?:[-.](?:txt|md|apache|mit|mpl))?$/i;
const packagePath = /^(?:node_modules\/(?:@[\w.-]+\/)?[\w.-]+\/)+$/;

// These exact npm distributions declare their license but omit a standalone license file.
// Preserve the declared terms without inventing copyright holders or trusting arbitrary metadata.
const declarationOnly = new Map([
  ["uint8arrays@3.1.1", "MIT"],
  ["encode-utf8@1.0.3", "MIT"],
  ["@solana-program/system@0.16.0", "Apache-2.0"],
  ["@solana-program/token@0.16.1", "Apache-2.0"],
]);

function readText(file) {
  const text = fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n").trim();
  if (!text || /[\0\uFFFD]/.test(text)) throw Error("Missing or invalid license text");
  return text;
}

function emittedPackages(metafile, lock) {
  const owners = new Map();
  const paths = Object.keys(lock.packages).filter(Boolean).sort((a,b) => b.length - a.length);
  for (const output of Object.values(metafile.outputs)) {
    for (const [input, {bytesInOutput}] of Object.entries(output.inputs)) {
      if (!bytesInOutput) continue;
      const source = input.replaceAll("\\", "/");
      if (!source.startsWith("node_modules/")) {
        if (source === "privy.jsx" || source === "session.mjs") continue;
        throw Error("Unrecognized email bundle input");
      }
      const key = paths.find(k => source.startsWith(k + "/"));
      if (!key || !packagePath.test(key + "/") || key.split("/").some(p => p === "." || p === ".."))
        throw Error("Unrecognized dependency in email bundle");
      if (!owners.has(key)) owners.set(key, new Set());

      // Phosphor also ships compiled Lit files inside its dist/ tree without separate manifests.
      // Their source headers specify Google's BSD-3-Clause. Include the installed Lit notice too.
      const nested = source.slice(key.length).match(/\/node_modules\/\.pnpm\/[^/]+@([\d.]+)\/node_modules\/(@lit\/reactive-element|lit-element|lit-html)\//);
      if (nested) {
        const [, version, name] = nested;
        const lit = "node_modules/" + name;
        if (lock.packages[lit]?.license !== "BSD-3-Clause") throw Error("Check bundled Lit notices");
        if (!owners.has(lit)) owners.set(lit, new Set());
        owners.get(lit).add(name + "@" + version + " (bundled by Phosphor)");
      }
    }
  }
  if (!owners.size) throw Error("Email bundle contains no dependency notices");
  return owners;
}

export function dependencyNotices(metafile, directory = here) {
  const root = fs.realpathSync(directory);
  const lock = JSON.parse(readText(path.join(root, "package-lock.json")));
  const owners = emittedPackages(metafile, lock);
  const groups = new Map();
  function add(text, label) {
    if (!groups.has(text)) groups.set(text, new Set());
    groups.get(text).add(label);
  }
  for (const key of [...owners.keys()].sort()) {
    const folder = path.join(root, key);
    if (!fs.realpathSync(folder).startsWith(path.join(root, "node_modules") + path.sep))
      throw Error("Dependency outside local installation");
    const version = lock.packages[key].version;
    const name = key.split("node_modules/").at(-1);
    const label = name + "@" + version;
    const pkg = JSON.parse(readText(path.join(folder, "package.json")));
    if (!/^[\w.+-]+$/.test(version) || pkg.name !== name || pkg.version !== version)
      throw Error("Installed package differs from lockfile");
    const files = fs.readdirSync(folder).filter(file => noticeFile.test(file)).sort();
    if (!files.length) {
      const license = declarationOnly.get(label);
      if (!license || license !== pkg.license || license !== lock.packages[key].license)
        throw Error("Missing license file for " + label);
      const terms = license === "MIT"
        ? readText(path.join(root, "../LICENSE")).replace(/^Copyright .*\n\n/m, "")
        : readText(path.join(root, "../lib/forge-std/LICENSE-APACHE"));
      add(terms, label + " (" + license + " declared in package metadata)");
      continue;
    }
    for (const file of files) {
      const location = path.join(folder, file);
      if (!fs.lstatSync(location).isFile()) throw Error("Invalid license file for " + label);
      const text = readText(location);
      add(text, label);
      for (const extra of owners.get(key)) add(text, extra);
    }
  }
  return [...groups].map(([text, labels]) => [...labels].sort().join("\n") + "\n\n" + text)
    .sort().join("\n\n" + "-".repeat(72) + "\n\n");
}

export function siteNotices(metafile, directory = here) {
  const project = path.resolve(directory, "..");
  const read = relative => readText(path.join(project, relative));
  const ethers = read("THIRD_PARTY_NOTICES.md").match(/```text\n(MIT License\n[\s\S]+?)\n```/)?.[1];
  if (!ethers) throw Error("Missing ethers license notices");
  const thirdParty = dependencyNotices(metafile, directory);
  for (const heading of ["REOWN COMMUNITY LICENSE AGREEMENT", "WALLETCONNECT COMMUNITY LICENSE AGREEMENT"]) {
    if (!thirdParty.includes(heading)) throw Error("Check community license agreements");
  }
  return [
    "InkMine — Licenses and notices", read("LICENSE"),
    "Browser library and its dependencies", ethers,
    "Ink logo and avatar from the Ink brand kit\nhttps://docs.inkonchain.com/work-with-ink/brand-kit\n" +
      "USDC SVG from Cryptocurrency Icons\nhttps://github.com/spothq/cryptocurrency-icons/blob/master/svg/color/usdc.svg",
    "IBM Plex Mono", read("frontend/assets/ibmplexmono-OFL.txt"),
    "Space Grotesk", read("frontend/assets/spacegrotesk-OFL.txt"),
    "Email wallet dependencies\nPortions © 2025 Reown, Inc. All Rights Reserved", thirdParty,
  ].join("\n\n") + "\n";
}
