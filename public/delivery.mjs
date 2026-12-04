const day = 86400000;
const maxDays = 120;
export const frequencyNames = {asap: 'ASAP alerts', daily: 'Daily recap', weekly: 'Weekly recap'};

export function initialAlerts(now = Date.now()) {
  return {frequency: 'asap', scope:'canada', since: now, initialized: false, seen: [], pending: [], notices: [], readAt: 0, device: false};
}

export function normalizeAlerts(raw, now = Date.now()) {
  const base = initialAlerts(now);
  if (!raw || typeof raw !== 'object') return base;
  return {
    frequency: Object.hasOwn(frequencyNames, raw.frequency) ? raw.frequency : base.frequency,
    scope: typeof raw.scope === 'string' ? raw.scope : base.scope,
    since: Number.isFinite(raw.since) && raw.since <= now ? raw.since : now,
    initialized: raw.initialized === true,
    seen: Array.isArray(raw.seen) ? raw.seen.filter(x => typeof x === 'string').slice(-5000) : [],
    pending: Array.isArray(raw.pending) ? raw.pending.filter(item => item && typeof item.id === 'string') : [],
    notices: Array.isArray(raw.notices) ? raw.notices.filter(n => n && Array.isArray(n.items)).slice(0, 100) : [],
    readAt: Number.isFinite(raw.readAt) ? raw.readAt : 0,
    device: raw.device === true
  };
}

export function changeAlertScope(state, scope, now = Date.now()) {
  if (state.scope === scope) return state;
  return {...state, scope, initialized:false, since:now, seen:[], pending:[]};
}

function noticeItem(item) {
  return {id: item.id, title: String(item.title || ''), url: String(item.url || ''), source: String(item.source || '')};
}

export function observeFeed(state, items, completed, now = Date.now()) {
  if (!completed && state.initialized) return state;
  const seen = new Set(state.seen);
  const previous = new Set(seen);
  for (const item of items) if (item.id) seen.add(item.id);
  if (!completed) return {...state, seen: [...seen].slice(-5000)};
  if (!state.initialized) return {...state, seen: [...seen].slice(-5000), initialized: true, since: now};
  const fresh = [];
  for (const item of items) {
    if (!item.id || previous.has(item.id)) continue;
    previous.add(item.id);
    fresh.push(noticeItem(item));
  }
  return {...state, seen: [...seen].slice(-5000), pending: [...state.pending, ...fresh]};
}

export function setFrequency(state, frequency, now = Date.now()) {
  if (!Object.hasOwn(frequencyNames, frequency) || state.frequency === frequency) return state;
  return {...state, frequency, since: now};
}

export function deliverDue(state, now = Date.now()) {
  if (!state.initialized) return {state, notice: null};
  const period = state.frequency === 'weekly' ? 7 * day : day;
  const scheduled = state.frequency !== 'asap';
  if (scheduled && now - state.since < period) return {state, notice: null};
  const since = scheduled ? now - ((now - state.since) % period) : now;
  if (!state.pending.length) return {state: {...state, since}, notice: null};
  const notice = {at: now, frequency: state.frequency, items: state.pending};
  const notices = [notice, ...state.notices.filter(n => now - n.at < maxDays * day)].slice(0, 100);
  return {state: {...state, since, pending: [], notices}, notice};
}
