const INTERVAL = 5 * 60 * 1000;
const MANUAL_INTERVAL = 30 * 1000;
const MAX_ITEMS = 700;

function linkKey(link) {
  const url = new URL(link);
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  }
  return url.href.replace(/\/$/, "");
}

// Prefer the first-seen ID. A story rediscovered through a second feed should
// still be the same story in the reader's notification history.
export function mergeItems(previous, incoming, limit = MAX_ITEMS) {
  const entries = [];
  const indexes = new Map();
  for (const item of [...previous, ...incoming]) {
    if (!item?.id || !item.title || !/^https?:\/\//i.test(item.url)) continue;
    let link;
    try { link = linkKey(item.url); } catch { continue; }
    const headline = item.title.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
    const keys = [`id:${item.id}`, `url:${link}`];
    if (headline.length >= 28) keys.push(`headline:${headline}:${item.publishedAt?.slice(0,7) || ""}`);
    const known = keys.map(key => indexes.get(key)).find(index => index !== undefined);
    const index = known ?? entries.length;
    if (known === undefined) {
      entries.push(item);
    } else {
      const old = entries[index];
      const curated = old.sourceId === "archive";
      entries[index] = {
        ...old, ...(curated ? {} : item), id: old.id,
        regions: [...new Set([...(old.regions || []), ...(item.regions || [])])],
      };
    }
    for (const key of keys) indexes.set(key,index);
  }
  return entries.sort((a,b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0)).slice(0,limit);
}

export function createFeedService({ sources, collect, snapshot, storage, now = Date.now }) {
  let feed;
  let loading;
  let refreshing;
  let lastRequest = 0;

  const initial = () => ({
    items: snapshot.items, checkedAt: null, lastSuccessAt: null, health: [], mode: "snapshot",
  });

  async function load() {
    try {
      const saved = await storage?.read();
      if (saved?.version === 1 && Array.isArray(saved.items) && Array.isArray(saved.health)) {
        return { ...saved, items: mergeItems(snapshot.items,saved.items) };
      }
    } catch (error) { console.warn("Civicwire feed cache read failed",error.message); }
    return initial();
  }

  async function scan() {
    const previous = feed;
    const checkedAt = new Date(now()).toISOString();
    let result;
    try {
      result = await collect();
    } catch (error) {
      console.warn("Civicwire collection failed",error.message);
      result = {items:[], checkedAt, health:sources.map(({id}) => ({id,ok:false,count:0,checkedAt,error:"Source scan failed"}))};
    }
    const successes = result.health.filter(row => row.ok).length;
    const state = {
      version: 1,
      items: mergeItems(previous.items,result.items),
      checkedAt: result.checkedAt || checkedAt,
      lastSuccessAt: successes ? (result.checkedAt || checkedAt) : previous.lastSuccessAt,
      health: result.health,
      mode: successes === sources.length && successes ? "live" : (successes || previous.lastSuccessAt ? "partial" : "snapshot"),
    };
    feed = state;
    try { await storage?.write(state); } catch (error) { console.warn("Civicwire feed cache write failed",error.message); }
    return state;
  }

  return async function getFeed({force = false, waitUntil} = {}) {
    if (!feed) {
      loading ??= load();
      feed = await loading;
    }
    const age = now() - (Date.parse(feed.checkedAt) || 0);
    const due = !feed.checkedAt || age >= (force ? MANUAL_INTERVAL : INTERVAL);
    if (due && !refreshing) {
      lastRequest = now();
      refreshing = scan().finally(() => { refreshing = undefined; });
    }
    // A normal page open gets the latest available records immediately.
    // An explicit refresh waits for its scan and returns the results directly.
    if (refreshing) {
      if (force || !waitUntil) await refreshing;
      else waitUntil(refreshing);
    }
    const seconds = refreshing ? 5 : Math.max(5, Math.ceil((INTERVAL - (now() - (Date.parse(feed.checkedAt) || lastRequest))) / 1000));
    return {
      items:feed.items, sources, health:feed.health, checkedAt:feed.checkedAt,
      lastSuccessAt:feed.lastSuccessAt, verifiedAt:snapshot.verifiedAt, mode:feed.mode,
      refreshing:!!refreshing, refreshIntervalSeconds:seconds,
    };
  };
}
