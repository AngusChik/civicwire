import { placeRows } from './places-ca.mjs';

export const provinces = {
  AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick',
  NL: 'Newfoundland and Labrador', NS: 'Nova Scotia', NT: 'Northwest Territories',
  NU: 'Nunavut', ON: 'Ontario', PE: 'Prince Edward Island', QC: 'Quebec',
  SK: 'Saskatchewan', YT: 'Yukon',
};

function fold(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/['’]/g, '').replace(/\./g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

const provinceNames = new Map();
const extraProvinceNames = {
  AB: ['Alta'], BC: ['Colombie-Britannique'], MB: ['Man'],
  NB: ['Nouveau-Brunswick'], NL: ['Newfoundland', 'Labrador', 'Nfld', 'Terre-Neuve-et-Labrador'],
  NS: ['Nouvelle-Écosse'], NT: ['NWT', 'Territoires du Nord-Ouest'],
  ON: ['Ont'], PE: ['PEI', 'Île-du-Prince-Édouard'], QC: ['Que', 'PQ'],
  SK: ['Sask'], YT: ['Yukon Territory'],
};
for (const [code, name] of Object.entries(provinces)) {
  for (const alias of [name, code, ...(extraProvinceNames[code] || [])]) provinceNames.set(fold(alias), code);
}
const provinceSuffixes = [...provinceNames].sort((a,b) => b[0].length - a[0].length);

const aliases = {
  6325494: ['Québec City', 'City of Quebec', 'Ville de Québec'],
  5964700: ['Sudbury', 'Grand Sudbury'], 6324733: ["Saint John's", 'St Johns'],
  6138517: ['St John'], 5920457: ['Chatham-Kent'],
  6167865: ['City of Toronto'], 6077243: ['City of Montreal', 'Ville de Montréal'],
  6173577: ['City of Vaughan'], 6158357: ['Saint Thomas'],
};
const places = placeRows.map(([num,name,province,lat,lon,population]) => ({
  id: 'gn:' + num, name, province, lat, lon, population,
}));
const byId = new Map(places.map(place => [place.id, place]));
const byName = new Map();
const searchRows = [];
for (const place of places) {
  const names = [place.name, ...(aliases[place.id.slice(3)] || [])];
  const keys = [...new Set(names.map(fold))];
  const variants = new Set(keys);
  for (const key of keys) {
    if (/^saint(e)? /.test(key)) variants.add(key.replace(/^saint(e)? /, (_,e) => e ? 'ste ' : 'st '));
    if (/^st(e)? /.test(key)) variants.add(key.replace(/^st(e)? /, (_,e) => e ? 'sainte ' : 'saint '));
  }
  for (const key of variants) {
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(place);
  }
  searchRows.push([place, [...variants]]);
}

export function findPlace(id) {
  return byId.get(String(id)) ?? null;
}

export function searchPlaces(query, limit = 12) {
  const max = Math.max(0, Math.min(100, Math.floor(Number(limit) || 0)));
  let input = fold(query), province;
  for (const [suffix, code] of provinceSuffixes) {
    // Québec is both a city and a province. Its unqualified name searches for the city.
    if (input.endsWith(' ' + suffix) || (input === suffix && suffix !== 'quebec')) {
      province = code;
      input = input.slice(0, -suffix.length).trim();
      break;
    }
  }
  const results = [];
  for (const [place, keys] of searchRows) {
    if (province && place.province !== province) continue;
    let score = 9;
    for (const key of keys) {
      if (!input || key === input) score = 0;
      else if (key.startsWith(input)) score = Math.min(score, 1);
      else if (input.length >= 2 && key.includes(' ' + input)) score = Math.min(score, 2);
    }
    if (score < 9) results.push({place, score});
  }
  results.sort((a,b) => a.score - b.score || b.place.population - a.place.population || a.place.name.localeCompare(b.place.name));
  return results.slice(0, max).map(result => result.place);
}

function validCenter(point) {
  return point && Number.isFinite(point.lat) && Number.isFinite(point.lon)
    && Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180;
}
const radians = Math.PI / 180;
export function distanceKm(a, b) {
  const lat = Math.sin((b.lat - a.lat) * radians / 2);
  const lon = Math.sin((b.lon - a.lon) * radians / 2);
  const chord = lat * lat + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * lon * lon;
  return 12742.0176 * Math.asin(Math.sqrt(Math.min(1, chord)));
}
export function nearbyPlaces(area, limit = 12) {
  const {center, radiusKm} = area || {};
  if (!validCenter(center) || !Number.isFinite(radiusKm) || radiusKm < 0 || limit <= 0) return [];
  const maxLatitudeDelta = radiusKm / 110;
  const results = [];
  for (const place of places) {
    if (Math.abs(place.lat - center.lat) > maxLatitudeDelta) continue;
    const d = distanceKm(center, place);
    if (d <= radiusKm) results.push({...place, distanceKm: d});
  }
  return results.sort((a,b) => a.distanceKm - b.distanceKm || b.population - a.population).slice(0, limit);
}

// Named service areas use member communities as representative points. These
// are approximate coverage anchors, not boundaries, project sites or addresses.
const areaIndex = new Map();
function region(name, province, terms, members) {
  const anchors = members.split('|').map(n => byName.get(fold(n))?.find(p => p.province === province)).filter(Boolean);
  for (const term of terms) areaIndex.set(fold(term), {name, province, anchors});
}
region('Peel Region','ON',['Peel Region','Regional Municipality of Peel','Region of Peel','Peel'], 'Mississauga|Brampton|Caledon');
region('York Region','ON',['York Region','Regional Municipality of York','Region of York'], 'Vaughan|Richmond Hill|Markham|Aurora|Newmarket|East Gwillimbury|Georgina|King City|Whitchurch-Stouffville');
region('Guelph–Wellington','ON',['Guelph-Wellington','Wellington-Guelph','County of Wellington','Wellington County'], 'Guelph|Fergus|Elora|Rockwood|Aberfoyle|Erin|Drayton|Palmerston|Mount Forest');
region('Waterloo Region','ON',['Waterloo Region','Region of Waterloo','Regional Municipality of Waterloo'], 'Kitchener|Waterloo|Cambridge|Wellesley|Elmira|Baden|Ayr');
region('Halton Region','ON',['Halton Region','Region of Halton','Regional Municipality of Halton'], 'Oakville|Burlington|Milton|Georgetown|Acton');
region('Durham Region','ON',['Durham Region','Region of Durham','Regional Municipality of Durham'], 'Ajax|Oshawa|Pickering|Whitby|Bowmanville|Port Perry|Uxbridge|Beaverton');
region('London–Middlesex','ON',['London-Middlesex','Middlesex-London'], 'London|Strathroy|Lucan|Dorchester|Ilderton|Komoka|Parkhill');
region('Middlesex County','ON',['Middlesex County','County of Middlesex'], 'Strathroy|Lucan|Dorchester|Ilderton|Komoka|Parkhill');
region('Quinte area','ON',['Quinte region','Bay of Quinte','Quinte area'], 'Belleville|Quinte West');
region('Metro Vancouver','BC',['Metro Vancouver','Greater Vancouver','Metro Vancouver Regional District'], 'Vancouver|Burnaby|Richmond|Surrey|Coquitlam|New Westminster|Delta|Maple Ridge|Port Coquitlam|North Vancouver|West Vancouver|Port Moody|White Rock|Pitt Meadows|Langley');
region('Greater Toronto Area','ON',['Greater Toronto Area','GTA'], 'Toronto|Mississauga|Brampton|Caledon|Vaughan|Markham|Richmond Hill|Newmarket|Pickering|Ajax|Whitby|Oshawa|Milton|Oakville|Burlington');
const maxPhrase = 7;

const common = new Set(('canada ontario quebec yukon nunavut alberta saskatchewan manitoba york wellington king queen grant grants price hope budget union centre center park harbour harbor maple march may june august spring summer winter fall first housing shelter home homes hill valley beach banks point north south east west rivers field forest success enterprise reserve alliance resolution justice security advance progress opportunity prospect return appeal community college funding government federal united court central').split(' '));
const commonHomonyms = new Set(['london','paris','windsor','cambridge','richmond','victoria','hamilton','kingston','surrey','sydney','burlington','halifax','waterloo','woodstock','perth','peterborough','newcastle','westminster','lincoln','portland','cornwall','bristol','durham','hastings','stratford','ipswich','boston','chelsea','manchester','liverpool','york']);
const foreign = /\b(?:united states|united kingdom|england|scotland|wales|australia|france|kentucky|california|washington state|washington dc|los angeles|new york city|new york state|oregon|texas|ohio|illinois|massachusetts|tennessee|virginia|new hampshire|new jersey|new zealand|london borough|london assembly|westminster council|uk parliament|greater london authority|british parliament|us congress|hud funding)\b/i;
const CanadianOutlet = /(?:\b(?:cbc|ctv|cmhc|guelph|ontario|canada|toronto|vaughan|mississauga|york region|peel region|quebec|vancouver|winnipeg|alberta|canadian press|canadian|global news|new brunswick|nova scotia|wellington county|the pointer|london free press)\b|guelphtoday|londonnewstoday|lfpress|\.ca(?:\b|$))/i;
const municipalAction = /\b(?:city council|city hall|regional council|town council|our city|municipality|municipal council)\b/i;
const provinceHints = Object.entries(provinces).map(([code, name]) => [code, new RegExp('\\b' + fold(name) + '\\b')]);
const authorityHints = [...areaIndex].filter(([term]) => term.includes(' ')).map(([term,area]) => [
  area.province,new RegExp('\\b' + term + '\\b'),
]);
function contextOf(item, text) {
  const publisher = [item.sourceId, item.source, item.publisherHost, item.url].filter(Boolean).join(' ');
  const ontarioSource = /(?:london\.ca|guelph|toronto\.ca|york\.ca|peelregion|vaughan\.ca|london free press|lfpress|londonnewstoday|mississauga\.ca|wellington\.ca|news\.ontario\.ca|ontario newsroom|region of peel|peel region|york region|the pointer|cbc london)/i.test(publisher);
  const ontarioAgency = /\b(?:peel|york|durham|halton|waterloo) regional police\b/.test(text);
  const localProvince = ontarioSource || ontarioAgency ? 'ON' : undefined;
  const explicit = [...new Set([...provinceHints,...authorityHints].filter(([,regex]) => regex.test(text)).map(([code]) => code))];
  const canada = CanadianOutlet.test(publisher) || /\b(?:canad(?:a|ian)|ottawa)\b/.test(text) || explicit.length > 0;
  return {publisher, localProvince, explicit, canada, abroad: foreign.test(text) || /\b(?:US|U\.S\.|UK|U\.K\.)\b/.test(item.title || '')};
}

function tokenize(raw) {
  return (raw.replace(/([A-Za-z])\.(?=[A-Za-z](?:\.|\b))/g, '$1').normalize('NFKC')
    .match(/[\p{L}\p{M}\d]+(?:['’][\p{L}\p{M}\d]+)*/gu) || []).map(s => ({raw:s, key:fold(s)}));
}
function followingProvince(tokens, index) {
  for (let count = 4; count >= 1; count--) {
    const slice = tokens.slice(index, index + count);
    const key = slice.map(t => t.key).join(' ');
    if (key.length <= 2 && slice[0]?.raw !== slice[0]?.raw.toUpperCase()) continue;
    if (provinceNames.has(key)) return provinceNames.get(key);
  }
}
function resolvePlace(candidates, key, tokens, start, end, context) {
  const previous = tokens[start-1]?.key || '';
  const next = tokens[end]?.key || '';
  const prevTwo = tokens.slice(Math.max(0,start-2), start).map(t => t.key).join(' ');
  const right = tokens.slice(end, end+5).map(t => t.key).join(' ');
  const adjacent = followingProvince(tokens, end);
  const titleCase = /^\p{Lu}/u.test(tokens[start].raw);
  const locative = /^(?:in|near|around|at|serving|from|of|outside)$/.test(previous);
  // Capital-city metonyms are common in funding news. An Ottawa announcement,
  // a provincial government or an Ottawa dateline does not locate a project.
  if (key === 'ottawa' && prevTwo !== 'city of' && (
    /^(?:announc|fund|invest|pledg|commit|offer|propos|vow|renew|unveil|earmark|allocat|boost|back|agree|contribut|provid|partner|promis|match|transfer|spend|deliver|award|sign|to |and |canada )/.test(right)
    || (previous === 'from' && /fund|support|agreement/.test(prevTwo))
    || (start === 0 && /^(?:on|ontario|ont)\b/.test(right)))) return null;
  if (key === 'quebec' && !(adjacent === 'QC' || next === 'city' || prevTwo === 'city of' || prevTwo === 'ville de')) return null;
  if (['city','town','region','county','province','government','department','parliament'].includes(next) && common.has(key)) return null;
  if ((common.has(key) || provinceNames.has(key)) && !(titleCase && locative && adjacent)) return null;
  if (foreign.test(right.split(' ').slice(0,3).join(' ')) || /^(?:uk|usa|us|wash|england|scotland|australia|france)\b/.test(right)) return null;
  // Do not turn a user-selected centre into evidence for an ambiguous article.
  let pool = candidates;
  if (adjacent) {
    pool = pool.filter(p => p.province === adjacent);
  } else {
    const hinted = context.explicit.filter(province => pool.some(p => p.province === province));
    if (hinted.length === 1) pool = pool.filter(p => p.province === hinted[0]);
    else if (!hinted.length && context.localProvince && pool.some(p => p.province === context.localProvince)) pool = pool.filter(p => p.province === context.localProvince);
  }
  if (!pool.length) return null;
  const primary = pool[0], second = pool[1];
  if (second && (primary.population < 1000 || (second.population >= 1000 && primary.population < second.population * 8))) return null;
  if (commonHomonyms.has(key) && !adjacent && !context.localProvince && !context.explicit.includes(primary.province)) {
    if (!context.canada || context.abroad || (new Set(pool.filter(p => p.population >= 1000).map(p=>p.province)).size > 1)) return null;
  }
  if (context.abroad && !adjacent && !context.explicit.includes(primary.province) && !context.localProvince && !context.canada) return null;
  if (primary.population < 3000 && !(titleCase && (adjacent || (locative && (context.canada || context.localProvince))))) return null;
  return primary;
}

function extract(item) {
  // RSS excerpts sometimes begin with a nationwide department's dateline.
  const title = String(item.title || '').slice(0,800);
  const description = String(item.summary || '').slice(0,3000).replace(/^\s*[\p{Lu}][\p{L} .'-]+,\s*(?:[A-Z]{2}|Ontario|Québec|Alberta|Manitoba|British Columbia)\s*[,–—-]\s*(?:(?:[A-Z][a-z]+\s+\d{1,2},?\s*\d{4})[\s–—-]*)?/u, '');
  const all = fold(title + ' ' + description);
  const context = contextOf(item,all);
  const named = new Map(), regions = new Map();
  for (const text of [title,description]) {
    // A reporting police service can be located far from the incident. Keep
    // the incident location and ignore the location in the attribution.
    const withoutAttribution = text.replace(/\b(?:Peel|York|Durham|Halton|Waterloo|Toronto|London|Vancouver|Calgary|Edmonton|Ottawa|Hamilton|Winnipeg|Guelph)(?: regional)? police(?: service)?\s+(?=say\b|says\b|said\b|report(?:ed)?\b|confirm(?:s|ed)?\b)/gi,'Police ');
    const tokens = tokenize(withoutAttribution);
    for (let start = 0; start < tokens.length;) {
      let consumed = 1;
      const keys = tokens.slice(start, start + maxPhrase).map(t => t.key);
      for (let length = keys.length; length >= 1; length--) {
        const phrase = keys.slice(0, length).join(' '), regionArea = areaIndex.get(phrase);
        if (regionArea && !(context.abroad && !context.explicit.includes(regionArea.province))) {
          if (phrase === 'peel' && !context.canada && !/\b(?:brampton|caledon|mississauga)\b/.test(all)) continue;
          regions.set(regionArea.name, regionArea);
          consumed = length;
          break;
        }
        const candidates = byName.get(phrase);
        if (!candidates) continue;
        const place = resolvePlace(candidates, phrase, tokens, start, start + length, context);
        if (place) {
          named.set(place.id, {...place,scope:'place'});
          consumed = length;
          break;
        }
      }
      start += consumed;
    }
  }
  // A verified, single-city legacy record may describe a council in local terms.
  // Auto-generated region tags can come from the publisher or search query.
  if (!named.size && !regions.size && item.sourceId === 'archive' && municipalAction.test(all)) {
    const localTags = (item.regions || []).filter(tag => ['London','Toronto','Guelph','Mississauga','Vaughan'].includes(tag));
    if (localTags.length === 1) {
      const centre = byName.get(fold(localTags[0]))?.find(p => p.province === 'ON');
      if (centre) named.set(centre.id,{...centre,scope:'place'});
    }
  }
  for (const area of regions.values()) {
    // A regional authority funding one named town is a local project there.
    // Otherwise use its named service communities as approximate anchors.
    const namedSite = area.anchors.some(anchor => named.has(anchor.id) && new RegExp(
      '\\b(?:hub|building|project|site|shelter|residence) (?:in|at|near) (?:downtown )?' + fold(anchor.name) + '\\b'
    ).test(all));
    const wholeRegion = !namedSite && /\b(?:region wide|entire region|across (?:the )?(?:region|peel|york|gta|halton|durham|waterloo))\b/.test(all);
    if (area.anchors.some(p => named.has(p.id)) && !wholeRegion) continue;
    for (const anchor of area.anchors) if (wholeRegion || !named.has(anchor.id)) named.set(anchor.id, {...anchor,scope:'regional',regionName:area.name});
  }
  const broad = new Map();
  const nationwide = /\b(?:nationwide|nationally|canada wide|across (?:all of )?canada|across the country|throughout canada|coast to coast|all provinces and territories|communities (?:throughout|across) the country)\b/.test(all);
  const nationalBudget = /\b(?:federal budget|budget (?:19|20)\d\d)\b/.test(fold(title)) && /\b(?:federal budget|canadas budget|renew|renewal|national program|ten year|10 year)\b/.test(all) && /\b(?:canad(?:a|ian)|federal|ottawa)\b/.test(fold(context.publisher) + ' ' + all);
  if (context.canada && !context.abroad && (nationwide || (!named.size && nationalBudget))) broad.set('CA','Canada-wide');
  for (const [code,name] of Object.entries(provinces)) {
    const n = fold(name);
    const regionPattern = new RegExp('\\b(?:across|throughout) (?:all of )?' + n + '\\b|\\b' + n + ' wide\\b');
    const provinceBudget = !named.size && new RegExp('\\b(?:' + n + '(?:s)? (?:provincial )?budget|budget (?:of|for) ' + n + ')\\b').test(fold(title));
    if (regionPattern.test(all) || provinceBudget || (/\b(?:province wide|territory wide|across the province|throughout the province|across the territory)\b/.test(all)
      && (context.explicit.length === 1 && context.explicit[0] === code || !context.explicit.length && context.localProvince === code))) broad.set(code,name+'-wide');
  }
  return {places:[...named.values()],broad};
}

const evidence = new WeakMap();
function evidenceFor(item) {
  if (!item || typeof item !== 'object') return {places:[],broad:new Map()};
  let result = evidence.get(item);
  if (!result) { result = extract(item); evidence.set(item,result); }
  return result;
}
export function identifyLocations(item) {
  return evidenceFor(item).places;
}
export function coverageMatch(item, area) {
  const {center,radiusKm} = area || {};
  if (!validCenter(center) || !Number.isFinite(radiusKm) || radiusKm < 0) return {type:'outside'};
  const {places: locations,broad} = evidenceFor(item);
  let nearest, distance = Infinity;
  for (const place of locations) {
    const d = distanceKm(center,place);
    if (d <= radiusKm && d < distance) { nearest = place; distance = d; }
  }
  if (nearest) {
    const regional = nearest.scope === 'regional';
    return {type:'local',distanceKm:distance,place:nearest,regional,label:regional ? nearest.regionName : nearest.name+', '+nearest.province};
  }
  const applicable = broad.get(center.province) || broad.get('CA');
  return applicable ? {type:'broad', label:applicable} : {type:'outside'};
}
