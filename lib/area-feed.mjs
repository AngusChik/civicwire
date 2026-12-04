import { createFeedService, mergeItems } from "./feed.mjs";
import { sources, collect, areaSources, collectArea } from "./engine.mjs";
import { coverageMatch } from "../public/geo.mjs";
import { snapshot } from "./snapshot.mjs";

const MAX_ACTIVE_AREAS = 24;

// National sources have one scan shared by every reader. The targeted search
// has its own cache per centre and distance, shared across broad-notice choices.
export function createMonitor(storageFor, {
  nationalSources = sources, nationalCollector = collect,
  localSources = areaSources, localCollector = collectArea, archive = snapshot,
} = {}) {
  const national = createFeedService({sources:nationalSources,collect:nationalCollector,snapshot:archive,storage:storageFor("national")});
  const areas = new Map();
  const communities = new Map();
  function knownDiscoveries(center) {
    let entry = communities.get(center.id);
    if (!entry) {
      const storage = storageFor("community-"+center.id);
      let items = [];
      let saving = Promise.resolve();
      const ready = (async () => {
        try {
          const saved = await storage?.read();
          if (saved?.version === 1 && Array.isArray(saved.items)) items = saved.items;
        } catch (error) { console.warn("Community cache read failed",error.message); }
      })();
      entry = {
        async read() { await ready; return items; },
        async add(incoming) {
          await ready;
          if (!incoming.length) return;
          items = mergeItems(items,incoming);
          // Serialise writes from overlapping radius scans for the same centre.
          saving = saving.then(() => storage?.write({version:1,items})).catch(error => console.warn("Community cache write failed",error.message));
          await saving;
        },
      };
    }
    communities.delete(center.id);
    communities.set(center.id,entry);
    if (communities.size > MAX_ACTIVE_AREAS) communities.delete(communities.keys().next().value);
    return entry;
  }
  function localService(area) {
    const key = `${area.center.id}-${area.radiusKm}`;
    let service = areas.get(key);
    if (!service) {
      service = createFeedService({
        sources:localSources(area), collect:async () => {
          const result = await localCollector(area);
          await knownDiscoveries(area.center).add(result.items);
          return result;
        },
        snapshot:{verifiedAt:archive.verifiedAt,items:[]}, storage:storageFor(key),
      });
    }
    areas.delete(key);
    areas.set(key,service);
    if (areas.size > MAX_ACTIVE_AREAS) areas.delete(areas.keys().next().value);
    return service;
  }
  return async function getFeed({area, ...options} = {}) {
    if (!area) return national(options);
    const [base, extra] = await Promise.all([national(options), localService(area)(options)]);
    const known = await knownDiscoveries(area.center).read();
    const items = [];
    // A large national feed must not crowd older nearby discoveries out before
    // their geographic relevance has been assessed.
    for (const item of mergeItems(base.items,mergeItems(known,extra.items,Infinity),Infinity)) {
      const coverage = coverageMatch(item,area);
      if (coverage.type === "local" || (area.includeBroad && coverage.type === "broad")) {
        items.push({...item,coverage});
      }
    }
    const health = [...extra.health,...base.health];
    const catalogue = [...extra.sources,...base.sources];
    const reached = health.filter(source => source.ok).length;
    const latest = (a,b) => [a,b].filter(Boolean).sort().at(-1) || null;
    const success = latest(base.lastSuccessAt,extra.lastSuccessAt);
    return {
      ...base, items, area, sources:catalogue, health,
      checkedAt:latest(base.checkedAt,extra.checkedAt), lastSuccessAt:success,
      mode:reached === catalogue.length ? "live" : (success ? "partial" : "snapshot"),
      areaCheckedAt:extra.checkedAt, areaLastSuccessAt:extra.lastSuccessAt,
      refreshing:base.refreshing || extra.refreshing,
      refreshIntervalSeconds:Math.min(base.refreshIntervalSeconds,extra.refreshIntervalSeconds),
    };
  };
}
