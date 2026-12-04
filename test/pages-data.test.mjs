import assert from 'node:assert/strict';
import test from 'node:test';
import {buildPublicFeed, previousFeed} from '../lib/pages-feed.mjs';

const story = {
  id:'first-discovery', title:'Council approves funding for another shelter in Guelph',
  url:'https://example.ca/news/guelph-shelter', publishedAt:'2026-01-15', regions:['Guelph'],
};
function group(id, date, items = [], ok = true) {
  return {
    sources:[{id, name:id, kind:'Discovery', url:'https://example.ca', description:'Source for this region'}],
    scan:async () => ({
      items, checkedAt:date, health:[{id, ok, count:items.length, checkedAt:date}],
    }),
  };
}

test('public scans rotate regional discovery and preserve stories and IDs across partial failures', async () => {
  const first = '2026-03-01T10:00:00Z', later = '2026-03-01T10:30:00Z';
  const regular = [group('canada',first)];
  const regions = [group('west',first,[story]), group('east',first)];
  const before = await buildPublicFeed({regular, regions});
  assert.equal(before.mode, 'live');
  assert.deepEqual(before.sources.map(source => source.id), ['canada','west']);
  const after = await buildPublicFeed({
    previous:JSON.parse(JSON.stringify(before)),
    regular:[group('canada',later,[],false)],
    regions:[group('west',later), group('east',later,[{...story,id:'second-discovery'}])],
  });
  assert.equal(after.mode, 'partial');
  assert.deepEqual(after.health.map(({id,checkedAt}) => [id,checkedAt]), [['canada',later],['west',first],['east',later]]);
  assert.deepEqual(after.items.filter(item => item.url === story.url).map(item => item.id), [story.id]);
  const outage = await buildPublicFeed({
    previous:after, regular:[group('canada','2026-03-01T11:00:00Z',[],false)], regions:[],
  });
  assert.equal(outage.lastSuccessAt, later);
  assert.ok(outage.items.some(item => item.id === story.id));
  assert.equal(outage.health.some(record => record.ok), false);
});

test('archive builds contain a usable source directory and never claim a live check', async () => {
  const feed = await buildPublicFeed({archiveOnly:true});
  assert.equal(feed.mode, 'snapshot');
  assert.equal(feed.lastSuccessAt, null);
  assert.equal(feed.checkedAt, null);
  assert.deepEqual(feed.health, []);
  assert.ok(feed.items.some(item => item.title.includes('Guelph')));
  assert.ok(feed.sources.some(source => source.id === 'finance-canada'));
  for (const community of ['London','Guelph','Mississauga','Vaughan','Toronto']) {
    assert.ok(feed.sources.some(source => source.name.includes(community)));
  }
  assert.throws(() => previousFeed({items:[]}), /previous published feed/);
});

test('a repeated indexed headline keeps a direct official link and its original attribution', async () => {
  const indexed = {...story, id:'indexed', source:'Index', url:'https://news.google.com/rss/articles/test', summary:''};
  const official = {...story, source:'City of Guelph', kind:'Official', summary:'The published notice records the council decision.'};
  const before = await buildPublicFeed({
    regular:[group('news','2026-02-03T11:00:00Z',[indexed])], regions:[],
  });
  const improved = await buildPublicFeed({
    previous:before, regular:[group('council','2026-02-03T11:30:00Z',[official,indexed])], regions:[],
  });
  const after = await buildPublicFeed({
    previous:improved, regular:[group('news','2026-02-03T12:00:00Z',[indexed])], regions:[],
  });
  const result = after.items.find(item => item.id === 'indexed');
  assert.equal(result.url, official.url);
  assert.equal(result.source, official.source);
  assert.equal(result.summary, official.summary);
});
