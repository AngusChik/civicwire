import assert from 'node:assert/strict';
import test from 'node:test';
import {areaSources, collect, collectArea} from '../lib/engine.mjs';
import {findPlace, nearbyPlaces} from '../public/geo.mjs';

const kelowna = {center:findPlace('gn:5990579'),radiusKm:50};
const troisRivieres = {center:findPlace('gn:6169141'),radiusKm:50};
const date = new Date(Date.now() - 86400000).toUTCString();

function feed(rows) {
  const escape = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const items = rows.map(([title, host, source], i) => (
    '<item><title>' + escape(title + ' - ' + source) + '</title>' +
    '<link>https://news.google.com/rss/articles/test-' + i + '</link><pubDate>' + date + '</pubDate>' +
    '<source url="https://' + host + '">' + escape(source) + '</source></item>'
  ));
  return '<rss><channel>' + items.join('') + '</channel></rss>';
}

test('area searches use nearby community names, stable area IDs and public search links', () => {
  const sources = areaSources(kelowna);
  assert.ok(sources.some(s => new URL(s.url).hostname === 'globalnews.ca'));
  assert.ok(sources.some(s => new URL(s.url).hostname === 'www.bing.com'));
  assert.ok(sources.some(s => s.name === 'Kelowna Capital News'));
  for (const source of sources) {
    const url = new URL(source.url);
    assert.ok(source.id.startsWith('area-gn:5990579-50-'));
    assert.ok(!('area' in source));
    assert.ok(!source.url.includes(String(kelowna.center.lat)));
    assert.ok(!source.url.includes(String(kelowna.center.lon)));
    if (url.hostname !== 'news.google.com') continue;
    const query = url.searchParams.get('q');
    assert.ok(query.includes('"Kelowna"'));
    const neighbours = nearbyPlaces(kelowna,Infinity).filter(place => place.name !== 'Kelowna');
    assert.ok(neighbours.length);
    assert.ok(neighbours.some(place => query.includes('"' + place.name + '"')));
  }
  assert.deepEqual(sources,areaSources({...kelowna,includeBroad:false}));
  assert.notEqual(sources[0].id,areaSources({...kelowna,radiusKm:25})[0].id);
  assert.equal(areaSources(troisRivieres).filter(source => new URL(source.url).searchParams.get('hl') === 'fr-CA').length,1);
});

test('expanding a dense metropolitan radius adds actual search terms at each distance',() => {
  const center = findPlace('gn:6167865');
  let previous = 0;
  for (const radiusKm of [25,100,250]) {
    const area = {center,radiusKm};
    const query = new URL(areaSources(area).find(source => source.id.endsWith('-funding')).url).searchParams.get('q');
    const outerPlaces = nearbyPlaces(area,Infinity).filter(place => place.distanceKm > previous);
    assert.ok(outerPlaces.some(place => query.includes('"' + place.name + '"')));
    previous = radiusKm;
  }
});

test('area search admits explicit local evidence and deduplicates across queries', async t => {
  const rows = [
    ['Kelowna council increases homeless shelter funding','okanaganweekly.ca','Okanagan Weekly'],
    ['Kelowna, BC approves homelessness funding','localgazette.com','Local Gazette'],
    ['British Columbia funds a new homeless shelter in Kelowna','news.gov.bc.ca','BC Gov News'],
    ['Kelowna shelter funding decision','localgazette.com','Local Gazette'],
    ['Toronto council increases homeless shelter funding','cbc.ca','CBC'],
    ['Kelowna shelter funding compared in California','example.ca','Example News'],
    ['Officials increase homeless shelter funding','okanaganweekly.ca','Okanagan Weekly'],
    ['Kelowna council opens animal shelter','okanaganweekly.ca','Okanagan Weekly'],
    ['Kelowna home prices slip','okanaganweekly.ca','Okanagan Weekly'],
    ['Police spent 18K hours responding to calls at encampments in Kelowna','okanaganweekly.ca','Okanagan Weekly'],
    ['Man charged in phishing scam that sought $94,000 from Kelowna shelter','okanaganweekly.ca','Okanagan Weekly'],
    ['Kelowna homeless encampment residents face eviction after court grants injunction','okanaganweekly.ca','Okanagan Weekly'],
    ['Kelowna homeless encampment injunction has been granted','okanaganweekly.ca','Okanagan Weekly']
  ];
  t.mock.method(globalThis,'fetch',async url => new Response(feed(new URL(url).hostname === 'news.google.com' ? rows : [])));
  const result = await collectArea(kelowna);
  assert.deepEqual(result.items.map(item => item.title).sort(), rows.slice(0,3).map(row => row[0]).sort());
  assert.ok(result.items.every(item => item.regions.includes('Kelowna')));
  assert.equal(result.items.find(item => item.source === 'BC Gov News').kind,'Official');
  assert.ok(result.health.every(status => status.ok));
  assert.equal(result.health.filter(status => status.count === 3).length,2);
  assert.equal(new Set(result.items.map(item => item.id)).size,3);
  // National discovery retains the separate broad-feed publisher checks.
  const national = await collect();
  assert.ok(!national.items.some(item => item.source === 'Okanagan Weekly' || item.source === 'Local Gazette'));
});

test('French local matches survive an unavailable English search and retain their source', async t => {
  const rows = [['Itinérance à Trois-Rivières : 145 000 $ pour un refuge','tvanouvelles.ca','TVA Nouvelles']];
  t.mock.method(globalThis,'fetch',async request => new URL(request).searchParams.get('hl') === 'fr-CA'
    ? new Response(feed(rows)) : new Response('Temporarily unavailable',{status:503}));
  const result = await collectArea(troisRivieres);
  assert.equal(result.items.length,1);
  assert.equal(result.items[0].source,'TVA Nouvelles');
  assert.equal(result.items[0].title,rows[0][0]);
  assert.ok(result.items[0].regions.includes('Trois-Rivières'));
  assert.equal(result.health.filter(status => !status.ok && status.error.includes('503')).length,result.health.length-1);
});

test('a publisher archive and Bing can return local news when Google RSS fails',async t => {
  const row = ['Kelowna funds shelter expansion','globalnews.ca','Global News'];
  const direct = 'https://globalnews.ca/news/12345/kelowna-funding/';
  const bingTarget = 'https://www.cbc.ca/news/shelter-funding';
  const bing = '<rss><channel><item><title>Funding opens new beds</title><description>The funding is for a homeless shelter in Kelowna.</description>' +
    '<link>https://www.bing.com/news/apiclick.aspx?url=' + encodeURIComponent(bingTarget) + '</link>' +
    '<pubDate>' + date + '</pubDate><News:Source>CBC</News:Source></item></channel></rss>';
  t.mock.method(globalThis,'fetch',async url => {
    const host = new URL(url).hostname;
    if (host === 'news.google.com') return new Response('Unavailable',{status:429});
    if (host === 'www.bing.com') return new Response(bing);
    if (host === 'globalnews.ca') return new Response(feed([row]).replace('https://news.google.com/rss/articles/test-0',direct));
    return new Response(feed([]));
  });
  const result = await collectArea(kelowna);
  assert.ok(result.items.some(item => item.url === direct && item.source === 'Global News'));
  assert.ok(result.items.some(item => item.url === bingTarget && item.source === 'CBC'));
  assert.equal(result.health.filter(status => !status.ok).length,2);
});
