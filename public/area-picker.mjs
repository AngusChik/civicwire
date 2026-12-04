import {searchPlaces, nearbyPlaces, findPlace} from './geo.mjs';
import {radiusChoices as radiusSteps} from './coverage.mjs';

const suggested = ['London', 'Guelph', 'Mississauga', 'Vaughan', 'Toronto', 'Ottawa', 'Montréal', 'Vancouver'];
const nationalLabels = [
  ['Vancouver','BC'], ['Calgary','AB'], ['Winnipeg','MB'], ['Toronto','ON'], ['Montréal','QC'],
  ['Halifax','NS'], ["St. John's",'NL'], ['Whitehorse','YT'], ['Yellowknife','NT'], ['Iqaluit','NU']
];
const degree = Math.PI / 180;
const earthRadius = 6371.0088;
const byId = id => document.getElementById(id);
let basemapPromise;

function loadBasemap() {
  if (!basemapPromise) {
    basemapPromise = fetch(new URL('./canada-basemap.json', import.meta.url)).then(response => {
      if (!response.ok) throw Error('Map unavailable');
      return response.json();
    }).catch(() => {
      basemapPromise = null;
      return null;
    });
  }
  return basemapPromise;
}

function canonicalArea(area) {
  if (!area?.center || !radiusSteps.includes(area.radiusKm)) return null;
  const center = findPlace(area.center.id);
  return center ? {center, radiusKm: area.radiusKm, includeBroad: area.includeBroad !== false} : null;
}
function locationText(place) {
  return place.name + ', ' + place.province;
}
function activeText(area) {
  return area ? 'Within ' + area.radiusKm + ' km of ' + locationText(area.center) : 'Canada-wide';
}
function lookup(name, province) {
  const results = searchPlaces(name, 16);
  if (province) return results.find(p => p.province === province) || null;
  return results[0] || null;
}

function prepareProjection(origin, scale, cx, cy) {
  // An azimuthal equidistant projection preserves great-circle distance from
  // the selected community in every direction, including high latitudes.
  const lat0 = origin.lat * degree;
  const lon0 = origin.lon * degree;
  const sin0 = Math.sin(lat0);
  const cos0 = Math.cos(lat0);
  const factor = earthRadius * scale;
  return (lon, lat) => {
    const phi = lat * degree;
    const lambda = lon * degree - lon0;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    const east = cosPhi * Math.sin(lambda);
    const north = cos0 * sinPhi - sin0 * cosPhi * Math.cos(lambda);
    const cosDistance = sin0 * sinPhi + cos0 * cosPhi * Math.cos(lambda);
    const sinDistance = Math.hypot(east,north);
    const angle = Math.atan2(sinDistance, cosDistance);
    const k = sinDistance > 1e-10 ? angle / sinDistance : 1;
    return [cx + factor * k * east, cy - factor * k * north];
  };
}

function visibleBounds(origin, reachKm) {
  const latDelta = reachKm / earthRadius / degree;
  const extreme = Math.abs(origin.lat) + latDelta;
  const lonDelta = extreme > 89 ? 180 : Math.min(180,latDelta / Math.cos(extreme * degree));
  return [origin.lon - lonDelta,origin.lat - latDelta,origin.lon + lonDelta,origin.lat + latDelta];
}

function paintGeography(ctx, geometry, project, bounds, dark) {
  const intersects = b => b[2] >= bounds[0] && b[0] <= bounds[2] && b[3] >= bounds[1] && b[1] <= bounds[3];
  function layer(rows, fill, stroke, lineWidth) {
    ctx.fillStyle = fill || 'transparent';
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    for (const row of rows) {
      if (!intersects(row.b)) continue;
      ctx.beginPath();
      row.p.forEach(([lon,lat],index) => {
        const [x,y] = project(lon,lat);
        if (index === 0) ctx.moveTo(x,y);
        else ctx.lineTo(x,y);
      });
      if (fill) { ctx.closePath(); ctx.fill(); }
      ctx.stroke();
    }
  }
  layer(geometry.land,dark ? '#29404a' : '#edf0e6',dark ? '#58717a' : '#a6b8b0',1.05);
  layer(geometry.lakes,dark ? '#172e40' : '#c3dce1',dark ? '#4f6975' : '#a5c8cf',.85);
  layer(geometry.rivers,null,dark ? '#405e6a' : '#abcbd2',.95);
  ctx.setLineDash([3,3]);
  layer(geometry.borders,null,dark ? '#60757c' : '#a8afa4',1);
  ctx.setLineDash([]);
}

