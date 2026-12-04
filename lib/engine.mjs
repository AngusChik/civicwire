import {areaCatalogue, frenchFundingTopic, qualifyAreaItem} from './area-discovery.mjs';

// Each endpoint is fixed by the catalogue or uses the same Google News RSS host.
// Article URLs are returned as links only.
const federalFeed = department => 'https://api.io.canada.ca/io-server/gc/news/en/v2?' +
  new URLSearchParams({dept: department, format: 'atom', pick: '200', sort: 'publishedDate', orderBy: 'desc'});

const newsFeed = query => 'https://news.google.com/rss/search?' + new URLSearchParams({
  q: query + ' when:365d', hl: 'en-CA', gl: 'CA', ceid: 'CA:en'
});

const catalogue = [
  {
    id: 'housing-canada', name: 'Housing, Infrastructure and Communities Canada', kind: 'Official',
    url: 'https://housing-infrastructure.canada.ca/media/index-nr-cp-eng.html',
    description: 'Federal housing and homelessness program announcements.',
    endpoint: federalFeed('officeinfrastructure'), level: 'Federal'
  },
  {
    id: 'finance-canada', name: 'Department of Finance Canada', kind: 'Official',
    url: 'https://www.canada.ca/en/department-finance/news.html',
    description: 'Federal budget decisions, fiscal updates and commitments.',
    endpoint: federalFeed('departmentfinance'), level: 'Federal'
  },
  {
    id: 'ontario', name: 'Ontario Newsroom', kind: 'Official',
    url: 'https://news.ontario.ca/en', description: 'Provincial funding decisions across ministries.',
    endpoint: 'https://news.ontario.ca/newsroom/en/rss/allnews.rss', level: 'Provincial', region: 'Ontario'
  },
  {
    id: 'ontario-housing', name: 'Ontario Municipal Affairs and Housing', kind: 'Official',
    url: 'https://news.ontario.ca/mmah/en', description: 'Housing ministry releases and bulletins.',
    endpoint: 'https://news.ontario.ca/mmah/en/rss/news.rss', level: 'Provincial', region: 'Ontario'
  },
  {
    id: 'london', name: 'City of London', kind: 'Official', url: 'https://london.ca/newsroom',
    description: 'City announcements and service updates in London, Ontario.',
    format: 'london', level: 'Municipal', region: 'London'
  },
  {
    id: 'guelph', name: 'City of Guelph', kind: 'Official', url: 'https://guelph.ca/',
    description: 'City announcements from Guelph.', endpoint: 'https://guelph.ca/feed/',
    level: 'Municipal', region: 'Guelph'
  },
  {
    id: 'peel', name: 'Peel Region', kind: 'Official', url: 'https://peelregion.ca/news',
    description: 'Regional releases covering Mississauga, Brampton and Caledon.',
    format: 'peel', level: 'Municipal', region: 'GTA'
  },
  {
    id: 'york', name: 'York Region', kind: 'Official', url: 'https://www.york.ca/newsroom',
    description: 'Regional announcements covering Vaughan and neighbouring municipalities.',
    format: 'york', level: 'Municipal', region: 'GTA'
  },
  {
    id: 'toronto', name: 'City of Toronto', kind: 'Official', url: 'https://www.toronto.ca/news/',
    description: 'Toronto news releases on budgets, shelter services and housing.',
    endpoint: 'https://www.toronto.ca/news/feed/', level: 'Municipal', region: 'Toronto'
  },
  {
    id: 'news-ontario', name: 'Southern Ontario news search', kind: 'Discovery',
    url: 'https://news.google.com/search?q=Ontario+homelessness+funding&hl=en-CA&gl=CA&ceid=CA%3Aen',
    description: 'Searches for funding and shelter coverage in Ontario, including Peel, Wellington and York.',
    endpoint: newsFeed('Ontario homelessness funding')
  },
  {
    id: 'news-local', name: 'Guelph, Peel and York news search', kind: 'Discovery',
    url: 'https://news.google.com/search?q=Guelph+OR+Peel+OR+Vaughan+homelessness+funding&hl=en-CA&gl=CA&ceid=CA%3Aen',
    description: 'Discovers local reporting in Guelph-Wellington, Peel Region and York Region.',
    endpoint: newsFeed('(Peel OR Mississauga OR Vaughan OR Guelph OR "York Region" OR "Wellington County" OR "County of Wellington") homelessness funding')
  },
  {
    id: 'news-london', name: 'London and area news search', kind: 'Discovery',
    url: 'https://news.google.com/search?q=London+Ontario+homelessness+funding&hl=en-CA&gl=CA&ceid=CA%3Aen',
    description: 'Looks for funding decisions and related reporting from London and Middlesex.',
    endpoint: newsFeed('London Ontario homelessness funding')
  },
  {
    id: 'news-canada', name: 'Canadian funding news search', kind: 'Discovery',
    url: 'https://news.google.com/search?q=Canada+homelessness+funding&hl=en-CA&gl=CA&ceid=CA%3Aen',
    description: 'Searches Canadian reporting and announcements for homelessness funding and budget changes.',
    endpoint: newsFeed('Canada homelessness funding')
  }
];

