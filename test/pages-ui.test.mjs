import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {searchPlaces} from '../public/geo.mjs';
import {filterPublishedFeed} from '../public/coverage.mjs';

test('Pages applies radius and wider notices to the same published scan without mutating it', () => {
  const notice = (id, title) => ({id, title, source:'CBC News'});
  const feed = {
    items:[
      notice('local', 'Ontario expands homelessness funding in Guelph, Ontario'),
      notice('nearby', 'Toronto expands shelter funding, Ontario'),
      notice('broad', 'Canada expands homelessness program across Canada'),
    ],
    checkedAt:'2026-12-03T16:30:00Z', sources:[], health:[],
  };
  const area = {center:searchPlaces('Guelph ON')[0], radiusKm:5, includeBroad:false};
  const small = filterPublishedFeed(feed, area);
  assert.deepEqual(small.items.map(item => item.id), ['local']);
  assert.equal(small.items[0].coverage.type, 'local');
  assert.equal(small.areaCheckedAt, feed.checkedAt);
  assert.deepEqual(filterPublishedFeed(feed, {...area, radiusKm:100, includeBroad:true}).items.map(item => item.id), ['local','nearby','broad']);
  assert.equal(filterPublishedFeed(feed, null), feed);
  assert.ok(feed.items.every(item => !item.coverage));
});

test('a Pages worker installs and opens alerts inside its project and retains sibling caches', async () => {
  const scope = 'https://example.github.io/civicwire/';
  const listeners = new Map();
  const removed = [];
  const opened = [];
  let assets;
  const script = await readFile(new URL('../public/civicwire-sw.js', import.meta.url), 'utf8');
  runInNewContext(script, {
    URL,
    self:{
      registration:{scope}, skipWaiting() {},
      addEventListener(name, listener) { listeners.set(name, listener); },
      clients:{
        claim() {},
        async matchAll() { return [{url:'https://example.github.io/portfolio/'}]; },
        async openWindow(url) { opened.push(url); },
      },
    },
    caches:{
      async open() { return {addAll(urls) { assets = urls; }}; },
      async keys() { return ['civicwire-shell:/civicwire/:old','civicwire-shell:/portfolio/:old','civicwire-shell-v2']; },
      async delete(name) { removed.push(name); },
    },
  });
  function trigger(eventName, extra) {
    return new Promise((resolve, reject) => {
      listeners.get(eventName)({...extra,waitUntil:promise => promise.then(resolve,reject)});
    });
  }
  await trigger('install');
  assert.ok(assets.includes(scope));
  for (const url of assets) assert.ok(url.startsWith(scope), url);
  await trigger('activate');
  assert.deepEqual(removed, ['civicwire-shell:/civicwire/:old']);
  await trigger('notificationclick', {notification:{close() {}}});
  assert.deepEqual(opened, [scope + '?view=alerts']);
});
