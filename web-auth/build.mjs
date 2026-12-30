import { build } from "esbuild";
import { fileURLToPath } from "node:url";

export async function buildEmailWallet(outfile) {
  await build({
    entryPoints: [fileURLToPath(new URL("./privy.jsx", import.meta.url))],
    platform: "browser", format: "esm", target: "es2022",
    bundle: true, minify: true, legalComments: "eof",
    define: {"process.env.NODE_ENV": '"production"'},
    outfile,
  });
}
