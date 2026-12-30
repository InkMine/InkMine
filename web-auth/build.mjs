import { build } from "esbuild";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { siteNotices } from "./licenses.mjs";

export async function buildEmailWallet(outfile) {
  const { metafile } = await build({
    absWorkingDir: fileURLToPath(new URL(".", import.meta.url)),
    entryPoints: ["privy.jsx"], metafile: true,
    platform: "browser", format: "esm", target: "es2022",
    bundle: true, minify: true, legalComments: "eof",
    define: {"process.env.NODE_ENV": '"production"'},
    outfile: path.resolve(outfile),
  });
  await writeFile(path.join(path.dirname(outfile), "licenses.txt"), siteNotices(metafile), "utf8");
}
