import {initialAlerts, normalizeAlerts, observeFeed, deliverDue, setFrequency, frequencyNames, changeAlertScope} from './delivery.mjs';
import {areaKey, areaLabel, resolveArea, filterPublishedFeed} from './coverage.mjs';
import {setupAreaPicker} from './area-picker.mjs';

const byId = id => document.getElementById(id);
const appBase = new URL('./', import.meta.url);
const publishedFeedPath = document.querySelector('meta[name="civicwire-feed"]')?.content;
const storagePrefix = appBase.pathname === '/' ? 'civicwire.' : 'civicwire:' + appBase.pathname + ':';
const feedKey = storagePrefix + 'feed.v1';
const alertKey = storagePrefix + 'alerts.v1';
const coverageKey = storagePrefix + 'coverage.v1';
const frequencyLengths = {daily: 86400000, weekly: 604800000};
const baseRegions = ['London','Guelph','Mississauga','Vaughan','Toronto','GTA','Southern Ontario','Ontario','Canada'];
const localRegions = new Set(baseRegions.slice(0,7));
const dateFormat = new Intl.DateTimeFormat('en-CA', {year:'numeric',month:'short',day:'numeric',timeZone:'America/Toronto'});
const dateOnlyFormat = new Intl.DateTimeFormat('en-CA', {year:'numeric',month:'short',day:'numeric',timeZone:'UTC'});
const timeFormat = new Intl.DateTimeFormat('en-CA', {month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Toronto',timeZoneName:'short'});
let feed;
let publishedFeed;
let disconnected = false;
let inFlight = false;
let activeRequest;
let generation = 0;
let coverage;
let picker;
let coverageSaved = true;
let timer;
let toastTimer;
let visibleLimit = 14;
let view = 'feed';
let state = initialAlerts();
let memoryOnly = false;
let registration = Promise.resolve(null);

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function save(key, data) {
  try { localStorage.setItem(key, JSON.stringify(data)); return true; } catch { return false; }
}
function getAlerts() {
  return changeAlertScope(normalizeAlerts(memoryOnly ? state : (read(alertKey) || state)),areaKey(coverage));
}
function storeAlerts(value) {
  state = value;
  memoryOnly = !save(alertKey, value);
}
function el(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}
function icon(name) {
  const uri = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(uri,'svg');
  svg.setAttribute('class','icon');
  svg.setAttribute('aria-hidden','true');
  const use = document.createElementNS(uri,'use');
  use.setAttribute('href','#i-' + name);
  svg.append(use);
  return svg;
}
function safeUrl(input) {
  try {
    const url = new URL(input);
    return /^(http|https):$/.test(url.protocol) ? url.href : null;
  } catch { return null; }
}
function external(label, url) {
  const link = el('a','',label);
  const address = safeUrl(url);
  if (address) {
    link.href = address;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  return link;
}
function formatDate(input) {
  if (!input) return 'Date unavailable';
  const timestamp = Date.parse(input);
  if (!Number.isFinite(timestamp)) return 'Date unavailable';
  return (/^\d{4}-\d{2}-\d{2}$/.test(input) ? dateOnlyFormat : dateFormat).format(timestamp);
}
function clock(input) {
  if (!input || !Number.isFinite(new Date(input).getTime())) return 'Pending';
  return timeFormat.format(new Date(input));
}
function announce(message) {
  const toast = byId('toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4200);
}
function empty(title, body) {
  const panel = el('div','empty');
  panel.append(el('strong','',title), el('p','',body));
  return panel;
}
function regionsFor(item) {
  return Array.isArray(item.regions) ? item.regions : [];
}
function priority(item) {
  if (coverage) return item.coverage?.type === 'local' ? 0 : 1;
  const regions = regionsFor(item);
  if (regions.some(r => localRegions.has(r))) return 0;
  if (regions.includes('Ontario')) return 1;
  return 2;
}
function fillSelect(select, values, first) {
  const previous = select.value;
  const options = [new Option(first,''), ...values.map(v => new Option(v,v))];
  select.replaceChildren(...options);
  if (values.includes(previous)) select.value = previous;
}
function regionTag(region) {
  return region === 'Mississauga' ? 'Mississauga / Peel' : region === 'Vaughan' ? 'Vaughan / York' : region;
}
function buildStory(item) {
  const article = el('article','story');
  const top = el('div','story-top');
  const source = el('span','story-source');
  const glyph = el('span','source-glyph');
  glyph.title = item.kind === 'Official' ? 'Official source' : 'News coverage';
  glyph.append(icon(item.kind === 'Official' ? 'source' : 'feed'));
  source.append(glyph, el('span','',item.source || 'Source'));
  const date = el('time','',formatDate(item.publishedAt));
  if (item.publishedAt) date.dateTime = item.publishedAt;
  top.append(source,date);
  const headline = el('h3');
  headline.append(external(item.title,item.url));
  article.append(top,headline);
  if (item.summary && item.summary.trim() !== item.title.trim()) article.append(el('p','story-summary',item.summary));
  const bottom = el('div','story-bottom');
  const tags = el('div','tags');
  const level = item.level || 'Other';
  if (level !== 'Other') tags.append(el('span','tag level ' + level.toLowerCase().replace(/[^a-z]/g,''),level));
  const match = item.coverage;
  if (coverage && match) {
    let label = match.label || match.place?.name || 'Wider coverage';
    if (match.type === 'local' && !match.regional && Number.isFinite(match.distanceKm)) {
      label += match.place?.id === coverage.center.id ? ' · selected community' : ' · ~' + Math.round(match.distanceKm) + ' km';
    }
    if (match.regional) label += ' · regional coverage';
    const tag = el('span','tag');
    tag.title = match.type === 'broad' ? 'Applies across a wider area' : 'Coverage uses the community named in the story';
    tag.append(icon('pin'),document.createTextNode(label));
    tags.append(tag);
  }
  let regions = regionsFor(item);
  const specifics = regions.filter(x => !['GTA','Southern Ontario','Ontario','Canada'].includes(x));
  regions = specifics.length ? specifics.slice(0,3) : regions.slice(0,2);
  for (const r of (coverage ? [] : regions)) {
    const tag = el('span','tag');
    tag.title = 'Coverage area';
    tag.append(icon('pin'),document.createTextNode(regionTag(r)));
    tags.append(tag);
  }
  const link = external('',item.url);
  link.className = 'story-link';
  link.setAttribute('aria-label','Open source for ' + item.title);
  link.title = 'Open source';
  link.append(icon('link'));
  bottom.append(tags,link);
  article.append(bottom);
  return article;
}
function showFeed() {
  const list = byId('feed-list');
  list.setAttribute('aria-busy',String(!feed && inFlight));
  if (!feed) {
    byId('show-more').hidden = true;
    if (!inFlight) {
      byId('result-count').textContent = 'No feed available';
      list.replaceChildren(empty('The feed could not be loaded','Refresh the feed when your connection returns.'));
    }
    return;
  }
  const query = byId('query').value.trim().toLocaleLowerCase();
  const region = byId('region').value;
  const level = byId('level').value;
  const hasFilters = Boolean(query || region || level);
  const rows = feed.items.filter(item => {
    const regions = regionsFor(item);
    return (!region || regions.includes(region))
      && (!level || item.level === level)
      && (!query || [item.title,item.summary,item.source,item.level,item.coverage?.label,...regions.map(regionTag)].join(' ').toLocaleLowerCase().includes(query));
  });
  const regionalSort = byId('sort').value === 'local';
  rows.sort((a,b) => (regionalSort ? priority(a) - priority(b) : 0) || ((Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0)) || a.title.localeCompare(b.title));
  const count = rows.length + (rows.length === 1 ? ' update' : ' updates');
  const cached = disconnected ? ' · Saved on this device' : feed.mode === 'snapshot' ? ' · Verified archive' : '';
  byId('result-count').textContent = count + cached;
  byId('clear-filters').hidden = !hasFilters;
  byId('show-more').hidden = visibleLimit >= rows.length;
  if (!rows.length) {
    const box = hasFilters ? empty('No matching updates','Try another search term, region, or government level.') :
      coverage ? empty('No matches for this coverage area',feed.refreshing ? 'Checking nearby communities for funding news…' : 'Try a wider radius or include broader funding notices.') :
      empty('No funding updates yet','New matches will appear here after a source check.');
    list.replaceChildren(box);
    return;
  }
  list.replaceChildren(...rows.slice(0,visibleLimit).map(buildStory));
}
function sourceHealth(health) {
  if (!health) return 'Awaiting check';
  return health.ok ? 'Reached' : 'Unavailable';
}
function showSources() {
  const list = byId('sources-list');
  byId('sources-title').nextElementSibling.textContent = publishedFeedPath
    ? 'Sources in the scheduled Canadian funding scan. Match counts are shown before geographic filtering.'
    : coverage
    ? 'Area searches for ' + areaLabel(coverage) + ' run alongside the Canadian sources. Counts show funding matches from each source before the final radius filter.'
    : 'Official notices and news searches checked by the monitor.';
  if (!feed?.sources?.length) {
    list.replaceChildren(empty('Source directory unavailable','The directory will appear when the funding feed loads.'));
    return;
  }
  list.replaceChildren(...feed.sources.map(source => {
    const item = el('article','source-card');
    const header = el('header');
    const health = feed.health.find(h => h.id === source.id);
    header.append(el('span','tag level',source.kind || 'Source'),el('span','health',sourceHealth(health)));
    const name = el('h3');
    const link = external(source.name, source.url);
    link.append(icon('link'));
    name.append(link);
    item.append(header,name,el('p','', source.description || ''));
    const checked = health?.checkedAt || feed.checkedAt;
    if (health) {
      const count = health.count || 0;
      const detail = health.ok ? count + (count === 1 ? ' match' : ' matches') + ' at last check' : 'Check failed. Previously found updates stay available.';
      item.append(el('small','',detail + (checked ? ' · ' + clock(checked) : '')));
    }
    return item;
  }));
}
function showStatus() {
  const sourceCount = feed?.sources?.length || 0;
  const health = feed?.health || [];
  const reached = health.filter(h => h.ok).length;
  const label = byId('status-label'), dot = byId('status-dot'), note = byId('monitor-note');
  const status = disconnected ? 'offline' : !feed?.checkedAt && !(publishedFeedPath && feed) ? 'checking' : feed.mode;
  const live = status === 'live', partial = status === 'partial' && reached > 0;
  dot.className = 'status-dot ' + (live ? 'live' : partial ? 'partial' : status === 'checking' ? '' : 'archive');
  if (disconnected) label.textContent = 'Connection unavailable';
  else if (status === 'checking' || (coverage && feed?.refreshing)) label.textContent = publishedFeedPath ? 'Loading feed' : 'Checking sources';
  else if (live) label.textContent = publishedFeedPath ? 'Scheduled scan' : 'Monitoring active';
  else label.textContent = partial ? 'Some sources unavailable' : 'Live sources unavailable';
  const cadence = 'Checks run about every 5 minutes while the app is active.';
  note.textContent = disconnected ? (feed ? 'Showing the last feed saved on this device. The app will retry automatically.' : 'The app will retry automatically.') :
    !feed ? 'Fetching the latest available funding feed.' :
    publishedFeedPath ? (feed.scheduleMinutes ? 'Source scans are scheduled every ' + feed.scheduleMinutes + ' minutes.' : 'Sources are scanned on a schedule.') + ' Refresh to load the latest published results.' :
    coverage && feed.refreshing ? 'Searching for funding notices around ' + coverage.center.name + '. Available matches appear as sources respond.' :
    status === 'checking' ? (feed.verifiedAt ? 'Showing the verified archive while the first live check runs.' : 'The first live source check is running.') :
    live ? cadence : partial ? 'Available sources are up to date. Failed sources will be retried.' :
    (feed.lastSuccessAt ? 'Showing previously collected records. Last successful check was ' + clock(feed.lastSuccessAt) + '.' : 'Showing the verified archive. The app will retry live sources.');
  byId('checked-time').textContent = feed?.checkedAt ? clock(feed.checkedAt) : 'Pending';
  byId('source-count').textContent = health.length ? reached + ' of ' + sourceCount : sourceCount ? 'Pending · ' + sourceCount : 'Pending';
  byId('refresh').disabled = inFlight;
  const refreshLabel = inFlight ? (publishedFeedPath ? 'Refreshing…' : 'Checking…') : (publishedFeedPath ? 'Refresh feed' : 'Check now');
  byId('refresh').querySelector('span').textContent = refreshLabel;
  byId('mobile-state').textContent = label.textContent;
  byId('mobile-refresh').disabled = inFlight;
  byId('mobile-refresh').querySelector('span').textContent = refreshLabel;
}
function noticeTitle(notice) {
  if (notice.frequency === 'daily') return 'Daily funding recap';
  if (notice.frequency === 'weekly') return 'Weekly funding recap';
  return notice.items.length === 1 ? 'New funding update' : 'New funding updates';
}
function notificationApi() { return window.isSecureContext && 'Notification' in window; }
function showAlerts() {
  state = getAlerts();
  const displayName = frequencyNames[state.frequency];
  byId('side-frequency').textContent = displayName;
  byId('side-alert-note').textContent = state.frequency === 'asap' ? 'New matches appear when the app checks for updates.' : 'New matches are grouped into your next recap.';
  if (coverage) byId('side-alert-note').textContent += ' Coverage: ' + areaLabel(coverage) + '.';
  byId('alerts-title').nextElementSibling.textContent = 'New matches for ' + areaLabel(coverage) + ' use the frequency selected on this device.';
  for (const radio of document.querySelectorAll('input[name="frequency"]')) radio.checked = state.frequency === radio.value;
  const device = byId('enable-device');
  const note = byId('device-note');
  const permission = notificationApi() ? Notification.permission : 'unavailable';
  if (permission === 'unavailable') {
    device.hidden = true;
    note.textContent = 'In-app alerts are available. For device notifications, use HTTPS and a supported browser. On iPhone, open the app from the Home Screen.';
  } else if (permission === 'denied') {
    device.hidden = true;
    note.textContent = 'This browser blocks device notifications. Allow notifications in its settings to enable them. In-app alerts remain available.';
  } else {
    device.hidden = false;
    const enabled = state.device && permission === 'granted';
    device.querySelector('span').textContent = enabled ? 'Turn off device notifications' : 'Enable device notifications';
    note.textContent = enabled ? 'Device notifications are enabled on this browser.' : 'You can also receive device notifications for the selected frequency.';
  }
  const period = frequencyLengths[state.frequency];
  byId('pending').textContent = state.pending.length ? state.pending.length + ' pending' : '';
  const history = byId('history');
  if (!state.notices.length) {
    const detail = state.pending.length && period ? 'Next recap is due ' + clock(state.since + period) + ' at the next active check.' : 'The first live check sets your starting point. New matches found after that appear here.';
    history.replaceChildren(empty('No alerts yet', detail));
  } else {
    history.replaceChildren(...state.notices.map(n => {
      const entry = el('details','history-entry');
      const summary = el('summary','',noticeTitle(n) + ' · ' + n.items.length + (n.items.length === 1 ? ' match' : ' matches'));
      const timestamp = el('time','',clock(n.at));
      timestamp.dateTime = new Date(n.at).toISOString();
      const links = el('ul');
      for (const item of n.items) {
        const row = el('li');
        row.append(external(item.title,item.url));
        links.append(row);
      }
      entry.append(summary,timestamp);
      if (n.areaLabel) entry.append(el('small','muted',n.areaLabel));
      entry.append(links);
      return entry;
    }));
  }
  byId('unread-mark').hidden = view === 'alerts' || !state.notices.some(n => n.at > state.readAt);
}
async function deviceNotice(notice) {
  if (!getAlerts().device || !notificationApi() || Notification.permission !== 'granted') return;
  const body = notice.items.length === 1 ? notice.items[0].title : notice.items.length + ' new funding updates. Open your alert history to read them.';
  const options = {body,tag:storagePrefix + notice.at, icon:new URL('civicwire-192.png', appBase).href};
  try {
    const reg = await registration;
    if (reg?.active && typeof reg.showNotification === 'function') await reg.showNotification(noticeTitle(notice),options);
    else {
      const popup = new Notification(noticeTitle(notice),options);
      popup.onclick = () => { window.focus(); navigate('alerts'); popup.close(); };
    }
  } catch { announce('Device notification could not be shown. Your update is in Alerts.'); }
}
function updateAlerts(items, completed) {
  const revision = generation;
  const run = () => {
    if (revision !== generation || (coverageSaved && areaKey(readCoverage()) !== areaKey(coverage))) return;
    const current = observeFeed(getAlerts(),items,completed);
    const {state: next,notice} = deliverDue(current);
    if (notice) notice.areaLabel = areaLabel(coverage);
    if (view === 'alerts') next.readAt = Date.now();
    storeAlerts(next);
    if (notice) {
      announce(noticeTitle(notice) + ' · ' + notice.items.length + (notice.items.length === 1 ? ' match' : ' matches'));
      void deviceNotice(notice);
    }
    showAlerts();
  };
  if (navigator.locks?.request) return navigator.locks.request(storagePrefix + 'notification-update',run).catch(run);
  run();
  return Promise.resolve();
}
function validFeed(data) {
  return data && Array.isArray(data.items) && Array.isArray(data.health) && Array.isArray(data.sources) && ['live','partial','snapshot'].includes(data.mode);
}
function displayData() {
  const regions = new Set(baseRegions);
  const levels = new Set(['Federal','Provincial','Municipal','Other']);
  for (const item of feed.items) {
    for (const region of regionsFor(item)) regions.add(region);
    if (item.level) levels.add(item.level);
  }
  fillSelect(byId('region'), [...regions], 'All regions');
  fillSelect(byId('level'), [...levels], 'All levels');
  showFeed(); showStatus(); showSources();
}
function feedUrl(force) {
  if (publishedFeedPath) return new URL(publishedFeedPath, appBase);
  const url = new URL('api/feed', appBase);
  if (force) url.searchParams.set('refresh','1');
  if (coverage) {
    url.searchParams.set('center',coverage.center.id);
    url.searchParams.set('radius',String(coverage.radiusKm));
    url.searchParams.set('broad',coverage.includeBroad ? '1' : '0');
  }
  return url;
}
async function refresh(force = false) {
  if (inFlight) return;
  clearTimeout(timer);
  inFlight = true;
  showStatus();
  const controller = new AbortController();
  activeRequest = controller;
  const revision = generation;
  const deadline = setTimeout(() => controller.abort(), 75000);
  try {
    const response = await fetch(feedUrl(force),{cache:'no-store',signal:controller.signal,headers:{Accept:'application/json'}});
    if (!response.ok) throw new Error('Feed unavailable');
    const data = await response.json();
    if (revision !== generation) return;
    if (!validFeed(data)) throw new Error('Feed response incomplete');
    const result = publishedFeedPath ? filterPublishedFeed(data, coverage) : data;
    if (areaKey(result.area) !== areaKey(coverage)) throw new Error('Feed coverage mismatch');
    disconnected = false;
    feed = result;
    if (publishedFeedPath) {
      publishedFeed = data;
      save(feedKey, data);
    } else {
      save(coverage ? feedKey+'.area' : feedKey,feed);
    }
    displayData();
    // Published seed records establish a baseline. Only completed checks that
    // reached a live upstream can introduce new notifications.
    const complete = result.health.some(row => row.ok) && Boolean(result.checkedAt) && (!coverage || Boolean(result.areaCheckedAt) && !result.refreshing);
    await updateAlerts(result.items,complete);
    if (revision !== generation) return;
    if (force) announce(publishedFeedPath ? 'Loaded the latest published feed.' : result.refreshing ? 'A source check is running.' : result.health.some(x => x.ok) ? 'Funding feed is up to date.' : 'Could not reach live sources. Showing the available archive.');
  } catch {
    if (revision !== generation) return;
    disconnected = true;
    if (feed) displayData();
    await updateAlerts([],false);
    if (force) announce('Connection unavailable. The monitor will try again.');
  } finally {
    clearTimeout(deadline);
    if (revision !== generation) return;
    activeRequest = undefined;
    inFlight = false;
    showFeed(); showStatus();
    const delay = disconnected ? 45 : Math.max(5, Math.min(300, Number(feed?.refreshIntervalSeconds) || 300));
    timer = setTimeout(() => refresh(), delay * 1000);
  }
}
function readCoverage() {
  const saved = read(coverageKey);
  return saved ? resolveArea(saved.id,saved.radius,saved.broad !== false) : null;
}
function renderScope() {
  byId('region').closest('label').hidden = Boolean(coverage);
  byId('region').value = '';
  byId('sort').options[0].text = coverage ? 'Local matches first' : 'Regional priority';
  if (publishedFeedPath) {
    publishedFeed ??= read(feedKey);
    feed = validFeed(publishedFeed) ? filterPublishedFeed(publishedFeed, coverage) : null;
  } else {
    const cached = read(coverage ? feedKey+'.area' : feedKey);
    feed = validFeed(cached) && areaKey(cached.area) === areaKey(coverage) ? cached : null;
  }
  disconnected = Boolean(feed);
  if (feed) displayData();
  else {
    byId('feed-list').replaceChildren(empty('Loading funding updates',coverage ? 'Looking for updates around ' + coverage.center.name + '…' : 'Loading the Canadian funding feed…'));
    byId('result-count').textContent = 'Loading updates…';
    byId('show-more').hidden = true;
    showSources();
  }
  picker?.setArea(coverage);
}
function applyCoverage(next, persist = true) {
  if (areaKey(next) === areaKey(coverage)) return;
  generation++;
  activeRequest?.abort();
  clearTimeout(timer);
  inFlight = false;
  coverage = next;
  if (persist) coverageSaved = save(coverageKey, next ? {id:next.center.id,radius:next.radiusKm,broad:next.includeBroad} : null);
  else coverageSaved = true;
  storeAlerts(getAlerts());
  visibleLimit = 14;
  renderScope();
  showAlerts();
  void refresh();
}
function viewFromUrl() {
  const candidate = new URL(location.href).searchParams.get('view');
  return ['alerts','sources'].includes(candidate) ? candidate : 'feed';
}
function navigate(name, push = true) {
  view = name;
  for (const target of ['feed','sources','alerts']) byId(target + '-pane').hidden = target !== name;
  for (const link of document.querySelectorAll('.navigation a')) {
    if (link.dataset.view === name) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  if (push) {
    const url = new URL(location.href);
    if (name === 'feed') url.searchParams.delete('view'); else url.searchParams.set('view',name);
    if (url.href !== location.href) history.pushState(null,'',url);
    window.scrollTo(0,0);
  }
  if (name === 'alerts') storeAlerts({...getAlerts(), readAt: Date.now()});
  document.title = 'Civicwire · ' + ({feed:'Funding monitor',alerts:'Alert settings',sources:'Source directory'}[name]);
  showAlerts();
}
document.addEventListener('click',event => {
  const link = event.target.closest('a[data-view]');
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  navigate(link.dataset.view);
});
window.addEventListener('popstate',() => navigate(viewFromUrl(),false));
for (const id of ['query','region','level','sort']) byId(id).addEventListener(id === 'query' ? 'input' : 'change',() => { visibleLimit = 14; showFeed(); });
byId('show-more').addEventListener('click',() => { visibleLimit += 14; showFeed(); });
byId('clear-filters').addEventListener('click',() => {
  for (const id of ['query','region','level']) byId(id).value = '';
  visibleLimit = 14; showFeed();
});
byId('refresh').addEventListener('click',() => refresh(true));
byId('mobile-refresh').addEventListener('click',() => refresh(true));
byId('frequency').addEventListener('change', e => {
  storeAlerts(setFrequency(getAlerts(),e.target.value));
  void updateAlerts([],false);
  announce('Delivery set to ' + frequencyNames[e.target.value].toLowerCase() + '.');
});
byId('enable-device').addEventListener('click',async () => {
  if (!notificationApi()) return;
  const current = getAlerts();
  if (current.device && Notification.permission === 'granted') {
    storeAlerts({...current,device:false});
  } else {
    try {
      const permission = await Notification.requestPermission();
      storeAlerts({...getAlerts(),device:permission === 'granted'});
    } catch { announce('This browser could not enable device notifications.'); }
  }
  showAlerts();
});
window.addEventListener('storage', e => {
  if (e.key === coverageKey || e.key === null) applyCoverage(readCoverage(),false);
  if (e.key === alertKey) showAlerts();
});
document.addEventListener('visibilitychange',() => { if (!document.hidden) refresh(); });
window.addEventListener('online',() => refresh());
if (window.isSecureContext && 'serviceWorker' in navigator) {
  registration = navigator.serviceWorker.register(new URL('civicwire-sw.js', appBase)).catch(() => null);
  navigator.serviceWorker.addEventListener('message', e => { if (e.data?.type === 'open-alert-history') navigate('alerts'); });
}
if (publishedFeedPath) {
  byId('alert-delivery-note').textContent = 'Sources are scanned on a schedule. While open, the app checks the published feed about every five minutes. Due recaps appear at the next active check.';
}
coverage = readCoverage();
picker = setupAreaPicker({area:coverage,onChange:next => applyCoverage(next)});
renderScope();
state = getAlerts();
navigate(viewFromUrl(),false);
refresh();
