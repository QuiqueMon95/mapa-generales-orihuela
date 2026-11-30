'use strict';

const $ = id => document.getElementById(id);
const sections = window.ORIHUELA_SECTIONS ?? [];
const sectionById = new Map(sections.map(section => [section.code, section]));
const integer = new Intl.NumberFormat('es-ES', { minimumGroupingDigits: 1 });
const decimal = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dates = { 2026: '29 de noviembre de 2026', 2023: '23 de julio de 2023' };
const colors = {
  pp: '#1388bc', psoe: '#d53b45', vox: '#6d9d36', 'sumar-compromis': '#ba467d',
  'compromis-eupv-podem-erpv': '#dc7e37', salf: '#525a62', pacma: '#037e75', fo: '#806b97',
  cj: '#82662c', 'recortes-cero': '#9d5555', 'partido-autonomos': '#6879a1', pcte: '#b54349',
};
const partyColor = id => colors[id] ?? '#687b87';
const gray = '#677887';
const unknown = '#ced8dd';
const shortCode = code => `${code.slice(5, 7)}-${code.slice(7)}`;
const pct = share => `${decimal.format(share)} %`;
const state = { year: 2026, mode: '0', selected: sections[0]?.code ?? '' };
const remote = { map: null, ready: false, token: '', generation: 0 };
const storeKey = 'orihuela-public-mapbox-token';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

const displayedYear = () => state.mode === 'change' ? 2026 : state.year;
const geometryFor = section => section.boundary[displayedYear()];
const partiesFor = (section, year) => section.data[year] ?? [];

function classification(section) {
  if (state.mode === 'change') {
    if (!section.sameBoundary) return { label: 'Sin comparación', color: unknown };
    const former = partiesFor(section, 2023)[0];
    const latest = partiesFor(section, 2026)[0];
    if (!former || !latest) return { label: 'Sin comparación', color: unknown };
    if (former.id === latest.id) return { label: 'Mismo ganador', color: gray };
    return { label: `Pasa a ${latest.label}`, color: partyColor(latest.id) };
  }
  const contenders = partiesFor(section, state.year);
  const party = contenders[Number(state.mode)];
  return party ? { label: party.label, color: partyColor(party.id) } : { label: 'Sin datos', color: unknown };
}

function features() {
  return {
    type: 'FeatureCollection',
    features: sections.filter(geometryFor).map(section => ({
      type: 'Feature', id: section.code, geometry: geometryFor(section),
      properties: { code: section.code, color: classification(section).color },
    })),
  };
}

function legend() {
  const items = new Map();
  for (const section of sections.filter(geometryFor)) {
    const { label, color } = classification(section);
    items.set(label, color);
  }
  const rows = [...items.entries()].map(([label, color]) => {
    const row = element('li');
    const swatch = element('span', undefined, 'swatch');
    swatch.style.backgroundColor = color;
    row.append(swatch, element('span', label));
    return row;
  });
  $('legend').replaceChildren(...rows);
}

