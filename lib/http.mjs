import { resolveArea } from "../public/coverage.mjs";

export const contentTypes = {
  html:"text/html; charset=utf-8", css:"text/css; charset=utf-8",
  js:"text/javascript; charset=utf-8", mjs:"text/javascript; charset=utf-8",
  webmanifest:"application/manifest+json", json:"application/json",
  svg:"image/svg+xml", png:"image/png", ico:"image/x-icon",
  ttf:"font/ttf", woff2:"font/woff2", txt:"text/plain; charset=utf-8",
};

export async function handle(request, {getFeed, asset, waitUntil}) {
  const url = new URL(request.url);
  if (!["GET","HEAD"].includes(request.method)) return new Response(null,{status:405,headers:{Allow:"GET, HEAD"}});
  const head = request.method === "HEAD";
  if (url.pathname === "/api/feed") {
    const params = url.searchParams;
    let area = null;
    if (["center","radius","broad"].some(key => params.has(key))) {
      const broad = params.get("broad");
      area = resolveArea(params.get("center"),params.get("radius"),broad !== "0");
      if (!area || (broad !== null && !["0","1"].includes(broad))) {
        return Response.json({error:"Choose a listed Canadian community and a supported coverage radius."},{status:400});
      }
    }
    const feed = await getFeed({area,force:params.get("refresh") === "1",waitUntil});
    return new Response(head ? null : JSON.stringify(feed),{headers:{"content-type":contentTypes.json,"cache-control":"no-store","x-content-type-options":"nosniff"}});
  }
  const path = url.pathname === "/" ? "/dashboard.html" : url.pathname;
  if (!/^\/(?:[\w.-]+\/)*[\w.-]+$/.test(path) || path.split("/").some(part => part.startsWith("."))) return new Response(null,{status:404});
  const value = await asset(path);
  if (!value) return new Response("Page not found",{status:404});
  return new Response(head ? null : value,{headers:{
    "content-type":contentTypes[path.split(".").pop()] || "application/octet-stream",
    "cache-control":"no-cache","x-content-type-options":"nosniff","referrer-policy":"strict-origin-when-cross-origin",
  }});
}