function drawScale(ctx, w, scale, candidate, dark) {
  const choices = [1,2,5,10,25,50,100,250,500,1000];
  const length = choices.filter(km => km <= candidate).at(-1) || choices[0];
  const span = length * scale;
  const right = w - 12;
  const y = 24;
  ctx.fillStyle = ctx.strokeStyle = dark ? '#c1d0d3' : '#344d46'; ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(right-span,y-3); ctx.lineTo(right-span,y); ctx.lineTo(right,y); ctx.lineTo(right,y-3);
  ctx.stroke();
  ctx.textAlign = 'right'; ctx.font = '600 10px Arial,sans-serif';
  ctx.fillText(length + ' km',right,y-5);
}

function drawMap(canvas, center, km, geometry, dark = false) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return [];
  const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
  canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  ctx.setTransform(ratio,0,0,ratio,0,0);
  const origin = center || {lon:-96,lat:61};
  const ring = Math.min(w * .32, h * .345);
  const scale = center ? ring / km : Math.min(w / 5700,h / 4350);
  const cx = w / 2, cy = h * .49;
  const project = prepareProjection(origin,scale,cx,cy);
  const extent = Math.hypot(w,h) * .57 / scale;
  ctx.fillStyle = dark ? '#172e40' : geometry ? '#c3dce1' : '#e8ede6';
  ctx.fillRect(0,0,w,h);
  if (geometry) paintGeography(ctx,geometry,project,visibleBounds(origin,extent),dark);
  if (center) {
    ctx.strokeStyle = dark ? '#ec9a6b' : '#ae603f';
    ctx.fillStyle = dark ? 'rgba(237,154,107,.17)' : 'rgba(205,117,69,.145)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx,cy,ring,0,Math.PI*2); ctx.fill(); ctx.stroke();
  }
  drawScale(ctx,w,scale,Math.min(.23*w,72)/scale,dark);

  const neighbours = center ? nearbyPlaces({center,radiusKm:extent,includeBroad:false},Infinity)
    .filter(p => p.id !== center.id).sort((a,b) => (b.population || 0) - (a.population || 0)) :
    nationalLabels.map(([name,province]) => lookup(name,province)).filter(Boolean);
  const points = center ? [center,...neighbours] : neighbours;
  const occupied = [[w-95,0,w,30],[0,h-30,w,h]];
  const hits = [];
  const overlaps = (a,b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  ctx.textAlign = 'left'; ctx.lineJoin = 'round';
  for (const place of points) {
    const selected = place.id === center?.id;
    const [px,py] = project(place.lon,place.lat);
    if (px < 9 || px > w - 9 || py < 12 || py > h-22) continue;
    ctx.font = (selected ? '700 13px' : '500 11px') + ' Arial,sans-serif';
    const tw = ctx.measureText(place.name).width;
    const options = [[px+7,py-5],[px+7,py+13],[px-7-tw,py-5],[px-7-tw,py+13]];
    let box;
    for (const [x,y] of options) {
      const next = [x-3,y-12,x+tw+3,y+3];
      if (next[0] >= 2 && next[2] <= w-2 && next[1] >= 2 && next[3] < h-3 && !occupied.some(a => overlaps(a,next))) { box = next; break; }
    }
    if (!box && !selected) continue;
    ctx.beginPath(); ctx.arc(px,py,selected ? 5 : 2.4,0,Math.PI*2);
    ctx.fillStyle = selected ? (dark ? '#ffb17e' : '#a84f2e') : (dark ? '#d1dedd' : '#577068'); ctx.fill();
    if (selected) { ctx.lineWidth=2; ctx.strokeStyle='#fff'; ctx.stroke(); }
    if (box) {
      const x = box[0] + 3, y = box[1] + 12;
      ctx.lineWidth = 3; ctx.strokeStyle = dark ? '#253b47' : '#f6f8ef'; ctx.strokeText(place.name,x,y);
      ctx.fillStyle = dark ? '#f3f4ed' : selected ? '#583322' : '#30483d'; ctx.fillText(place.name,x,y);
      occupied.push(box);
      hits.push({place,box,dot:[px,py]});
    }
    if (hits.length >= 12) break;
  }
  return hits;
}

