import test from "node:test";
import assert from "node:assert/strict";
import { createFeedService, mergeItems } from "../lib/feed.mjs";
import { handle } from "../lib/http.mjs";

const day = 86400000;
const epoch = Date.UTC(2026,10,23,12);
const seed = {
  id:"archive-peel",title:"Peel opens applications for shelter funding",url:"https://example.ca/peel",
  publishedAt:"2026-10-20",sourceId:"archive",source:"Peel Region",kind:"Official",level:"Federal",
  regions:["Mississauga","GTA"],summary:"Verified regional program details.",
};
const sources = [{id:"federal"},{id:"region"}];
const snapshot = {verifiedAt:new Date(epoch-day).toISOString(),items:[seed]};
function makeResult(time, successful = 2, items = []) {
  const checkedAt = new Date(time).toISOString();
  return {checkedAt,items,health:sources.map(({id},i) => ({id,checkedAt,ok:i<successful,count:i<successful ? items.length : 0}))};
}

test("first load displays the archive immediately and concurrent refreshes share the scan",async () => {
  let release;
  let scans = 0;
  const getFeed = createFeedService({sources,snapshot,now:() => epoch,collect:() => {
    scans++;
    return new Promise(resolve => {release = resolve;});
  }});
  const background = [];
  const initial = await getFeed({waitUntil:p => background.push(p)});
  assert.equal(initial.mode,"snapshot");
  assert.equal(initial.checkedAt,null);
  assert.equal(initial.refreshIntervalSeconds,5);
  const manual = getFeed({force:true});
  release(makeResult(epoch));
  await Promise.all(background);
  assert.equal((await manual).mode,"live");
  assert.equal((await getFeed()).refreshIntervalSeconds,300);
  assert.equal(scans,1);
});

test("a failed scan preserves discovered items, their IDs and the last successful timestamp",async () => {
  let time=epoch;
  let saved;
  const newItem = {...seed,id:"federal-a",url:"https://example.ca/a",sourceId:"federal",title:"New federal funding in London",publishedAt:"2026-11-23"};
  let result=makeResult(time,2,[newItem]);
  const config = {sources,snapshot,now:() => time,storage:{read:() => saved,write: v => {saved=v;}},collect:async () => result};
  const getFeed=createFeedService(config);
  const first=await getFeed();
  assert.equal(first.items[0].id,newItem.id);
  time+=day;
  result=makeResult(time,0);
  const recovered=await createFeedService(config)();
  assert.equal(recovered.mode,"partial");
  assert.equal(recovered.lastSuccessAt,first.lastSuccessAt);
  assert.deepEqual(recovered.items,first.items);
  assert.ok(recovered.health.every(row => !row.ok));
});

test("a direct funding notice and its tracking URL have a single stable archive entry",() => {
  const match={...seed,id:"live-1",url:seed.url+"?utm_source=rss",sourceId:"region",summary:"Syndicated snippet",regions:["Ontario"]};
  const merged=mergeItems([seed],[match]);
  assert.equal(merged.length,1);
  assert.equal(merged[0].id,seed.id);
  assert.equal(merged[0].summary,seed.summary);
  assert.deepEqual(merged[0].regions,["Mississauga","GTA","Ontario"]);
});

test("the HTTP entry points serve the dashboard and feed while keeping internal files private",async () => {
  const services={getFeed:async ({force}) => ({mode:"live",force}),asset:async key => key==="/dashboard.html"?"Dashboard":null};
  const call=(path,method) => handle(new Request("https://app.example"+path,{method}),services);
  assert.equal(await (await call("/")).text(),"Dashboard");
  assert.deepEqual(await (await call("/api/feed?refresh=1")).json(),{mode:"live",force:true});
  assert.equal((await call("/.openai/hosting.json")).status,404);
  assert.equal((await call("/api/feed","POST")).status,405);
  assert.equal(await (await call("/","HEAD")).text(),"");
});