function detail() {
  const target = $('detail');
  const section = sectionById.get(state.selected);
  if (!section) {
    target.replaceChildren(element('p', 'Selecciona una sección en el mapa o en la lista para ver sus resultados.', 'detail-intro'));
    return;
  }
  const year = displayedYear();
  const parties = partiesFor(section, year);
  const nodes = [element('h2', `Sección ${shortCode(section.code)}`), element('p', `Elecciones generales de ${year}`, 'note')];
  if (!geometryFor(section)) nodes.push(element('p', 'Resultados disponibles. Sin polígono en la cartografía utilizada.', 'change-summary'));
  if (state.mode === 'change') {
    const prior = partiesFor(section, 2023)[0];
    const current = partiesFor(section, 2026)[0];
    if (section.sameBoundary && prior && current) {
      nodes.push(element('p', `Ganador en 2023: ${prior.label} (${pct(prior.share)}). Ganador en 2026: ${current.label} (${pct(current.share)}).`, 'change-summary'));
    } else if (prior && current) {
      nodes.push(element('p', 'Sin comparación directa. Los contornos de los dos años difieren en la cartografía utilizada.', 'change-summary'));
    } else {
      nodes.push(element('p', 'Sin resultados en el archivo de 2023.', 'change-summary'));
    }
  }
  const rows = parties.map(party => {
    const row = element('li');
    const value = element('span', `${pct(party.share)} · `, 'quantity');
    value.append(element('small', integer.format(party.votes)));
    const bar = element('div', undefined, 'share-track');
    bar.setAttribute('aria-hidden', 'true');
    const fill = element('span');
    fill.style.width = `${party.share}%`;
    fill.style.backgroundColor = partyColor(party.id);
    bar.append(fill);
    row.append(element('span', party.label, 'party'), value, bar);
    return row;
  });
  const results = element('ol', undefined, 'results');
  results.setAttribute('aria-label', 'Candidaturas con porcentaje y votos');
  results.append(...rows);
  target.replaceChildren(...nodes, results);
}

function updateSelection(code) {
  state.selected = code;
  $('sectionSelect').value = code;
  detail();
  drawBasic();
  if (remote.ready) remote.map.setFilter('selected-section', ['==', ['get', 'code'], code]);
}

function updateView() {
  const year = displayedYear();
  const present = sections.filter(section => section.data[year]);
  if (!present.some(section => section.code === state.selected)) state.selected = present[0]?.code ?? '';
  $('edition').textContent = state.mode === 'change' ? 'Congreso · Comparación 2023–2026' : `Congreso · ${dates[year]}`;
  for (const button of document.querySelectorAll('[data-year]')) button.setAttribute('aria-pressed', String(Number(button.dataset.year) === year));
  for (const button of document.querySelectorAll('[data-mode]')) button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode));
  $('sectionSelect').replaceChildren(new Option('Elige una sección', ''), ...present.map(section => new Option(`${shortCode(section.code)}${geometryFor(section) ? '' : ' · Sin polígono'}`, section.code)));
  const count = present.filter(geometryFor).length;
  $('coverage').textContent = `${count} de ${present.length} secciones en el mapa`;
  if (state.mode === 'change') $('coverage').textContent += ` · ${present.filter(section => section.sameBoundary).length} comparables`;
  legend();
  if (remote.ready) remote.map.getSource('sections').setData(features());
  updateSelection(state.selected);
}

function polygons(geometry) {
  return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
}

function bounds(geometries) {
  const extent = [Infinity, Infinity, -Infinity, -Infinity];
  for (const geometry of geometries) {
    for (const polygon of polygons(geometry)) {
      for (const ring of polygon) for (const [lon, lat] of ring) {
        extent[0] = Math.min(extent[0], lon);
        extent[1] = Math.min(extent[1], lat);
        extent[2] = Math.max(extent[2], lon);
        extent[3] = Math.max(extent[3], lat);
      }
    }
  }
  return extent;
}

function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function sectionAt(point) {
  return sections.find(section => {
    const geometry = geometryFor(section);
    return geometry && polygons(geometry).some(([shell, ...holes]) => inRing(point, shell) && !holes.some(hole => inRing(point, hole)));
  });
}

const canvas = element('canvas', undefined, 'basic-map');
canvas.tabIndex = 0;
canvas.setAttribute('aria-label', 'Mapa de secciones. Usa las flechas para moverlo, o el selector de sección para consultar los resultados.');
const brush = canvas.getContext('2d');
const view = { scale: 1, baseScale: 1, x: 0, y: 0, drag: null, ready: false };
const mapHeight = latitude => Math.log(Math.tan(Math.PI / 4 + latitude * Math.PI / 360)) * 180 / Math.PI;
const latitudeAt = height => Math.atan(Math.sinh(height * Math.PI / 180)) * 180 / Math.PI;
const viewport = () => [canvas.clientWidth, canvas.clientHeight];

