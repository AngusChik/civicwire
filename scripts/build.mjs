import { build } from "esbuild";
import { readdir, readFile, mkdir, copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../",import.meta.url));
const directory = path.join(root,"public");
const files = {};
for (const relative of await readdir(directory,{recursive:true})) {
  if (!path.extname(relative)) continue;
  const buffer = await readFile(path.join(directory,relative));
  const binary = /\.(ttf|woff2?|png|ico|webp|jpg)$/i.test(relative);
  files["/"+relative.split(path.sep).join("/")] = {
    encoding:binary ? "base64":"text", content:buffer.toString(binary ? "base64":"utf8"),
  };
}
if (!files["/dashboard.html"]) throw new Error("The dashboard is missing.");
await build({
  absWorkingDir:root, entryPoints:["worker/index.mjs"], outfile:"dist/server/index.js",
  bundle:true, format:"esm", platform:"browser", target:"es2022", logLevel:"info",
  plugins:[{name:"public-assets",setup(builder) {
    builder.onResolve({filter:/^civicwire:assets$/},() => ({path:"files",namespace:"assets"}));
    builder.onLoad({filter:/.*/,namespace:"assets"},() => ({contents:JSON.stringify(files),loader:"json"}));
  }}],
});
// The private hosting manifest is present only in the Sites checkout.
try {
  await mkdir(path.join(root,"dist/.openai"),{recursive:true});
  await copyFile(path.join(root,".openai/hosting.json"),path.join(root,"dist/.openai/hosting.json"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