function publicSource({id, name, url, kind, description}) {
  return {id, name, url, kind, description};
}
export const sources = catalogue.map(publicSource);
export const areaSources = area => areaCatalogue(area).map(publicSource);

const entities = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', copy: '©'};
function decode(value = '') {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, entity) => {
    if (!entity.startsWith('#')) return entities[entity.toLowerCase()] ?? whole;
    const number = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : '';
  });
}

function plain(value = '') {
  const html = decode(value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
  return decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function field(xml, tag) {
  return xml.match(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'i'))?.[1] ?? '';
}

function attr(markup, name) {
  return decode(markup.match(new RegExp('\\s' + name + '\\s*=\\s*(["\'])(.*?)\\1', 'i'))?.[2] ?? '');
}

function parseXml(text) {
  if (!/<(?:rss|feed)\b/i.test(text)) throw new Error('Source did not return a news feed.');
  const entries = text.match(/<item\b[^>]*>[\s\S]*?<\/item>|<entry\b[^>]*>[\s\S]*?<\/entry>/gi) ?? [];
  return entries.map(entry => {
    const atomLinks = entry.match(/<link\s+[^>]+>/gi) ?? [];
    const link = atomLinks.find(tag => !attr(tag, 'rel') || attr(tag, 'rel') === 'alternate');
    const publisherTag = entry.match(/<source\b[^>]*>/i)?.[0] ?? '';
    return {
      title: plain(field(entry, 'title')),
      url: plain(field(entry, 'link')) || attr(link ?? '', 'href') || plain(field(entry, 'id')),
      date: plain(field(entry, 'pubDate') || field(entry, 'published') || field(entry, 'updated') || field(entry, 'dc:date')),
      description: plain(field(entry, 'summary') || field(entry, 'description')),
      publisher: plain(field(entry, 'source') || field(entry,'News:Source')), publisherUrl: attr(publisherTag, 'url')
    };
  });
}

function parseNewsroom(text, format) {
  const entries = [];
  if (format === 'peel') {
    for (const match of text.matchAll(/<a\s+href="(\/press-releases\/[^"]+)"[^>]*>([\s\S]*?)<\/a>\s*-\s*<time\s+datetime="([^"]+)"/gi)) {
      entries.push({url: match[1], title: plain(match[2]), date: match[3]});
    }
  } else {
    for (const match of text.matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/gi)) {
      const article = match[0];
      const link = article.match(/<a\s+[^>]*href="(\/newsroom\/[^"]+)"[^>]*>/i);
      const title = plain(field(article, 'h2'));
      const timeTag = article.match(/<time\b[^>]*>/i)?.[0] ?? '';
      const date = attr(timeTag, 'datetime') || plain(article.match(/class="created-date"[^>]*>([\s\S]*?)<\/div>/i)?.[1]);
      if (link && date && title) entries.push({
        url: link[1], title, date,
        description: plain(article.match(/class="[^"]*field--name-body[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1])
      });
    }
  }
  if (!entries.length) throw new Error('Newsroom listing format could not be read.');
  return entries;
}