function fitBasic(scope) {
  const [width, height] = viewport();
  if (!width || !height) return;
  const [left, bottom, right, top] = bounds(scope);
  view.scale = Math.min((width - 44) / (right - left), (height - 70) / (mapHeight(top) - mapHeight(bottom)));
  if (!view.ready || scope.length > 1) view.baseScale = view.scale;
  view.x = width / 2 - (left + right) / 2 * view.scale;
  view.y = (height - 16) / 2 + (mapHeight(top) + mapHeight(bottom)) / 2 * view.scale;
  view.ready = true;
  drawBasic();
}

const allGeometry = () => sections.map(geometryFor).filter(Boolean);

function drawBasic() {
  if (!canvas.isConnected || !view.ready) return;
  const [width, height] = viewport();
  if (!width || !height) return;
  const density = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = width * density;
  canvas.height = height * density;
  brush.scale(density, density);
  brush.fillStyle = '#e8eef1';
  brush.fillRect(0, 0, width, height);
  brush.lineJoin = 'round';
  let selected;
  for (const section of sections) {
    const geometry = geometryFor(section);
    if (!geometry) continue;
    const shape = new Path2D();
    for (const polygon of polygons(geometry)) for (const ring of polygon) {
      ring.forEach(([lon, lat], i) => shape[i ? 'lineTo' : 'moveTo'](view.x + view.scale * lon, view.y - view.scale * mapHeight(lat)));
      shape.closePath();
    }
    brush.fillStyle = classification(section).color;
    brush.fill(shape, 'evenodd');
    brush.strokeStyle = '#fff';
    brush.lineWidth = 1.2;
    brush.stroke(shape);
    if (section.code === state.selected) selected = shape;
  }
  if (selected) {
    brush.strokeStyle = '#142934';
    brush.lineWidth = 2.4;
    brush.stroke(selected);
  }
}

function zoomBasic(multiplier, [x, y] = viewport().map(value => value / 2)) {
  const next = Math.max(view.baseScale * 0.68, Math.min(view.baseScale * 36, view.scale * multiplier));
  const scaleChange = next / view.scale;
  view.x = x + (view.x - x) * scaleChange;
  view.y = y + (view.y - y) * scaleChange;
  view.scale = next;
  drawBasic();
}

canvas.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  view.drag = { x: event.clientX, y: event.clientY, moved: false };
});
canvas.addEventListener('pointermove', event => {
  if (!view.drag || !event.isPrimary) return;
  const dx = event.clientX - view.drag.x;
  const dy = event.clientY - view.drag.y;
  if (!view.drag.moved && Math.hypot(dx, dy) < 3) return;
  view.drag = { x: event.clientX, y: event.clientY, moved: true };
  view.x += dx;
  view.y += dy;
  drawBasic();
});
canvas.addEventListener('pointerup', event => {
  if (!view.drag || !event.isPrimary) return;
  if (!view.drag.moved) {
    const rect = canvas.getBoundingClientRect();
    const section = sectionAt([(event.clientX - rect.left - view.x) / view.scale, latitudeAt((view.y - event.clientY + rect.top) / view.scale)]);
    if (section) updateSelection(section.code);
  }
  view.drag = null;
});
canvas.addEventListener('pointercancel', () => { view.drag = null; });
canvas.addEventListener('wheel', event => {
  if (!event.ctrlKey && document.activeElement !== canvas) return;
  event.preventDefault();
  zoomBasic(Math.exp(-event.deltaY * .002), [event.offsetX, event.offsetY]);
}, { passive: false });
canvas.addEventListener('keydown', event => {
  const offset = { ArrowUp: [0, 38], ArrowDown: [0, -38], ArrowLeft: [38, 0], ArrowRight: [-38, 0] }[event.key];
  if (offset) {
    event.preventDefault();
    view.x += offset[0];
    view.y += offset[1];
    drawBasic();
  }
});

