import {coverageMatch, nearbyPlaces, provinces as provinceNames} from '../public/geo.mjs';

// These Canadian local newsrooms use generic domains rather than .ca.
const localNewsrooms = new Set(['quintenews.com', 'kelownacapnews.com', 'pentictonwesternnews.com']);
const governmentNewsrooms = [
  'gov.bc.ca','alberta.ca','saskatchewan.ca','gov.mb.ca','quebec.ca','gouv.qc.ca',
  'gnb.ca','novascotia.ca','princeedwardisland.ca','gov.nl.ca','yukon.ca','gov.nt.ca','gov.nu.ca'
];
const bareHost = host => host.replace(/^www\./i, '').toLowerCase();
const fold = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const localEditions = [
  {cities:['London'], province:'ON', name:'CBC London', url:'https://www.cbc.ca/news/canada/london', endpoint:'https://www.cbc.ca/webfeed/rss/rss-canada-london'},
  {cities:['Guelph'], province:'ON', name:'GuelphToday', url:'https://www.guelphtoday.com/local-news', endpoint:'https://www.guelphtoday.com/rss/local-news'},
  {cities:['Mississauga','Brampton'], province:'ON', name:'INsauga', url:'https://www.insauga.com/', endpoint:'https://www.insauga.com/?s=homelessness&feed=rss2'},
  {cities:['Vaughan','Newmarket','Richmond Hill','Markham'], province:'ON', name:'NewmarketToday', url:'https://www.newmarkettoday.ca/local-news', endpoint:'https://www.newmarkettoday.ca/rss/local-news'},
  {cities:['Toronto'], province:'ON', name:'CityNews Toronto', url:'https://toronto.citynews.ca/', endpoint:'https://toronto.citynews.ca/?s=homelessness&feed=rss2'},
  {cities:['Belleville','Quinte West'], province:'ON', name:'Quinte News', url:'https://www.quintenews.com/', endpoint:'https://feeds.feedburner.com/quintenews'},
  {cities:['Kelowna','West Kelowna'], province:'BC', name:'Kelowna Capital News', url:'https://www.kelownacapnews.com/', endpoint:'https://www.kelownacapnews.com/?s=homelessness&feed=rss2'}
];

// The CBC directory lists these regional editions: https://www.cbc.ca/rss/
const cbcEditions = {
  AB:'edmonton', BC:'britishcolumbia', MB:'manitoba', NB:'newbrunswick', NL:'newfoundland',
  NS:'novascotia', NT:'north', NU:'north', ON:'toronto', PE:'pei', QC:'montreal', SK:'saskatchewan', YT:'north'
};
const cityEditions = new Map(Object.entries({Calgary:'calgary',Saskatoon:'saskatoon',Kamloops:'kamloops',
  Ottawa:'ottawa',Gatineau:'ottawa',Hamilton:'hamiltonnews','Greater Sudbury':'sudbury','Thunder Bay':'thunderbay',
  Windsor:'windsor',London:'london',Kitchener:'kitchenerwaterloo',Waterloo:'kitchenerwaterloo',Guelph:'kitchenerwaterloo'}));

function representativePlaces(nearby, area) {
  const places = [area.center];
  const ordered = [...nearby].sort((a,b) => b.population - a.population || a.distanceKm - b.distanceKm);
  // Select real communities in inner, middle and outer bands. A dense city centre
  // otherwise fills every search slot even after the reader widens the radius.
  for (const [min,max] of [[0,0.33],[0.33,0.67],[0.67,1]]) {
    const band = ordered.filter(place => place.distanceKm > min * area.radiusKm && place.distanceKm <= max * area.radiusKm);
    places.push(...band.slice(0,2));
  }
  return [...new Map([...places,...ordered].map(place => [place.name,place])).values()].slice(0,8);
}

function independentSources(area, nearby, representatives) {
  const {center,radiusKm} = area;
  const key = 'area-' + center.id + '-' + radiusKm + '-';
  const scope = center.name + ', ' + center.province;
  const cbc = cityEditions.get(center.name) || cbcEditions[center.province];
  const cbcUrl = 'https://www.cbc.ca/webfeed/rss/rss-canada-' + cbc;
  const result = [];
  const addPublisher = (id,name,url,endpoint,description) => result.push({
    id:key + id, name, url, endpoint, description, area, kind:'Discovery', provider:'publisher', publisher:name
  });
  const edition = nearby.flatMap(place => localEditions.filter(entry =>
    entry.province === place.province && entry.cities.includes(place.name)))[0];
  if (edition) addPublisher('local',edition.name,edition.url,edition.endpoint,'Scans the publisher’s local reporting for relevant funding and shelter announcements.');
  if (!edition || edition.endpoint !== cbcUrl) addPublisher('cbc','CBC regional news · ' + cbc,cbcUrl,cbcUrl,'Checks the selected CBC regional edition for relevant local reporting.');
  // Query the publisher directly. This path works independently of news search indexes.
  const outer = representatives.findLast(place => place.distanceKm >= radiusKm * 0.67);
  for (const [lane,place] of [['centre',center],['outer',outer]]) {
    if (!place || (lane === 'outer' && place.name === center.name)) continue;
    const params = new URLSearchParams({s:place.name + ' homelessness funding'});
    const url = 'https://globalnews.ca/?' + params;
    addPublisher('global-' + lane,'Global News · ' + place.name,url,url + '&feed=rss2',
      'Searches the Global News archive for homelessness reporting about ' + place.name + '.');
    result.at(-1).publisher = 'Global News';
  }
  const bingParams = new URLSearchParams({q:center.name + ' ' + provinceNames[center.province] + ' homelessness funding',mkt:'en-ca'});
  const bingUrl = 'https://www.bing.com/news/search?' + bingParams;
  result.push({id:key + 'bing',name:scope + ' · Bing News',url:bingUrl,endpoint:bingUrl + '&format=rss',
    description:'Finds publisher articles using an independent news index.',area,kind:'Discovery',provider:'bing'});
  return result;
}