const housing = /\b(?:homeless(?:ness)?|unhoused|unsheltered|encampments?|reaching home|supportive housing|housing first|housing stabilit(?:y|ies)|housing insecurity|itinérance|sans.abri|shelter(?:s|ed)?|warming cent(?:re|er)s?)\b/i;
const fiscal = /\$\s*\d|\b(?:fund(?:s|ed|ing|raiser|raising)?|financ(?:e|ed|ing|ial)|budget\w*|grant(?:s|ed)?|subsid\w*|allocat\w*|invest(?:s|ed|ing|ments?)?|spen(?:d\w*|t)|deficit\w*|pledge\w*|commitment\w*|financement\w*|subvention\w*|million\w*|billion\w*|cuts?|costs?|donat\w*)\b/i;
const capacity = /\b(?:add(?:ing|s|ed)?|open(?:s|ed|ing)?|expand(?:s|ed|ing)?|expansion|close[sd]?|clos(?:ing|ure)|renew(?:s|al|ed)?|extend(?:s|ed)?|launch(?:es|ed)?|build(?:ing|s)?|new|save[sd]?)\b.{0,65}\b(?:beds?|shelters?|supportive housing|warming cent(?:re|er)s?)\b|\b(?:shelters?|supportive housing|warming cent(?:re|er)s?)\b.{0,55}\b(?:clos(?:ing|ure)|expand\w*|open(?:s|ed|ing)?|extension|shut\w*)\b/i;
const unrelated = /\b(?:animal|pet|dog|cat|bus|transit|picnic|bomb|tax|storm|wildlife|tornado)\s+shelters?\b|\bshelter.in.place\b/i;
function areaTopic(text) {
  return text
    .replace(/\bgrant(?:s|ed|ing)?\s+(?:an?\s+)?(?:injunction|appeal|order|bail|permission|approval)\b/gi,'')
    .replace(/\b(?:injunction|appeal|order|bail|permission|approval)\s+(?:(?:is|was|has|been|being)\s+){0,3}granted\b/gi,'')
    .replace(/\b(?:spend(?:s|ing)?|spent)\s+(?:[\d,.]+[kK]?\s+|\w+\s+){0,3}(?:hours?|minutes?|days?|weeks?|months?|years?|time)\b/gi,'')
    .replace(/\bnew\b(?!\s+(?:(?:[\d,]+|emergency|seasonal|overnight|winter|municipal|transitional|supportive|women.s|men.s|youth|homeless|warming|temporary|affordable|shelter)\s+){0,4}(?:beds?|shelters?|housing|centres?|centers?)\b)/gi,'');
}
const canadianPlace = /\b(?:canad(?:a|ian)|ontario|alberta|qu[eé]bec|manitoba|yukon|nunavut|british columbia|saskatchewan|nova scotia|new brunswick|newfoundland|labrador|prince edward island|northwest territories|ottawa|montr[eé]al|vancouver|winnipeg|calgary|edmonton|halifax|regina|saskatoon|victoria|hamilton|toronto|guelph|mississauga|vaughan|peel|york region|durham region|saint john|st\.? john[’']s|fredericton|charlottetown|yellowknife|iqaluit|whitehorse|gatineau|kelowna|sudbury|thunder bay|kingston|reaching home)\b/i;
const regionalPublishers = [
  [/guelphtoday\.com$|guelphmercury\.com$/, 'Guelph'],
  [/lfpress\.com$|londonnewstoday\.ca$/, 'London'],
  [/mississauga\.com$/, 'Mississauga'],
  [/yorkregion\.com$|newmarkettoday\.ca$|bramptonguardian\.com$|durhamregion\.com$/, 'GTA']
];
const mediaDomains = ['cbc.ca','ctvnews.ca','globalnews.ca','theglobeandmail.com','thestar.com','citynews.ca','nationalpost.com','tvo.org','thecanadianpressnews.ca','thetrillium.ca','insauga.com','thepointer.com','torontotoday.ca','cp24.com','torontosun.com','chch.com','caeh.ca','homelesshub.ca','amo.on.ca','fao-on.org','thespec.com','radio-canada.ca','ledevoir.com','lapresse.ca','halifaxexaminer.ca'];
const officialDomains = {'canada.ca':'Federal','gc.ca':'Federal','ontario.ca':'Provincial','london.ca':'Municipal','guelph.ca':'Municipal','wellington.ca':'Municipal','peelregion.ca':'Municipal','vaughan.ca':'Municipal','york.ca':'Municipal','mississauga.ca':'Municipal','toronto.ca':'Municipal'};
const within = (host, domain) => host === domain || host.endsWith('.' + domain);

function getRegionTags(text, fallback) {
  const tags = [];
  for (const [region, pattern] of [
    ['London', /\bLondon\b/i], ['Guelph', /\b(?:Guelph|Wellington County|County of Wellington)\b/i],
    ['Mississauga', /\bMississauga\b/i], ['Vaughan', /\bVaughan\b/i], ['Toronto', /\bToronto\b/i],
    ['GTA', /\b(?:GTA|Greater Toronto|Peel(?: Region)?|Region of Peel|York Region|Region of York|Brampton|Durham Region|Halton Region|Markham|Richmond Hill|Burlington|Oakville)\b/i],
    ['Southern Ontario', /\b(?:Southern Ontario|Hamilton|Kitchener|Waterloo|Niagara|Windsor)\b/i]
  ]) if (pattern.test(text)) tags.push(region);
  // City tags are coverage filters. Headlines and excerpts retain the region named by the source.
  if (/\b(?:Peel Region|Region of Peel|Peel)\b/i.test(text)) tags.push('Mississauga');
  if (/\b(?:York Region|Region of York)\b/i.test(text)) tags.push('Vaughan');
  if (!tags.length) {
    if (/\bOntario\b/i.test(text)) tags.push('Ontario');
    else if (/\bCanada(?:'s|’s)?\b/i.test(text)) tags.push('Canada');
    else tags.push(fallback || 'Canada');
  }
  if (tags.some(tag => ['Toronto','Mississauga','Vaughan'].includes(tag))) tags.push('GTA');
  if (tags.some(tag => ['London','Guelph','GTA'].includes(tag))) tags.push('Southern Ontario');
  if (tags.includes('Southern Ontario')) tags.push('Ontario');
  return [...new Set(tags)];
}

function publicLink(value, base) {
  if (!value) return null;
  try {
    const url = new URL(value, base);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !/^[a-z\d.-]+\.[a-z]{2,}$/i.test(url.hostname) || /\.(?:local|localhost|internal)$/i.test(url.hostname)) return null;
    url.hash = '';
    return url;
  } catch { return null; }
}

function shortExcerpt(text) {
  if (!text) return '';
  const words = text.split(/\s+/);
  return words.length <= 23 ? text : words.slice(0, 23).join(' ') + '…';
}

function normalizedTitle(value) {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function itemId(url) {
  // Stable across scans even when an outlet edits its headline.
  let hash = 0xcbf29ce484222325n;
  for (const char of url) hash = BigInt.asUintN(64, (hash ^ BigInt(char.codePointAt(0))) * 0x100000001b3n);
  return 'item-' + hash.toString(36);
}

function normalize(row, source) {
  let link = publicLink(row.url, source.url);
  if (source.provider === 'bing' && link && within(link.hostname,'bing.com') && link.pathname === '/news/apiclick.aspx') {
    link = publicLink(link.searchParams.get('url'));
  }
  const time = Date.parse(row.date);
  if (!link || !row.title || !Number.isFinite(time) || time > Date.now() + 86400000) return null;
  if (source.area && time < Date.now() - 365 * 86400000) return null;
  const publisherHost = publicLink(row.publisherUrl)?.hostname ||
    (source.provider === 'bing' || source.provider === 'publisher' ? link.hostname : '');
  const official = Object.entries(officialDomains).find(([domain]) => within(publisherHost, domain));
  const regional = regionalPublishers.find(([pattern]) => pattern.test(publisherHost));
  const fromSearch = source.kind === 'Discovery';
  const suffix = row.publisher ? ' - ' + row.publisher : '';
  const title = suffix && row.title.endsWith(suffix) ? row.title.slice(0, -suffix.length) : row.title;
  // Search feeds use an HTML list of links for descriptions, not an article abstract.
  const description = fromSearch && !source.provider ? '' : row.description || '';
  const excerpt = shortExcerpt(description);
  const text = title + ' ' + (source.area ? excerpt : description);
  // An organization credited on an unrelated project is not itself a homelessness program.
  const topic = text
    .replace(/(?:housing and )?homelessness (?:coalition|advisory board|committee|council|secretariat)/gi, '')
    .replace(/financial (?:accountability (?:office|officer)|watchdog)/gi, '');
  if (source.area && /\b(?:phishing|ransom|scam|stolen)\b/i.test(title) && !/\b(?:grant|funding|federal funds|public funds)\b/i.test(title)) return null;
  if (source.area && /^(?:Global News|CityNews|CBC News) at \d/i.test(title)) return null;
  const fundingText = source.area ? areaTopic(topic) : topic;
  const serviceOpening = source.area && /\b(?:houses?|homes?|shelters?|warming plan|supportive units?)\b.{0,75}\b(?:opens?|opened|opening|launch(?:es|ed)?|closed|expanded)\b/i.test(title);
  const fundingMatch = housing.test(topic) && (fiscal.test(fundingText) || capacity.test(fundingText) || serviceOpening);
  if (unrelated.test(text) || (!fundingMatch && !(source.area && frenchFundingTopic(topic)))) return null;
  const knownPublisher = Boolean(official || regional || mediaDomains.some(domain => within(publisherHost, domain)));
  if (fromSearch) {
    if (!source.area && (!knownPublisher || (!official && !regional && !canadianPlace.test(text)))) return null;
    if (/\b(?:England|United Kingdom|California|Los Angeles|New York City|United States|Trump)\b/i.test(title) && !/\bCanada|Canadian|Ontario\b/i.test(title)) return null;
  }
  let level = source.level || official?.[1] || 'Other';
  if (/\bfederal\b|Government of Canada|Prime Minister|Ottawa.{0,55}(?:fund|invest|budget)|Reaching Home\b/i.test(text)) level = 'Federal';
  else if (/\bprovinc(?:e|ial)|(?:Ontario|Quebec|Alberta|Nova Scotia|Manitoba|New Brunswick|Saskatchewan|British Columbia) (?:housing minister|government|invests|funds|commits)\b/i.test(text)) level = 'Provincial';
  else if (level === 'Other' && /\b(?:municipal|council|city hall|councillors?|mayor(?:al)?)\b/i.test(text)) level = 'Municipal';
  // A local outlet can run national wire stories. Only infer its area for a local civic headline.
  const publisherArea = /\b(?:city hall|council|mayoral|local|city|region)\b/i.test(title) ? regional?.[1] : null;
  const item = {
    id: itemId(link.href), title, url: link.href, source: row.publisher || source.publisher || source.name, sourceId: source.id,
    publishedAt: new Date(time).toISOString(), summary: excerpt,
    regions: getRegionTags(text + (source.id === 'peel' ? ' Peel Region' : source.id === 'york' ? ' York Region' : ''), source.region || publisherArea), level,
    kind: source.kind === 'Official' || official ? 'Official' : 'News'
  };
  return source.area ? qualifyAreaItem(item, source.area, publisherHost, knownPublisher || source.provider === 'publisher') : item;
}

async function loadSource(source, checkedAt, deadline) {
  const controller = new AbortController();
  const timeout = Math.min(8500,deadline - Date.now());
  if (timeout <= 0) return {items:[],health:{id:source.id,ok:false,count:0,checkedAt,error:'Scan time limit reached.'}};
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(source.endpoint || source.url, {signal: controller.signal,
      headers: {accept: source.format ? 'text/html' : 'application/atom+xml, application/rss+xml, application/xml, text/xml, */*;q=0.5'}});
    if (!response.ok) { await response.body?.cancel(); throw new Error('Source returned HTTP ' + response.status + '.'); }
    const text = await response.text();
    if (text.length > 3_000_000) throw new Error('Source exceeded the feed size limit.');
    const rows = source.format ? parseNewsroom(text, source.format) : parseXml(text);
    const items = rows.map(row => normalize(row, source)).filter(Boolean);
    return {items, health:{id:source.id, ok:true, count:items.length, checkedAt}};
  } catch (error) {
    const message = controller.signal.aborted ? 'Source timed out.' : (error.message || 'Source unavailable.');
    return {items:[], health:{id:source.id, ok:false, count:0, checkedAt, error:message}};
  } finally { clearTimeout(timer); }
}

async function collectSources(selected) {
  const checkedAt = new Date().toISOString();
  const deadline = Date.now() + 24000;
  const results = new Array(selected.length);
  // A general scan and an area scan can run together in the same Worker request.
  // Start each upstream timeout when a connection slot is actually available.
  let next = 0;
  async function scanNext() {
    while (next < selected.length) {
      const index = next++;
      results[index] = await loadSource(selected[index],checkedAt,deadline);
    }
  }
  await Promise.all(Array.from({length:Math.min(3,selected.length)},scanNext));
  // Source order gives a publisher's direct link precedence over a search result.
  const urls = new Set(), titles = new Set(), items = [];
  for (const result of results) for (const item of result.items) {
    const title = normalizedTitle(item.title);
    if (urls.has(item.url) || titles.has(title)) continue;
    urls.add(item.url);
    titles.add(title);
    items.push(item);
  }
  items.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  return {items, health:results.map(result => result.health), checkedAt};
}

export const collect = () => collectSources(catalogue);
export const collectArea = area => collectSources(areaCatalogue(area));