new ResizeObserver(() => { if (canvas.isConnected) fitBasic(allGeometry()); }).observe($('map'));

function clearRemote() {
  remote.generation++;
  remote.ready = false;
  remote.map?.remove();
  remote.map = null;
  remote.token = '';
  $('addressForm').hidden = true;
  $('addressStatus').hidden = true;
}

function useBasic() {
  clearRemote();
  $('map').replaceChildren(canvas);
  $('mapMessage').hidden = true;
  $('fit').hidden = false;
  $('basicZoom').hidden = false;
  fitBasic(allGeometry());
}

function showWholeMap(geometry = allGeometry()) {
  if (remote.ready) remote.map.fitBounds(bounds(geometry), { padding: 48, duration: 350, maxZoom: 16 });
  else fitBasic(geometry);
}

const mapboxAssets = 'https://api.mapbox.com/mapbox-gl-js/v3.36.0/mapbox-gl';
let mapboxLoading;
function loadMapbox() {
  if (window.mapboxgl) return Promise.resolve(window.mapboxgl);
  if (mapboxLoading) return mapboxLoading;
  const css = element('link');
  css.rel = 'stylesheet';
  css.href = `${mapboxAssets}.css`;
  const script = element('script');
  script.src = `${mapboxAssets}.js`;
  document.head.append(css, script);
  mapboxLoading = new Promise((resolve, reject) => {
    script.onload = () => resolve(window.mapboxgl);
    script.onerror = () => { script.remove(); css.remove(); mapboxLoading = null; reject(new Error('No se pudo cargar Mapbox.')); };
  });
  return mapboxLoading;
}

