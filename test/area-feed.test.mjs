import test from "node:test";
import assert from "node:assert/strict";
import {createMonitor} from "../lib/area-feed.mjs";
import {handle} from "../lib/http.mjs";
import {resolveArea} from "../public/coverage.mjs";
import {changeAlertScope, initialAlerts, observeFeed, deliverDue} from "../public/delivery.mjs";

const makeItem = (id,title,source = "Housing, Infrastructure and Communities Canada") => ({
  id,title,source,sourceId:"test",level:"Federal",kind:"Official",url:"https://example.ca/"+id,
  summary:"",regions:[],publishedAt:"2026-11-10",
});
const guelph = makeItem("g","Guelph, Ontario receives federal funding for a homelessness shelter");
const vancouver = makeItem("v","Vancouver, BC receives federal funding for supportive housing");
const national = makeItem("n","Canada-wide funding for homelessness services across Canada");
const checkedAt = new Date().toISOString();
function scanned(id,items) {
  return {items,checkedAt,health:[{id,ok:true,count:items.length,checkedAt}]};
}

test("the radius changes discovery and results while national scans and the broad toggle share caches",async () => {
  const queries = [];
  let globalScans = 0;
  const monitor = createMonitor(() => undefined,{
    nationalSources:[{id:"national"}],
    nationalCollector:async () => { globalScans++; return scanned("national",[national,vancouver]); },
    localSources:area => [{id:"local-"+area.center.id}],
    localCollector:async area => {
      queries.push([area.center.name,area.radiusKm]);
      return scanned("local-"+area.center.id,[guelph,vancouver]);
    },
    archive:{verifiedAt:checkedAt,items:[]},
  });
  const area = resolveArea("gn:5967629",25,false);
  const local = await monitor({area});
  assert.deepEqual(local.items.map(x=>x.id),["g"]);
  assert.equal(local.items[0].coverage.type,"local");
  assert.equal(local.areaCheckedAt,checkedAt);
  const broad = await monitor({area:{...area,includeBroad:true}});
  assert.deepEqual(broad.items.map(x=>x.id).sort(),["g","n"]);
  assert.equal(broad.items.find(x=>x.id==="n").coverage.type,"broad");
  await monitor({area:{...area,radiusKm:100}});
  assert.deepEqual(queries,[["Guelph",25],["Guelph",100]]);
  const canada = await monitor();
  assert.deepEqual(canada.items.map(x=>x.id).sort(),["n","v"]);
  assert.equal(globalScans,1);
});

test("area parameters are validated at the API and a missing area still opens Canada-wide coverage",async () => {
  const getFeed = async ({area}) => ({city:area?.center.name ?? null,km:area?.radiusKm});
  const request = query => handle(new Request("https://example.ca/api/feed"+query),{getFeed});
  assert.deepEqual(await (await request("")).json(),{city:null});
  assert.deepEqual(await (await request("?center=gn%3A5967629&radius=50&broad=1")).json(),{city:"Guelph",km:50});
  for(const query of ["?radius=5","?center=gn%3A5967629&radius=-2","?center=xyz&radius=50","?center=gn%3A5967629&radius=50&broad=no"]) {
    assert.equal((await request(query)).status,400);
  }
});

test("widening a radius retains in-range discoveries from its earlier search after a server restart",async () => {
  const disk = new Map();
  const storage = key => ({read:() => disk.get(key),write:state => disk.set(key,state)});
  const kitchener=makeItem("k","Kitchener, Ontario opens a new shelter");
  const config = {
    nationalSources:[{id:"national"}],nationalCollector:async () => scanned("national",[]),
    localSources:() => [{id:"area"}],
    localCollector:async area => scanned("area",area.radiusKm === 5 ? [guelph] : [kitchener]),
    archive:{verifiedAt:checkedAt,items:[]},
  };
  const small = resolveArea("gn:5967629",5,false);
  const narrow = await createMonitor(storage,config)({area:small});
  assert.deepEqual(narrow.items.map(x=>x.id),["g"]);
  const second = createMonitor(storage,config);
  const wider = await second({area:{...small,radiusKm:50}});
  assert.deepEqual(wider.items.map(x=>x.id).sort(),["g","k"]);
  assert.deepEqual((await second({area:small})).items.map(x=>x.id),["g"]);
});

test("changing coverage preserves preferences and history and starts a fresh baseline for pending alerts",() => {
  const initial={...initialAlerts(10),frequency:"weekly",initialized:true,device:true,pending:[vancouver],seen:["v"],notices:[{at:10,items:[vancouver]}]};
  const next=changeAlertScope(initial,"guelph-25",50);
  assert.deepEqual(next.pending,[]);
  assert.deepEqual(next.notices,initial.notices);
  assert.equal(next.frequency,"weekly");
  assert.equal(next.device,true);
  const baseline=observeFeed(next,[guelph],true,55);
  assert.deepEqual(baseline.pending,[]);
  const newMatch=makeItem("new","New funding for Guelph");
  const update=observeFeed(baseline,[guelph,newMatch],true,100);
  assert.deepEqual(deliverDue(update,55+7*86400000).notice.items.map(item=>item.id),["new"]);
});