export function setupAreaPicker({area = null, onChange}) {
  const dialog = byId('area-picker');
  const openButton = byId('area-open');
  const search = byId('area-search');
  const options = byId('area-options');
  const range = byId('area-radius');
  const broad = byId('area-broad');
  const canvas = byId('area-preview');
  const heroMap = byId('mast-area-map');
  let applied = canonicalArea(area);
  let draftCenter = null, draftKm = 50;
  let choices = [], highlighted = -1, mapData, hits = [], frame = 0;
  let heroFrame = 0;

  function redrawHero() {
    cancelAnimationFrame(heroFrame);
    heroFrame = requestAnimationFrame(() => {
      drawMap(heroMap,applied?.center,applied?.radiusKm,mapData,true);
    });
  }
  function fetchMapIfNeeded() {
    if (!mapData) void loadBasemap().then(data => { mapData = data; redrawHero(); redraw(); });
  }

  function setArea(next) {
    applied = canonicalArea(next);
    byId('area-current').textContent = activeText(applied);
    openButton.setAttribute('aria-label','Change coverage area. Current area: ' + activeText(applied));
    byId('mast-area-label').textContent = applied ? locationText(applied.center) + ' · ' + applied.radiusKm + ' km' : 'Canada-wide coverage';
    byId('mast-default-map').hidden = true;
    heroMap.hidden = false;
    heroMap.setAttribute('aria-label',activeText(applied) + ' coverage map');
    redrawHero(); fetchMapIfNeeded();
  }
  function redraw() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!dialog.open) return;
      hits = drawMap(canvas,draftCenter,draftKm,mapData);
      const caption = draftCenter ? draftKm + ' km from ' + draftCenter.name : 'Canada-wide coverage';
      byId('area-map-caption').textContent = mapData === null ? caption + ' · Base map unavailable' : caption;
      canvas.setAttribute('aria-label', draftCenter ? 'Map showing a ' + draftKm + ' kilometre radius from ' + locationText(draftCenter) : 'Map of Canada and selected communities');
    });
  }
  function closeOptions() {
    options.hidden = true;
    search.setAttribute('aria-expanded','false');
    search.removeAttribute('aria-activedescendant');
    highlighted = -1;
  }
  function mark(index, scroll = true) {
    if (!choices.length) return;
    highlighted = (index + choices.length) % choices.length;
    for (const [i,node] of [...options.children].entries()) node.setAttribute('aria-selected',String(i === highlighted));
    const option = options.children[highlighted];
    search.setAttribute('aria-activedescendant',option.id);
    if (scroll) option.scrollIntoView({block:'nearest'});
  }
  function showOptions() {
    const typed = search.value.trim();
    const query = draftCenter && typed === locationText(draftCenter) ? '' : typed;
    choices = query ? searchPlaces(query,12) : suggested.map(name => lookup(name)).filter(Boolean);
    options.replaceChildren();
    highlighted = -1;
    search.removeAttribute('aria-activedescendant');
    if (!choices.length) {
      const note = document.createElement('div');
      note.className = 'no-place'; note.textContent = 'No matching community. Try a nearby city or town.';
      options.append(note);
    } else {
      choices.forEach((place,index) => {
        const row = document.createElement('div');
        row.setAttribute('role','option'); row.setAttribute('aria-selected','false');
        row.dataset.index = String(index); row.id = 'area-option-' + index;
        const name = document.createElement('span'); name.textContent = place.name;
        const province = document.createElement('small'); province.textContent = place.province;
        row.append(name,province); options.append(row);
      });
    }
    options.hidden = false;
    search.setAttribute('aria-expanded','true');
    byId('area-search-status').textContent = choices.length + ' matching communities';
  }
  function updateControls() {
    range.value = String(radiusSteps.indexOf(draftKm));
    range.setAttribute('aria-valuetext',draftKm + ' kilometres');
    byId('area-radius-value').value = draftKm + ' km';
    byId('area-apply').disabled = !draftCenter;
    redraw();
  }
  function choose(place) {
    if (!place) return;
    draftCenter = place;
    search.value = locationText(place);
    closeOptions(); updateControls();
  }
  function close() { closeOptions(); dialog.close(); openButton.focus({preventScroll:true}); }
  function apply(next) { setArea(next); onChange(applied); close(); }

  openButton.addEventListener('click',() => {
    draftCenter = applied?.center || null; draftKm = applied?.radiusKm || 50;
    broad.checked = applied?.includeBroad ?? true;
    search.value = draftCenter ? locationText(draftCenter) : '';
    closeOptions(); dialog.showModal(); byId('area-heading').focus({preventScroll:true});
    updateControls();
    fetchMapIfNeeded();
  });
  byId('area-close').addEventListener('click',close);
  byId('area-cancel').addEventListener('click',close);
  byId('area-reset').addEventListener('click',() => apply(null));
  byId('area-apply').addEventListener('click',() => {
    if (draftCenter) apply({center:draftCenter,radiusKm:draftKm,includeBroad:broad.checked});
  });
  search.addEventListener('focus',() => { search.select(); showOptions(); });
  search.addEventListener('click',() => { if (options.hidden) showOptions(); });
  search.addEventListener('input',() => {
    if (draftCenter && search.value !== locationText(draftCenter)) draftCenter = null;
    showOptions(); updateControls();
  });
  search.addEventListener('keydown',event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (options.hidden) showOptions();
      if (choices.length) mark(event.key === 'ArrowDown' ? highlighted+1 : highlighted < 0 ? choices.length-1 : highlighted-1);
    } else if (event.key === 'Enter' && !options.hidden) {
      event.preventDefault();
      choose(highlighted >= 0 ? choices[highlighted] : draftCenter || choices[0]);
    } else if (event.key === 'Escape' && !options.hidden) {
      event.preventDefault(); event.stopPropagation(); closeOptions();
    } else if (event.key === 'Tab') closeOptions();
  });
  options.addEventListener('click',event => {
    const row = event.target.closest('[role=option]');
    if (row) choose(choices[Number(row.dataset.index)]);
  });
  range.addEventListener('input',() => { draftKm = radiusSteps[Number(range.value)]; updateControls(); });
  dialog.addEventListener('pointerdown',event => {
    if (!event.target.closest('.place-control')) closeOptions();
  });
  dialog.addEventListener('click',event => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close();
  });
  dialog.addEventListener('close',closeOptions);
  canvas.addEventListener('click',event => {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const hit = hits.find(({box,dot}) => (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]) || Math.hypot(x-dot[0],y-dot[1]) <= 7);
    if (hit) choose(hit.place);
  });
  if ('ResizeObserver' in window) {
    new ResizeObserver(redraw).observe(canvas);
    new ResizeObserver(redrawHero).observe(heroMap);
  } else window.addEventListener('resize',() => { redraw(); redrawHero(); });
  setArea(area);
  return {setArea};
}
