import files from "civicwire:assets";
import { createMonitor } from "../lib/area-feed.mjs";
import { handle } from "../lib/http.mjs";

// Store public newsroom data only. Device notification preferences stay on-device.
let getFeed;
function edgeStorage(origin, areaId) {
  const suffix = areaId === "national" ? "" : "/" + encodeURIComponent(areaId);
  const key = new Request(new URL("/_civicwire/feed-cache-v1"+suffix,origin));
  return {
    async read() { return (await globalThis.caches?.default?.match(key))?.json(); },
    async write(value) {
      await globalThis.caches?.default?.put(key,new Response(JSON.stringify(value),{
        headers:{"content-type":"application/json","cache-control":"public, max-age=2592000"},
      }));
    },
  };
}

export default {
  async fetch(request,env,ctx) {
    if (!getFeed) {
      const origin = new URL(request.url).origin;
      getFeed = createMonitor(key => edgeStorage(origin,key));
    }
    return handle(request,{
      getFeed,
      waitUntil: promise => ctx.waitUntil(promise),
      asset(path) {
        const file = files[path];
        if (!file) return null;
        return file.encoding === "text" ? file.content : Uint8Array.from(atob(file.content), c => c.charCodeAt(0));
      },
    });
  },
};
