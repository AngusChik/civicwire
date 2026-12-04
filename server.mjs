import { createServer } from "node:http";
import { readFile, mkdir, writeFile, rename, readdir, stat, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createMonitor } from "./lib/area-feed.mjs";
import { handle } from "./lib/http.mjs";

const data = new URL("./.sites-runtime/", import.meta.url);
async function pruneAreaFiles() {
  const names = (await readdir(data)).filter(name => name.startsWith("area-v1-") && name.endsWith(".json"));
  if (names.length <= 24) return;
  const files = await Promise.all(names.map(async name => {
    const file = new URL(name,data);
    const info = await stat(file).catch(() => null);
    return {file,time:info?.mtimeMs || 0};
  }));
  for (const {file} of files.sort((a,b) => b.time-a.time).slice(24)) {
    await unlink(file).catch(error => { if (error.code !== "ENOENT") throw error; });
  }
}
const getFeed = createMonitor(key => {
  const filename = key === "national" ? "feed-v1.json" : `area-v1-${Buffer.from(key).toString("base64url")}.json`;
  const cache = new URL(filename,data);
  return {
    async read() {
      try { return JSON.parse(await readFile(cache,"utf8")); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
    },
    async write(state) {
      await mkdir(data,{recursive:true});
      const temporary = new URL(`feed-${randomUUID()}.tmp`,data);
      await writeFile(temporary,JSON.stringify(state));
      await rename(temporary,cache);
      if (key !== "national") await pruneAreaFiles();
    },
  };
});
const host = process.env.CIVICWIRE_HOST || "127.0.0.1";
const port = Number(process.env.PORT || 4195);
const directory = new URL("./public/",import.meta.url);
const server = createServer(async (req,res) => {
  try {
    const url = new URL(req.url,"http://localhost");
    const reply = await handle(new Request(url,{method:req.method}),{
      getFeed,
      waitUntil(promise) { promise.catch(error => console.error(error.message)); },
      async asset(path) {
        try { return await readFile(new URL(path.slice(1),directory)); }
        catch (error) { if (error.code === "ENOENT" || error.code === "EISDIR") return null; throw error; }
      },
    });
    res.writeHead(reply.status,Object.fromEntries(reply.headers));
    res.end(Buffer.from(await reply.arrayBuffer()));
  } catch (error) {
    console.error("Civicwire request failed",error.message);
    res.writeHead(500,{"content-type":"text/plain"}).end("This request could not be completed.");
  }
});
server.listen(port,host,() => console.log(`Civicwire listening at http://${host}:${server.address().port}`));