export function areaCatalogue(area) {
  if (!area?.center?.id || !provinceNames[area.center.province] || !Number.isFinite(area.radiusKm)) return [];
  const nearby = nearbyPlaces(area, Infinity);
  const representatives = representativePlaces(nearby, area);
  const names = representatives.map(place => place.name);
  // Only public community names enter the search. A radius changes which places are named.
  const localities = '(' + names.map(name => '"' + name.replace(/["()]/g, ' ') + '"').join(' OR ') + ')';
  const scope = area.center.name + ', ' + area.center.province;
  const placeList = names.join(', ');
  const lanes = [
    {id:'funding', name:'Homelessness funding', terms:'homelessness funding'},
    {id:'services', name:'Shelter and service funding', terms:'(shelter OR encampment OR "supportive housing") (budget OR grant OR funding OR beds OR opens OR closure)'}
  ];
  if (['QC','NB'].includes(area.center.province) || nearby.some(place => place.province === 'QC')) {
    lanes.push({id:'fr', name:'French-language funding news', terms:'(itinérance OR "sans-abri" OR "hébergement d’urgence") (financement OR budget OR fonds OR subvention OR places)', language:'fr'});
  }
  return [...independentSources(area,nearby,representatives),...lanes.map(lane => {
    const lang = lane.language || 'en';
    const params = new URLSearchParams({q:localities + ' ' + lane.terms + ' when:365d', hl:lang + '-CA', gl:'CA', ceid:'CA:' + lang});
    return {
      id:'area-' + area.center.id + '-' + area.radiusKm + '-' + lane.id,
      name:scope + ' · ' + lane.name, kind:'Discovery',
      url:'https://news.google.com/search?' + params, endpoint:'https://news.google.com/rss/search?' + params,
      description:'Searches reporting around ' + scope + ' using ' + placeList + '.',
      area
    };
  })];
}

export function frenchFundingTopic(text) {
  const words = fold(text);
  const topic = /\b(?:itineran(?:ce|ts?)|sans.abri\w*|refuges?|hebergement d.urgence|logements? (?:de transition|avec soutien|supervises?))\b/.test(words);
  const money = /\d[\d\s.,]*\$|\$\s*\d|\b(?:investi\w*|financ\w*|budget\w*|fonds|subvention\w*|millions?|milliards?|coupures?|dons?|aide financiere|ouverture|fermeture)\b/.test(words);
  return topic && money && !/\b(?:refuge (?:animalier|pour animaux)|refuge faunique)\b/.test(words);
}

function hasCanadianContext(title, host, province, knownPublisher) {
  if (!host || /\.(?:uk|us|au|nz)$/.test(host)) return false;
  // A UK, US or Australian namesake can appear even in a Canada-edition search.
  if (/\b(?:United States|U\.S\.|U\.K\.|United Kingdom|England|Scotland|Australia|New Zealand|Kentucky|California|Massachusetts|Washington State|New York City|North Dakota|Michigan|Ohio|Illinois)\b/i.test(title)) {
    if (!/\bCanad(?:a|ian)\b/i.test(title) && !fold(title).includes(fold(provinceNames[province] || 'Canada'))) return false;
  }
  if (knownPublisher || host.endsWith('.ca') || localNewsrooms.has(bareHost(host))) return true;
  const text = fold(title);
  return /\bcanad(?:a|ian)\b/.test(text) ||
    Boolean(provinceNames[province] && text.includes(fold(provinceNames[province]))) ||
    (province && new RegExp('(?:,\\s*|\\()' + province + '(?:\\b|\\))').test(title));
}

// A search hit alone is not geographic evidence. The coverage matcher reads the headline
// and service area; the publisher and country signals help disambiguate Canadian namesakes.
export function qualifyAreaItem(item, area, publisherHost, knownPublisher) {
  if (governmentNewsrooms.some(host => publisherHost === host || publisherHost.endsWith('.' + host))) {
    item = {...item, kind:'Official', level:item.level === 'Other' ? 'Provincial' : item.level};
  }
  // Use the exact excerpt we return so a cached item carries the same explicit
  // evidence when the shared coverage matcher runs on the next request.
  const context = {...item, regions:[], publisherHost};
  const match = coverageMatch(context, area);
  if (!match || match.type === 'outside' || !hasCanadianContext(item.title + ' ' + context.summary, publisherHost, match.place?.province || area.center.province, knownPublisher)) return null;
  if (match.type === 'local' && match.place) {
    const label = match.place.regionName || match.place.name;
    const regions = [...new Set([label, ...item.regions.filter(region => region !== 'Canada')])];
    return {...item, publisherHost, regions};
  }
  // Province-wide or national reports remain broad when readers change the selected radius.
  return {...item, publisherHost};
}
