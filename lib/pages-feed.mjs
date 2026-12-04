import {areaSources, collect, collectArea, sources} from './engine.mjs';
import {mergeItems} from './feed.mjs';
import {snapshot} from './snapshot.mjs';
import {searchPlaces} from '../public/geo.mjs';

// Check each priority community directly, including smaller publishers that a
// single GTA-wide query would miss. Other regions take turns on each publish.
const priority = ['London ON', 'Guelph ON', 'Mississauga ON', 'Vaughan ON', 'Toronto ON'];
const rotating = [
  'Montréal QC', 'Vancouver BC', 'Ottawa ON', 'Calgary AB', 'Winnipeg MB', 'Halifax NS',
  'Regina SK', 'Moncton NB', 'St. John’s NL', 'Charlottetown PE', 'Yellowknife NT',
  'Whitehorse YT', 'Iqaluit NU',
];

function regionalGroup(query, radiusKm) {
  const [center] = searchPlaces(query, 1);
  if (!center) throw new Error('Unknown coverage community: ' + query);
  const area = {center, radiusKm, includeBroad:true};
  const catalogue = areaSources(area);
  return {sources:catalogue, scan:() => collectArea(area)};
}

const regularGroups = [
  {sources, scan:collect},
  ...priority.map(query => regionalGroup(query, 100)),
];
const rotatingGroups = rotating.map(query => regionalGroup(query, 250));
const feedLimit = 2500;

export function previousFeed(data) {
  if (!data || !Array.isArray(data.items) || !Array.isArray(data.health) || !Array.isArray(data.sources)
    || !['snapshot', 'partial', 'live'].includes(data.mode)
    || data.items.some(item => !item || typeof item.id !== 'string' || typeof item.title !== 'string'
      || typeof item.url !== 'string' || !Array.isArray(item.regions))) {
    throw new Error('The previous published feed could not be read. Keeping the existing deployment.');
  }
  return data;
}

function oldestRegion(groups, previousHealth) {
  function mostRecent(group) {
    return Math.max(0, ...group.sources.map(({id}) => Date.parse(previousHealth.get(id)?.checkedAt) || 0));
  }
  return groups.reduce((oldest, candidate) => mostRecent(candidate) < mostRecent(oldest) ? candidate : oldest);
}

export async function buildPublicFeed({
  previous = null, archiveOnly = false, regular = regularGroups, regions = rotatingGroups,
} = {}) {
  if (previous) previousFeed(previous);
  const health = new Map((previous?.health || []).map(record => [record.id, record]));
  const groups = [...regular];
  if (regions.length) groups.push(oldestRegion(regions, health));
  const results = [];
  if (!archiveOnly) {
    // Individual source collectors already make three simultaneous upstream
    // requests. Keep the total bounded when several regions share a publisher.
    for (let start = 0; start < groups.length; start += 2) {
      results.push(...await Promise.all(groups.slice(start, start + 2).map(group => group.scan())));
    }
  }
  for (const result of results) for (const record of result.health) health.set(record.id, record);

  // Keep the last result for previously scanned areas and list every regular
  // source. An older regional check retains its own timestamp and status.
  const regularIds = new Set(regular.flatMap(group => group.sources.map(({id}) => id)));
  const catalogue = [...regular, ...regions].flatMap(group => group.sources)
    .filter(({id}) => regularIds.has(id) || health.has(id));
  const rows = catalogue.map(({id}) => health.get(id)).filter(Boolean);
  const successful = results.flatMap(result => result.health).filter(record => record.ok);
  const lastSuccessAt = successful.map(record => record.checkedAt).sort().at(-1) || previous?.lastSuccessAt || null;
  const checkedAt = results.map(result => result.checkedAt).sort().at(-1) || previous?.checkedAt || null;
  const allReached = catalogue.length > 0 && rows.length === catalogue.length && rows.every(record => record.ok);
  const priorItems = previous?.items || [];
  const discovered = results.flatMap(result => result.items);
  // An indexed headline can duplicate the original notice and omit its
  // excerpt. Preserve first-seen IDs, then prefer the publisher's direct
  // URL and text, including links resolved during earlier scans.
  const direct = [...priorItems, ...discovered].filter(item => !/^https?:\/\/(?:news\.google\.com|(?:www\.)?bing\.com)\//i.test(item.url));
  const items = mergeItems(
    [...snapshot.items, ...priorItems],
    [...discovered, ...direct.filter(item => item.kind !== 'Official'), ...direct.filter(item => item.kind === 'Official')], feedLimit,
  );
  return {
    items, sources:catalogue, health:rows, checkedAt, lastSuccessAt, verifiedAt:snapshot.verifiedAt,
    mode:allReached ? 'live' : lastSuccessAt ? 'partial' : 'snapshot',
    refreshing:false, refreshIntervalSeconds:300, scheduleMinutes:30,
  };
}