async function useMapbox(token) {
  const sdk = await loadMapbox();
  if (!sdk?.supported()) throw new Error('Mapbox necesita un navegador con WebGL compatible.');
  const style = await fetch(`https://api.mapbox.com/styles/v1/mapbox/light-v11?access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(10000) });
  if (!style.ok) throw new Error('Mapbox no pudo validar el token público para este visor.');
  clearRemote();
  const generation = remote.generation;
  $('map').replaceChildren();
  $('mapMessage').textContent = 'Cargando Mapbox…';
  $('mapMessage').hidden = false;
  $('basicZoom').hidden = true;
  sdk.accessToken = token;
  const map = new sdk.Map({ container: $('map'), style: 'mapbox://styles/mapbox/light-v11', bounds: bounds(allGeometry()), fitBoundsOptions: { padding: 48 }, maxPitch: 0, dragRotate: false });
  remote.map = map;
  remote.token = token;
  map.addControl(new sdk.NavigationControl({ showCompass: false }), 'top-right');

  await new Promise((resolve, reject) => {
    const expiry = setTimeout(() => reject(new Error('Mapbox tardó demasiado en cargar.')), 16000);
    map.once('load', () => {
      clearTimeout(expiry);
      if (generation !== remote.generation) { reject(new Error('Se cambió el mapa durante la carga.')); return; }
      try {
        const firstLabel = map.getStyle().layers.find(layer => layer.type === 'symbol')?.id;
        map.addSource('sections', { type: 'geojson', data: features() });
        map.addLayer({ id: 'section-fill', type: 'fill', source: 'sections', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': .66 } }, firstLabel);
        map.addLayer({ id: 'section-outline', type: 'line', source: 'sections', paint: { 'line-color': '#fefefe', 'line-width': 1.2 } }, firstLabel);
        map.addLayer({ id: 'selected-section', type: 'line', source: 'sections', filter: ['==', ['get', 'code'], state.selected], paint: { 'line-color': '#142934', 'line-width': 2.8 } }, firstLabel);
        map.on('click', 'section-fill', event => updateSelection(event.features[0].properties.code));
        map.on('mouseenter', 'section-fill', () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', 'section-fill', () => { map.getCanvas().style.cursor = ''; });
        remote.ready = true;
        $('mapMessage').hidden = true;
        $('addressForm').hidden = false;
        resolve();
      } catch (error) { reject(error); }
    });
  });
}

function saveToken(token) {
  try {
    if (token) localStorage.setItem(storeKey, token);
    else localStorage.removeItem(storeKey);
  } catch { /* The current tab can still use Mapbox. */ }
}

for (const button of document.querySelectorAll('[data-year]')) button.addEventListener('click', () => {
  state.year = Number(button.dataset.year);
  if (state.mode === 'change') state.mode = '0';
  updateView();
});
for (const button of document.querySelectorAll('[data-mode]')) button.addEventListener('click', () => {
  state.mode = button.dataset.mode;
  if (state.mode === 'change') state.year = 2026;
  updateView();
});
$('sectionSelect').addEventListener('change', event => {
  const section = sectionById.get(event.target.value);
  updateSelection(event.target.value);
  if (section && geometryFor(section)) showWholeMap([geometryFor(section)]);
});
$('fit').addEventListener('click', () => showWholeMap());
$('zoomIn').addEventListener('click', () => zoomBasic(1.38));
$('zoomOut').addEventListener('click', () => zoomBasic(1 / 1.38));
$('openSettings').addEventListener('click', () => {
  $('token').value = remote.token;
  $('tokenError').hidden = true;
  $('settingsDialog').showModal();
});
$('cancelSettings').addEventListener('click', () => $('settingsDialog').close());
$('useBackup').addEventListener('click', () => {
  saveToken('');
  useBasic();
  $('settingsDialog').close();
});
$('mapboxForm').addEventListener('submit', async event => {
  event.preventDefault();
  const token = $('token').value.trim();
  const errorMessage = $('tokenError');
  const submit = event.submitter;
  if (!/^pk\.[\w.-]+$/.test(token)) {
    errorMessage.textContent = 'Introduce un token público que empiece por pk.';
    errorMessage.hidden = false;
    return;
  }
  submit.disabled = true;
  errorMessage.hidden = true;
  try {
    await useMapbox(token);
    saveToken(token);
    $('settingsDialog').close();
  } catch (error) {
    useBasic();
    errorMessage.textContent = error.message;
    errorMessage.hidden = false;
  } finally {
    submit.disabled = false;
  }
});
$('addressForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (!remote.ready) return;
  const status = $('addressStatus');
  const generation = remote.generation;
  const submit = event.submitter;
  status.hidden = false;
  status.textContent = 'Buscando…';
  submit.disabled = true;
  try {
    const params = new URLSearchParams({
      q: `${$('address').value.trim()}, Orihuela`, country: 'es', language: 'es',
      autocomplete: 'false', bbox: bounds(allGeometry()).join(','), limit: '5', access_token: remote.token,
    });
    const response = await fetch(`https://api.mapbox.com/search/geocode/v6/forward?${params}`, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('Geocoding unavailable');
    const { features: places } = await response.json();
    const place = places.find(candidate => sectionAt(candidate.geometry.coordinates));
    if (generation !== remote.generation) return;
    if (!place) { status.textContent = 'No se localizó esa dirección dentro de las secciones dibujadas.'; return; }
    const point = place.geometry.coordinates;
    const section = sectionAt(point);
    updateSelection(section.code);
    remote.map.easeTo({ center: point, zoom: 15.5 });
    status.textContent = `${place.properties.full_address ?? place.properties.name} · Sección ${shortCode(section.code)}`;
  } catch {
    if (generation === remote.generation) status.textContent = 'La búsqueda de calles no está disponible en este momento.';
  } finally {
    submit.disabled = false;
  }
});

if (sections.length) {
  useBasic();
  updateView();
  try {
    const saved = localStorage.getItem(storeKey);
    if (saved) useMapbox(saved).catch(() => useBasic());
  } catch { /* Local storage may be disabled. */ }
} else {
  $('mapMessage').textContent = 'No se pudieron cargar los resultados electorales.';
}
