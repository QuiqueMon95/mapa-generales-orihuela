'use strict';

const $ = id => document.getElementById(id);
const sections = window.ORIHUELA_SECTIONS ?? [];
const sectionById = new Map(sections.map(section => [section.code, section]));
const integer = new Intl.NumberFormat('es-ES', { minimumGroupingDigits: 1 });
const decimal = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signedDelta = new Intl.NumberFormat('es-ES', { signDisplay: 'exceptZero', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signedVotes = new Intl.NumberFormat('es-ES', { signDisplay: 'exceptZero' });
const comparisonDecimal = new Intl.NumberFormat('es-ES', { signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const axisDecimal = new Intl.NumberFormat('es-ES', { signDisplay: 'exceptZero', maximumFractionDigits: 1 });
const frontId = 'compromis-eupv-podem-erpv';
const sumarId = 'sumar-compromis';
const frontName = 'Compromis - Front Valencià';
const sumarName = 'Sumar-Compromís';
const blocByParty = new Map([
  ['pp', 'right'], ['vox', 'right'], ['salf', 'right'],
  ['psoe', 'left'], [frontId, 'left'],
]);
const voteBlocs = [['left', 'Izquierda'], ['other', 'Otros'], ['right', 'Derecha']];
const colors = {
  pp: '#1388bc', psoe: '#d53b45', vox: '#6d9d36', 'sumar-compromis': '#ba467d',
  [frontId]: '#dc7e37', salf: '#525a62', pacma: '#037e75', fo: '#806b97',
  cj: '#82662c', 'recortes-cero': '#9d5555', 'partido-autonomos': '#6879a1', pcte: '#b54349',
};
const partyColor = id => colors[id] ?? '#687b87';
const partyLabel = ({ id, label }) => id === frontId ? frontName : id === sumarId ? sumarName : label;
const mapColors = { light: '#fff0db', orange: '#d46318', loss: '#bc323e', equal: '#f0eee8', gain: '#23834b', missing: '#a7b4bc' };
const sectionOutline = { color: '#526673', width: .65, opacity: .22 };
const shortCode = code => `${code.slice(5, 7)}-${code.slice(7)}`;
const pct = share => `${decimal.format(share)} %`;
const remote = { map: null, ready: false, token: '', generation: 0 };
const storeKey = 'orihuela-public-mapbox-token';
const townView = { center: [-0.946, 38.0841], zoom: 13 };
const fitOptions = { padding: 48, maxZoom: 16 };

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

const mapYear = () => state.mode === 'history' ? 2023 : 2026;
const geometryFor = section => section.boundary[mapYear()];
const partiesFor = (section, year) => section.data[year] ?? [];
const previousPartyId = id => id === frontId ? sumarId : id;
const ranking = {
  winner: { index: 0, label: 'Ganador' },
  second: { index: 1, label: 'Segunda fuerza política' },
};
const mapRanking = () => ranking[state.mode === 'history' ? state.historyRank : state.mode];
const secondShareScales = Object.fromEntries([2023, 2026].map(year => {
  const shares = sections.filter(section => section.boundary[year])
    .map(section => partiesFor(section, year)[ranking.second.index]?.share)
    .filter(Number.isFinite);
  const min = Math.min(...shares);
  return [year, { min, span: Math.max(...shares) - min }];
}));

function municipalParties(year) {
  const parties = new Map();
  for (const section of sections) {
    for (const { id, label, votes } of partiesFor(section, year)) {
      const total = parties.get(id);
      if (total) total.votes += votes;
      else parties.set(id, { id, label, votes });
    }
  }
  return parties;
}

const currentParties = municipalParties(2026);
const previousParties = municipalParties(2023);
const partyOptions = [...currentParties.values()].sort((first, second) => second.votes - first.votes);
const state = {
  mode: 'winner', turnoutMode: 'current', historyRank: 'winner', partyId: currentParties.has(frontId) ? frontId : partyOptions[0]?.id,
  selected: (sections.find(section => section.sameBoundary) ?? sections[0])?.code ?? '', hovered: '',
};

function partyResult(section, year, party) {
  if (!party || !section.data[year]) return null;
  return partiesFor(section, year).find(result => result.id === party.id)
    ?? { id: party.id, label: party.label, votes: 0, share: 0 };
}

const partyMaps = new Map(partyOptions.map(party => {
  const previousParty = previousParties.get(previousPartyId(party.id));
  const results = new Map(sections.map(section => {
    const current = partyResult(section, 2026, party);
    const previous = partyResult(section, 2023, previousParty);
    const comparable = section.sameBoundary && current && previous;
    return [section.code, {
      current, previous, voteChange: comparable ? current.votes - previous.votes : null,
      shareChange: comparable ? current.share - previous.share : null,
    }];
  }));
  const rows = [...results.values()];
  return [party.id, {
    results, previousParty,
    maxShare: Math.max(0, ...rows.map(result => result.current?.share ?? 0)) || 1,
    maxChange: Math.max(0, ...rows.map(result => Math.abs(result.shareChange ?? 0))) || 1,
  }];
}));

const turnoutRate = figures => figures.voters / figures.census * 100;
function turnoutChange(section) {
  const { 2023: previous, 2026: current } = section.turnout ?? {};
  return section.sameBoundary && previous && current ? turnoutRate(current) - turnoutRate(previous) : null;
}

const turnoutSections = sections.filter(section => section.turnout?.[2026]);
const mappedTurnoutRates = turnoutSections.filter(geometryFor).map(section => turnoutRate(section.turnout[2026]));
const minTurnout = mappedTurnoutRates.length ? Math.min(...mappedTurnoutRates) : 0;
const maxTurnout = mappedTurnoutRates.length ? Math.max(...mappedTurnoutRates) : 100;
const maxTurnoutChange = Math.max(1, ...turnoutSections.map(section => Math.abs(turnoutChange(section) ?? 0)));
function municipalTotals(year) {
  const total = { census: 0, voters: 0, validVotes: 0 };
  for (const section of sections) {
    const figures = section.turnout?.[year];
    if (!figures) continue;
    total.census += figures.census;
    total.voters += figures.voters;
    total.validVotes += figures.validVotes;
  }
  return total;
}

const municipalTurnout = municipalTotals(2026);

function renderMunicipalSummary() {
  const previousTotals = municipalTotals(2023);
  if (!municipalTurnout.census || !previousTotals.census) return;

  const change = turnoutRate(municipalTurnout) - turnoutRate(previousTotals);
  const turnoutChangeLabel = $('municipalTurnoutChange');
  turnoutChangeLabel.append(element('strong', `${comparisonDecimal.format(change)} p. p.`), ' respecto a 2023');
  if (change) turnoutChangeLabel.classList.add(change > 0 ? 'vote-up' : 'vote-down');
  for (const [year, totals] of [[2026, municipalTurnout], [2023, previousTotals]]) {
    const row = element('div');
    const detail = element('dd');
    detail.append(element('strong', pct(turnoutRate(totals))),
      element('span', `${integer.format(totals.voters)} de ${integer.format(totals.census)} electores`));
    row.append(element('dt', year), detail);
    $('municipalTurnoutYears').append(row);
  }

  const compared = new Set(partyOptions.map(party => previousPartyId(party.id)));
  const rows = partyOptions.map(current => ({ current, previous: previousParties.get(previousPartyId(current.id)) }));
  for (const previous of previousParties.values()) {
    if (!compared.has(previous.id)) rows.push({ previous });
  }
  const share = (party, totals) => party ? party.votes / totals.validVotes * 100 : null;
  const featured = rows.slice(0, 6);
  const scale = Math.max(50, ...featured.flatMap(({ current, previous }) =>
    [share(current, municipalTurnout), share(previous, previousTotals)]));

  for (const [index, { current, previous }] of rows.entries()) {
    const party = current ?? previous;
    const currentShare = share(current, municipalTurnout);
    const previousShare = share(previous, previousTotals);
    const priorName = current && previous && current.id !== previous.id ? partyLabel(previous) : '';
    const color = partyColor(party.id);
    const row = element('tr');
    const name = element('th', partyLabel(party));
    name.scope = 'row';
    if (priorName) name.append(element('small', `2023 · ${priorName}`));
    row.append(name);
    for (const [result, percentage] of [[current, currentShare], [previous, previousShare]]) {
      const value = element('td', result ? pct(percentage) : '—');
      if (result) value.append(element('small', `${integer.format(result.votes)} votos`));
      row.append(value);
    }
    const delta = current && previous ? currentShare - previousShare : null;
    row.append(element('td', delta === null ? '—' : comparisonDecimal.format(delta),
      delta > 0 ? 'vote-up' : delta < 0 ? 'vote-down' : ''));
    $('municipalRows').append(row);
    if (index >= featured.length) continue;

    const item = element('li');
    item.style.setProperty('--party-color', color);
    item.append(element('h4', partyLabel(party)));
    for (const [year, percentage] of [[2026, currentShare], [2023, previousShare]]) {
      const bar = element('div', undefined, 'municipal-bar');
      const track = element('span', undefined, 'municipal-bar-track');
      track.setAttribute('aria-hidden', 'true');
      const fill = element('span', undefined, year === 2023 ? 'municipal-bar-prior' : '');
      fill.style.width = `${(percentage ?? 0) / scale * 100}%`;
      track.append(fill);
      bar.append(track, element('span', `${year} · `, 'visually-hidden'),
        element('span', percentage === null ? '—' : pct(percentage)));
      item.append(bar);
    }
    if (priorName) item.append(element('p', `2023 · ${priorName}`));
    $('municipalChart').append(item);
  }
  $('municipalSummary').hidden = false;
}

function mixColor(low, high, weight) {
  const tone = Math.min(1, Math.max(0, weight));
  const channels = [1, 3, 5].map(index => {
    const start = parseInt(low.slice(index, index + 2), 16);
    const end = parseInt(high.slice(index, index + 2), 16);
    return Math.round(start + (end - start) * tone).toString(16).padStart(2, '0');
  });
  return '#' + channels.join('');
}

function changeColor(change, maxChange) {
  if (change === null) return mapColors.missing;
  return mixColor(mapColors.equal, change < 0 ? mapColors.loss : mapColors.gain, Math.abs(change) / maxChange);
}

function sectionColor(section) {
  if (state.mode === 'turnout') {
    if (state.turnoutMode === 'change') return changeColor(turnoutChange(section), maxTurnoutChange);
    const current = section.turnout?.[2026];
    if (!current) return mapColors.missing;
    const tone = (turnoutRate(current) - minTurnout) / (maxTurnout - minTurnout || 1);
    return mixColor('#e5d9f1', '#633386', tone);
  }
  const rank = mapRanking();
  if (rank) {
    const year = mapYear();
    const party = partiesFor(section, year)[rank.index];
    if (!party) return mapColors.missing;
    const share = party.share;
    if (rank === ranking.second) {
      const { min, span } = secondShareScales[year];
      const position = span > 0 ? (share - min) / span : .5;
      return mixColor('#ffffff', partyColor(party.id), .28 + .72 * position);
    }
    let tone = .22 + share * .01;
    if (share > 20) tone = .42 + (share - 20) * .015;
    if (share > 40) tone = .72 + (share - 40) * .014;
    return mixColor('#ffffff', partyColor(party.id), tone);
  }
  const partyMap = partyMaps.get(state.partyId);
  if (!partyMap) return mapColors.missing;
  const { current, shareChange } = partyMap.results.get(section.code);
  if (state.mode === 'change') return changeColor(shareChange, partyMap.maxChange);
  if (!current) return mapColors.missing;
  const high = current.id === frontId ? mapColors.orange : partyColor(current.id);
  const low = current.id === frontId ? mapColors.light : mixColor('#ffffff', high, .12);
  return mixColor(low, high, current.share / partyMap.maxShare);
}

function features() {
  return {
    type: 'FeatureCollection',
    features: sections.filter(geometryFor).map(section => ({
      type: 'Feature', id: section.code, geometry: geometryFor(section),
      properties: { code: section.code, color: sectionColor(section) },
    })),
  };
}

function comparisonBars(section, votesByYear) {
  const group = element('div', undefined, 'comparison-bars');
  const partyOrder = [...new Set([2026, 2023].flatMap(year => votesByYear[year].map(party => party.id)))];
  for (const year of [2026, 2023]) {
    const current = votesByYear[year];
    const row = element('div', undefined, 'comparison-year');
    const heading = element('div', undefined, 'comparison-heading');
    heading.append(element('strong', String(year)));
    const turnout = section.turnout?.[year];
    if (turnout && state.mode !== 'turnout') {
      heading.append(element('span', `Abst. ${pct((turnout.census - turnout.voters) / turnout.census * 100)}`, 'comparison-note'));
    }
    row.append(heading);
    if (!current.length) {
      heading.append(element('span', 'Sin datos', 'comparison-note'));
    } else {
      const byParty = new Map(current.map(party => [party.id, party]));
      const visible = partyOrder.map(id => byParty.get(id)).filter(party => party?.share > 0);
      const stack = element('div', undefined, 'comparison-stack');
      stack.setAttribute('role', 'img');
      stack.setAttribute('aria-label', `${year}. ${visible.map(party => `${partyLabel(party)} ${pct(party.share)}`).join(', ')}`);
      for (const party of visible) {
        const segment = element('span');
        segment.style.width = `${party.share}%`;
        segment.style.backgroundColor = partyColor(party.id);
        segment.title = `${partyLabel(party)} · ${pct(party.share)} · ${integer.format(party.votes)} votos`;
        stack.append(segment);
      }
      row.append(stack);
    }
    group.append(row);
  }
  return group;
}

function resultsTable(section, year) {
  const table = element('table', undefined, 'results');
  const comparable = year === 2026;
  const caption = comparable ? 'Resultados de 2026. Diferencia entre 2026 y 2023 en puntos porcentuales.' : 'Resultados de 2023.';
  table.append(element('caption', caption, 'visually-hidden'));
  const headings = element('tr');
  for (const label of comparable ? ['Partido', 'Votos', '%', 'Dif.'] : ['Partido', 'Votos', '%']) {
    const cell = element('th', label);
    cell.scope = 'col';
    headings.append(cell);
  }
  const head = element('thead');
  head.append(headings);
  table.append(head);

  const body = element('tbody');
  const votes = partiesFor(section, year);
  for (const party of votes) {
    const row = element('tr');
    const name = element('th');
    name.scope = 'row';
    const marker = element('span', undefined, 'party-mark');
    marker.style.backgroundColor = partyColor(party.id);
    marker.setAttribute('aria-hidden', 'true');
    const partyName = element('span', partyLabel(party), 'party-name');
    name.append(marker, partyName);
    if (mobileMapSnapshot && mapRanking() === ranking.second && party === votes[ranking.second.index]) {
      name.append(element('small', '2.ª fuerza', 'second-rank'));
    }
    row.append(name, element('td', integer.format(party.votes)), element('td', pct(party.share)));
    if (comparable) {
      const { shareChange: change } = partyMaps.get(party.id).results.get(section.code);
      const delta = element('td', change === null ? '—' : signedDelta.format(change), 'vote-delta');
      if (change === null) delta.title = 'Sin comparación directa';
      else if (Math.abs(change) >= .05) delta.classList.add(change > 0 ? 'vote-up' : 'vote-down');
      row.append(delta);
    }
    body.append(row);
  }
  table.append(body);
  return table;
}

function partySummary(section, party, partyMap) {
  const { current, previous, voteChange, shareChange } = partyMap.results.get(section.code);
  const box = element('section', undefined, 'party-summary');
  box.style.setProperty('--party-color', partyColor(party.id));
  const list = element('dl');
  const figures = [
    { name: `2026 · ${partyLabel(party)}`, value: current ? `${pct(current.share)} · ${integer.format(current.votes)} votos` : 'Sin dato' },
    { name: partyMap.previousParty ? `2023 · ${partyLabel(partyMap.previousParty)}` : '2023',
      value: previous ? `${pct(previous.share)} · ${integer.format(previous.votes)} votos` : partyMap.previousParty ? 'Sin dato' : 'Sin candidatura comparable' },
    { name: 'Cambio 2026–2023', value: shareChange === null ? 'Sin comparación directa' : `${signedDelta.format(shareChange)} p. p.`,
      change: shareChange, context: voteChange === null ? '' : `${signedVotes.format(voteChange)} votos` },
  ];
  for (const { name, value, change, context } of figures) {
    const line = element('div');
    const result = element('dd', value);
    if (Number.isFinite(change) && Math.abs(change) >= .05) result.classList.add(change > 0 ? 'vote-up' : 'vote-down');
    if (context) result.append(element('span', ` · ${context}`, 'vote-delta-context'));
    line.append(element('dt', name), result);
    list.append(line);
  }
  box.append(list);
  return box;
}

function turnoutSummary(section) {
  const box = element('section', undefined, 'turnout-summary');
  const table = element('table', undefined, 'turnout-table');
  table.append(element('caption', 'Participación y abstención', 'visually-hidden'));
  const metrics = [
    ['Censo', figures => integer.format(figures.census)],
    ['Votantes', figures => integer.format(figures.voters)],
    ['Participación', figures => pct(turnoutRate(figures))],
    ['Abstención', figures => pct((figures.census - figures.voters) / figures.census * 100)],
  ];
  const head = table.createTHead().insertRow();
  for (const label of ['Año', ...metrics.map(([label]) => label)]) {
    const cell = element('th', label);
    cell.scope = 'col';
    head.append(cell);
  }
  const body = table.createTBody();
  for (const year of [2026, 2023]) {
    const row = body.insertRow();
    const title = element('th', String(year));
    title.scope = 'row';
    row.append(title);
    const figures = section.turnout?.[year];
    for (const [, format] of metrics) {
      row.append(element('td', figures ? format(figures) : '—'));
    }
  }
  box.append(table);
  const change = turnoutChange(section);
  const delta = change === null ? 'Sin comparación directa' : `Participación · ${signedDelta.format(change)} p. p. desde 2023`;
  box.append(element('p', delta, 'turnout-delta'));
  return box;
}

function blocSummary(section, parties) {
  const valid = section.turnout?.[2026]?.validVotes;
  if (!valid) return null;
  const votes = { left: 0, other: 0, right: 0 };
  for (const party of parties) votes[blocByParty.get(party.id) ?? 'other'] += party.votes;
  const blank = valid - votes.left - votes.other - votes.right;
  const block = element('section', undefined, 'bloc-summary');
  block.setAttribute('aria-label', 'Voto por bloques en 2026');
  const labels = element('dl', undefined, 'bloc-labels');
  const bar = element('div', undefined, 'bloc-bar');
  bar.setAttribute('aria-hidden', 'true');
  for (const [id, label] of voteBlocs) {
    const share = votes[id] / valid * 100;
    const group = element('div', undefined, `bloc-${id}`);
    group.append(element('dt', label), element('dd', pct(share)));
    labels.append(group);
    const segment = element('span', undefined, `bloc-${id}`);
    segment.style.width = `${share}%`;
    bar.append(segment);
  }
  const note = blank ? `Voto válido de 2026 · En blanco ${pct(blank / valid * 100)}` : 'Voto válido de 2026';
  block.append(labels, bar, element('p', note, 'bloc-note'));
  return block;
}

function detail() {
  const target = $('detail');
  const section = sectionById.get(state.selected);
  if (!section) {
    target.replaceChildren(element('p', 'Selecciona una sección en el mapa o en la lista para ver sus resultados.', 'detail-intro'));
    return;
  }
  const votesByYear = { 2026: partiesFor(section, 2026), 2023: partiesFor(section, 2023) };
  const year = mapYear();
  const heading = element('h2', `Sección ${shortCode(section.code)}`);
  const nodes = [];
  if (state.mode === 'turnout') nodes.push(turnoutSummary(section));
  const rank = mapRanking();
  if (rank) {
    const party = votesByYear[year][rank.index];
    if (party) nodes.push(element('p', `${rank.label} en ${year} · ${partyLabel(party)} · ${pct(party.share)} · ${integer.format(party.votes)} votos`, 'change-summary winner-summary'));
  }
  if ((state.mode === 'share' || state.mode === 'change') && partyMaps.has(state.partyId)) {
    nodes.push(partySummary(section, currentParties.get(state.partyId), partyMaps.get(state.partyId)));
  }
  if (!geometryFor(section)) nodes.push(element('p', 'Sección sin polígono en el mapa.', 'change-summary'));
  if (votesByYear[2023].length && votesByYear[2026].length && !section.sameBoundary) {
    nodes.push(element('p', 'Los límites censales de la sección difieren entre 2023 y 2026.', 'change-summary'));
  }
  const bars = comparisonBars(section, votesByYear);
  const results = resultsTable(section, year);
  const blocs = year === 2026 ? blocSummary(section, votesByYear[2026]) : null;
  const blocNodes = blocs ? [blocs] : [];
  const summary = element('div');
  const note = element('p', year === 2023 ? 'Votos y % de 2023.' : 'Votos y % de 2026 · Dif. en p. p. frente a 2023.', 'note');
  if (mobileMapSnapshot) {
    summary.append(heading, bars);
    target.replaceChildren(summary, results, ...blocNodes, ...nodes, note);
    fitMobilePartyList();
  } else {
    summary.append(heading, ...nodes, bars);
    target.replaceChildren(summary, results, note, ...blocNodes);
  }
}

function fitMobilePartyList() {
  if (!mobileMapSnapshot) return;
  const pane = $('detail');
  if (!pane.clientHeight) return;
  const bars = pane.querySelector('.comparison-bars');
  const results = pane.querySelector('.results');
  if (!bars || !results) return;
  const summary = pane.firstElementChild;
  if (bars.parentElement !== summary) summary.append(bars);
  const priorityEnd = pane.querySelector('.bloc-summary') ?? results;
  const priorityBottom = priorityEnd.getBoundingClientRect().bottom - pane.getBoundingClientRect().top + pane.scrollTop;
  if (priorityBottom > pane.clientHeight + 1) priorityEnd.after(bars);
}

const analysis = { partyId: null, sort: 'code', descending: false, rows: [] };
const analysisHeadings = document.querySelectorAll('[data-sort]');

function renderSectionTable() {
  const { rows, sort, descending } = analysis;
  const sorted = rows.slice().sort((first, second) => {
    const a = first[sort];
    const b = second[sort];
    const codeOrder = first.code.localeCompare(second.code);
    if (a === null || b === null) return Number(a === null) - Number(b === null) || codeOrder;
    const order = sort === 'code' ? codeOrder : a - b;
    return (descending ? -order : order) || codeOrder;
  });
  for (const button of analysisHeadings) {
    const heading = button.parentElement;
    if (button.dataset.sort === sort) heading.setAttribute('aria-sort', descending ? 'descending' : 'ascending');
    else heading.removeAttribute('aria-sort');
  }
  $('analysisRows').replaceChildren(...sorted.map(row => {
    const line = element('tr');
    const heading = element('th');
    heading.scope = 'row';
    const link = element('button', shortCode(row.code), 'section-link');
    link.type = 'button';
    link.dataset.analysisSection = row.code;
    heading.append(link);
    line.append(
      heading,
      element('td', row.winner),
      element('td', row.margin === null ? '—' : decimal.format(row.margin)),
      element('td', row.turnout === null ? '—' : pct(row.turnout)),
    );
    for (const change of [row.turnoutChange, row.partyChange]) {
      const cell = element('td', change === null ? '—' : comparisonDecimal.format(change));
      if (change === null) cell.title = 'Sin comparación directa';
      else if (Math.abs(change) >= .005) cell.classList.add(change > 0 ? 'vote-up' : 'vote-down');
      line.append(cell);
    }
    line.addEventListener('click', () => locateAnalysisSection(row.code));
    return line;
  }));
  $('analysisRows').closest('.analysis-table-frame').scrollTop = 0;
}

const chartChangeText = change => `${comparisonDecimal.format(change)} p. p.`;

function chartPointLabel(row) {
  return `Sección ${shortCode(row.code)} · Participación ${chartChangeText(row.turnoutChange)} · Voto ${chartChangeText(row.partyChange)}`;
}

function showChartPoint(row) {
  const readout = $('chartReadout');
  if (!row || row.turnoutChange === null || row.partyChange === null) {
    readout.textContent = 'Selecciona un punto para localizar la sección en el mapa.';
    return;
  }
  const coloredChange = change => element('span', chartChangeText(change),
    Math.abs(change) < .005 ? undefined : change > 0 ? 'vote-up' : 'vote-down');
  readout.replaceChildren(
    `Sección ${shortCode(row.code)} · Participación `, coloredChange(row.turnoutChange),
    ' · Voto ', coloredChange(row.partyChange),
  );
}

function fitVoteChart() {
  const plot = $('chartPlot');
  if (!plot.offsetHeight) return;
  const top = $('analysisHeading').getBoundingClientRect().top;
  const bottom = $('analysisChart').getBoundingClientRect().bottom;
  const chromeHeight = bottom - top - plot.getBoundingClientRect().height;
  const available = Math.floor(document.documentElement.clientHeight - chromeHeight - 12);
  plot.style.setProperty('--chart-fit-height', `${Math.max(90, available)}px`);
}

function renderVoteChart() {
  const rows = analysis.rows.filter(row => row.turnoutChange !== null && row.partyChange !== null);
  $('voteChart').hidden = !rows.length;
  const empty = $('chartEmpty');
  empty.hidden = Boolean(rows.length);
  const plot = $('chartPlot');
  plot.replaceChildren();
  if (!rows.length) {
    empty.textContent = partyMaps.get(state.partyId)?.previousParty
      ? 'Sin secciones con datos comparables para las dos variaciones.'
      : 'Sin candidatura comparable en 2023.';
    return;
  }

  const axisLimit = key => {
    const max = Math.max(.1, ...rows.map(row => Math.abs(row[key])));
    const step = max < 2 ? .2 : 2;
    return Math.ceil(max * 1.1 / step) * step;
  };
  const xLimit = axisLimit('turnoutChange');
  const yLimit = axisLimit('partyChange');
  for (const fraction of [0, .25, .5, .75, 1]) {
    const x = element('span', axisDecimal.format((fraction * 2 - 1) * xLimit), 'chart-tick chart-tick-x');
    x.style.left = `${fraction * 100}%`;
    const y = element('span', axisDecimal.format((1 - fraction * 2) * yLimit), 'chart-tick chart-tick-y');
    y.style.top = `${fraction * 100}%`;
    plot.append(x, y);
  }
  plot.style.setProperty('--point-color', partyColor(state.partyId));
  for (const row of rows) {
    const point = element('button', undefined, 'plot-point');
    point.type = 'button';
    const label = chartPointLabel(row);
    point.setAttribute('aria-label', label);
    point.title = label;
    point.dataset.analysisSection = row.code;
    point.style.left = `${50 + row.turnoutChange / xLimit * 50}%`;
    point.style.top = `${50 - row.partyChange / yLimit * 50}%`;
    const preview = () => showChartPoint(row);
    point.addEventListener('pointerenter', preview);
    point.addEventListener('focus', preview);
    point.addEventListener('click', () => locateAnalysisSection(row.code));
    plot.append(point);
  }
  const rising = rows.filter(row => row.turnoutChange > 0);
  const counts = $('chartCounts');
  if (!rising.length) {
    counts.textContent = 'La participación no aumentó en ninguna sección comparable.';
    return;
  }
  const gains = rising.filter(row => row.partyChange > 0).length;
  const losses = rising.filter(row => row.partyChange < 0).length;
  const unchanged = rising.length - gains - losses;
  const sectionCount = count => `${count} ${count === 1 ? 'sección' : 'secciones'}`;
  counts.replaceChildren(
    `Entre las secciones donde aumentó la participación, ${partyLabel(currentParties.get(state.partyId))} obtuvo un porcentaje de voto `,
    element('span', `mayor en ${sectionCount(gains)}`, gains ? 'vote-up' : undefined),
    unchanged ? ', ' : ' y ',
    element('span', `menor en ${sectionCount(losses)}`, losses ? 'vote-down' : undefined),
    unchanged ? ` e igual en ${sectionCount(unchanged)}.` : '.',
  );
}

function updateSectionAnalysis() {
  if (analysis.partyId === state.partyId) return;
  analysis.partyId = state.partyId;
  for (const button of analysisPartyButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.analysisParty === state.partyId));
  }
  const partyMap = partyMaps.get(state.partyId);
  analysis.rows = sections.filter(section => section.data[2026]).map(section => {
    const [winner, second] = partiesFor(section, 2026);
    const figures = section.turnout?.[2026];
    return {
      code: section.code,
      winner: winner ? partyLabel(winner) : '—',
      margin: winner && second ? Math.round((winner.share - second.share) * 100) / 100 : null,
      turnout: figures ? turnoutRate(figures) : null,
      turnoutChange: turnoutChange(section),
      partyChange: partyMap?.results.get(section.code).shareChange ?? null,
    };
  });
  renderSectionTable();
  renderVoteChart();
}

function highlightAnalysisSelection() {
  for (const control of document.querySelectorAll('[data-analysis-section]')) {
    if (control.dataset.analysisSection === state.selected) control.setAttribute('aria-current', 'true');
    else control.removeAttribute('aria-current');
  }
  showChartPoint(analysis.rows.find(item => item.code === state.selected));
}

const mobileLayout = window.matchMedia('(max-width: 820px)');
const mapLayout = $('mapLayout');
const outsideExpandedMap = document.querySelectorAll('.masthead, #municipalSummary, .toolbar, #sectionAnalysis, .credits');
let mobileMapSnapshot = null;

function expandMobileMap() {
  if (!mobileLayout.matches || mobileMapSnapshot) return;
  const map = remote.ready ? remote.map : null;
  mobileMapSnapshot = {
    scrollTop: window.scrollY, focus: document.activeElement, map,
    camera: map ? { center: map.getCenter(), zoom: map.getZoom() } : null,
    basicView: map ? null : { ...view, drag: null },
  };
  document.body.style.setProperty('--map-scroll-top', `${-mobileMapSnapshot.scrollTop}px`);
  document.body.classList.add('mobile-map-locked');
  mapLayout.classList.add('mobile-map-expanded');
  mapLayout.setAttribute('role', 'dialog');
  mapLayout.setAttribute('aria-modal', 'true');
  mapLayout.setAttribute('aria-label', 'Mapa electoral ampliado');
  for (const region of outsideExpandedMap) region.inert = true;
  const exit = $('closeExpandedMap');
  exit.hidden = false;
  exit.focus({ preventScroll: true });
}

function closeExpandedMap() {
  const snapshot = mobileMapSnapshot;
  if (!snapshot) return;
  mobileMapSnapshot = null;
  setMobileResults(false);
  detail();
  $('closeExpandedMap').hidden = true;
  mapLayout.classList.remove('mobile-map-expanded');
  for (const attribute of ['role', 'aria-modal', 'aria-label']) mapLayout.removeAttribute(attribute);
  document.body.classList.remove('mobile-map-locked');
  document.body.style.removeProperty('--map-scroll-top');
  for (const region of outsideExpandedMap) region.inert = false;
  if (remote.ready && remote.map === snapshot.map) {
    remote.map.resize();
    remote.map.jumpTo(snapshot.camera);
  } else if (!remote.ready && snapshot.basicView) {
    const [width, height] = viewport();
    const previous = snapshot.basicView;
    Object.assign(view, previous, {
      width, height, x: previous.x + (width - previous.width) / 2, y: previous.y + (height - previous.height) / 2,
    });
    drawBasic();
  } else showWholeMap();
  window.scrollTo(0, snapshot.scrollTop);
  const focus = snapshot.focus?.isConnected && snapshot.focus !== document.body ? snapshot.focus : $('showMobileResults');
  focus.focus({ preventScroll: true });
}

function setMobileResults(open, moveFocus = false) {
  const isOpen = mobileLayout.matches && open;
  $('sectionResults').classList.toggle('mobile-open', isOpen);
  const toggle = $('showMobileResults');
  toggle.hidden = isOpen || !sections.length;
  toggle.setAttribute('aria-expanded', String(isOpen));
  if (isOpen) $('detail').tabIndex = 0;
  else $('detail').removeAttribute('tabindex');
  if (moveFocus && mobileLayout.matches) $(isOpen ? 'closeMobileResults' : 'showMobileResults').focus({ preventScroll: true });
}

function visibleMobileMapHeight() {
  if (!mobileLayout.matches || !$('sectionResults').classList.contains('mobile-open')) return null;
  return $('sectionResults').getBoundingClientRect().top - $('map').getBoundingClientRect().top;
}

function mobileSectionFit() {
  const height = visibleMobileMapHeight();
  if (height === null) return null;
  const map = $('map');
  const controlsBottom = $('mapTools').getBoundingClientRect().bottom - map.getBoundingClientRect().top;
  const top = Math.min(Math.floor(height * .45), Math.max(24, Math.ceil(controlsBottom + 12)));
  return {
    height, top,
    sideMargin: Math.round(map.clientWidth * .21),
    verticalMargin: Math.round((height - top) * .16),
  };
}

function updateSelection(code, showResults = false) {
  if (remote.ready && state.selected !== code) $('addressStatus').hidden = true;
  state.selected = code;
  $('sectionSelect').value = code;
  const showMobile = showResults && code && mobileLayout.matches;
  if (showMobile) {
    expandMobileMap();
    setMobileResults(true);
  }
  detail();
  if (showMobile) $('detail').scrollTop = 0;
  highlightAnalysisSelection();
  drawBasic();
  if (remote.ready) remote.map.setFilter('selected-section', ['==', ['get', 'code'], code]);
}

function selectSectionOnMap(code) {
  const section = sectionById.get(code);
  const geometry = section && geometryFor(section);
  updateSelection(code, true);
  if (geometry) showWholeMap([geometry]);
  return geometry;
}

function selectSectionFromMap(code) {
  if (mobileLayout.matches) selectSectionOnMap(code);
  else updateSelection(code);
}

function locateAnalysisSection(code) {
  if (state.mode === 'history' && !sectionById.get(code)?.data[2023]) {
    state.mode = 'winner';
    updateView();
  }
  const geometry = selectSectionOnMap(code);
  if (!mobileLayout.matches) $(geometry ? 'map' : 'detail').scrollIntoView({ block: 'start' });
}

function updateHover(code = '') {
  if (state.hovered === code) return;
  state.hovered = code;
  if (remote.ready) {
    remote.map.setFilter('hovered-section', ['==', ['get', 'code'], code]);
    remote.map.getCanvas().style.cursor = code ? 'pointer' : '';
  } else {
    canvas.style.cursor = code ? 'pointer' : '';
    drawBasic();
  }
}

function updateView() {
  updateHover();
  const year = mapYear();
  const present = sections.filter(section => section.data[year]);
  if (!present.some(section => section.code === state.selected)) state.selected = present[0]?.code ?? '';
  const turnoutView = state.mode === 'turnout';
  const turnoutComparison = turnoutView && state.turnoutMode === 'change';
  const comparison = state.mode === 'change' || turnoutComparison;
  $('edition').textContent = comparison ? 'Congreso · Comparación 2023–2026'
    : year === 2023 ? 'Congreso · 23 de julio de 2023' : 'Congreso · 29 de noviembre de 2026';
  let subtitle = 'Resultados por sección censal';
  if (turnoutView && municipalTurnout.census) {
    subtitle = `Participación de Orihuela en 2026 · ${pct(turnoutRate(municipalTurnout))}`;
  } else if (year === 2023) {
    subtitle = `${mapRanking().label} por sección en 2023`;
  } else if (state.mode === 'share' || state.mode === 'change') {
    const party = currentParties.get(state.partyId);
    if (party) subtitle = partyLabel(party);
  }
  $('subtitle').textContent = subtitle;
  for (const button of document.querySelectorAll('[data-mode]')) button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode));
  $('sectionSelectLabel').textContent = year === 2023 ? 'Sección censal · 2023' : 'Sección censal';
  $('sectionSelect').replaceChildren(new Option('Elige una sección', ''), ...present.map(section => new Option(`${shortCode(section.code)}${geometryFor(section) ? '' : ' · Sin polígono'}`, section.code)));
  if (remote.ready) remote.map.getSource('sections').setData(features());
  updateSectionAnalysis();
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
const view = { scale: 1, baseScale: 1, x: 0, y: 0, width: 0, height: 0, drag: null, ready: false };
const mapHeight = latitude => Math.log(Math.tan(Math.PI / 4 + latitude * Math.PI / 360)) * 180 / Math.PI;
const latitudeAt = height => Math.atan(Math.sinh(height * Math.PI / 180)) * 180 / Math.PI;
const viewport = () => [canvas.clientWidth, canvas.clientHeight];

function fitBasic(scope, mobileFit = null) {
  const [width, height] = viewport();
  if (!width || !height) return;
  const fitTop = mobileFit?.top ?? 0;
  const fitHeight = (mobileFit?.height ?? height) - fitTop;
  const fitWidth = width - (mobileFit ? 2 * mobileFit.sideMargin : 44);
  const fitSpan = Math.max(20, fitHeight - (mobileFit ? 2 * mobileFit.verticalMargin : 70));
  const [left, bottom, right, top] = bounds(scope);
  view.scale = Math.min(fitWidth / (right - left), fitSpan / (mapHeight(top) - mapHeight(bottom)));
  if (!view.ready || scope.length > 1) view.baseScale = view.scale;
  view.x = width / 2 - (left + right) / 2 * view.scale;
  view.y = fitTop + (fitHeight - 16) / 2 + (mapHeight(top) + mapHeight(bottom)) / 2 * view.scale;
  view.width = width;
  view.height = height;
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
  brush.fillStyle = '#fff';
  brush.fillRect(0, 0, width, height);
  brush.lineJoin = 'round';
  let selected;
  let hovered;
  for (const section of sections) {
    const geometry = geometryFor(section);
    if (!geometry) continue;
    const shape = new Path2D();
    for (const polygon of polygons(geometry)) for (const ring of polygon) {
      ring.forEach(([lon, lat], i) => shape[i ? 'lineTo' : 'moveTo'](view.x + view.scale * lon, view.y - view.scale * mapHeight(lat)));
      shape.closePath();
    }
    brush.fillStyle = sectionColor(section);
    brush.fill(shape, 'evenodd');
    brush.strokeStyle = sectionOutline.color;
    brush.lineWidth = sectionOutline.width;
    brush.globalAlpha = sectionOutline.opacity;
    brush.stroke(shape);
    brush.globalAlpha = 1;
    if (section.code === state.selected) selected = shape;
    if (section.code === state.hovered) hovered = shape;
  }
  if (selected) {
    brush.strokeStyle = '#142934';
    brush.lineWidth = 2.4;
    brush.stroke(selected);
  }
  if (hovered) {
    brush.strokeStyle = '#171c22';
    brush.lineWidth = 2.6;
    brush.stroke(hovered);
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

function basicSectionAt(event) {
  const rect = canvas.getBoundingClientRect();
  return sectionAt([(event.clientX - rect.left - view.x) / view.scale, latitudeAt((view.y - event.clientY + rect.top) / view.scale)]);
}

canvas.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  view.drag = { x: event.clientX, y: event.clientY, moved: false };
  updateHover();
});
canvas.addEventListener('pointermove', event => {
  if (!event.isPrimary) return;
  if (!view.drag) {
    if (event.pointerType !== 'touch') updateHover(basicSectionAt(event)?.code);
    return;
  }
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
    const section = basicSectionAt(event);
    if (section) selectSectionFromMap(section.code);
  }
  view.drag = null;
});
canvas.addEventListener('pointerleave', () => updateHover());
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

new ResizeObserver(() => {
  if (remote.map) {
    remote.map.resize();
    return;
  }
  if (!canvas.isConnected) return;
  if (!view.ready) {
    fitBasic(allGeometry());
    return;
  }
  const [width, height] = viewport();
  view.x += (width - view.width) / 2;
  view.y += (height - view.height) / 2;
  view.width = width;
  view.height = height;
  drawBasic();
}).observe($('map'));

function clearRemote() {
  updateHover();
  remote.generation++;
  remote.ready = false;
  remote.map?.remove();
  remote.map = null;
  remote.token = '';
  $('addressForm').hidden = true;
  $('addressStatus').hidden = true;
  $('town').hidden = true;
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
  const mobileFit = geometry.length === 1 ? mobileSectionFit() : null;
  if (remote.ready) {
    remote.map.resize();
    const options = { ...fitOptions, duration: 350 };
    if (mobileFit) {
      options.maxZoom = 15.25;
      options.padding = {
        top: mobileFit.top + mobileFit.verticalMargin,
        right: mobileFit.sideMargin,
        bottom: Math.ceil($('map').clientHeight - mobileFit.height + mobileFit.verticalMargin),
        left: mobileFit.sideMargin,
      };
      options.retainPadding = false;
    }
    remote.map.fitBounds(bounds(geometry), options);
  } else fitBasic(geometry, mobileFit);
}

const mapboxAssets = 'https://api.mapbox.com/mapbox-gl-js/v3.36.0/mapbox-gl';
const onDisk = location.protocol === 'file:';
let mapboxLoading;
function loadMapbox() {
  if (mapboxLoading) return mapboxLoading;
  const css = element('link');
  css.rel = 'stylesheet';
  css.href = `${mapboxAssets}.css`;
  const script = element('script');
  script.src = `${mapboxAssets}${onDisk ? '-csp' : ''}.js`;
  const library = new Promise((resolve, reject) => {
    script.onload = () => resolve(window.mapboxgl);
    script.onerror = () => reject(new Error('No se pudo cargar Mapbox.'));
  });
  document.head.append(css, script);
  const workerCode = onDisk ? fetch(`${mapboxAssets}-csp-worker.js`, { signal: AbortSignal.timeout(10000) }).then(response => {
    if (!response.ok) throw new Error('No se pudo cargar el motor del mapa.');
    return response.text();
  }) : null;
  mapboxLoading = Promise.all([library, workerCode]).then(([sdk, code]) => {
    if (code) {
      const workerUrl = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
      sdk.workerClass = class extends Worker {
        constructor() { super(workerUrl, { type: 'classic' }); }
      };
    }
    return sdk;
  }).catch(error => {
    script.remove();
    css.remove();
    mapboxLoading = null;
    throw error;
  });
  return mapboxLoading;
}

async function useMapbox(token) {
  const [sdk, response] = await Promise.all([
    loadMapbox(),
    fetch(`https://api.mapbox.com/styles/v1/mapbox/light-v11?access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(10000) }),
  ]);
  if (!sdk?.supported()) throw new Error('Mapbox necesita un navegador con WebGL compatible.');
  if (!response.ok) throw new Error('Mapbox no pudo validar el token público para este visor.');
  const style = buildElectoralStyle(await response.json());
  clearRemote();
  const generation = remote.generation;
  $('map').replaceChildren();
  $('mapMessage').textContent = 'Cargando Mapbox…';
  $('mapMessage').hidden = false;
  $('basicZoom').hidden = true;
  sdk.accessToken = token;
  const map = new sdk.Map({
    container: $('map'), style, bounds: bounds(allGeometry()), fitBoundsOptions: fitOptions,
    maxPitch: 0, dragRotate: false,
  });
  remote.map = map;
  remote.token = token;
  map.addControl(new sdk.NavigationControl({ showCompass: false }), 'top-right');

  await new Promise((resolve, reject) => {
    const expiry = setTimeout(() => reject(new Error('Mapbox tardó demasiado en cargar.')), 16000);
    map.once('style.load', () => {
      clearTimeout(expiry);
      if (generation !== remote.generation) { reject(new Error('Se cambió el mapa durante la carga.')); return; }
      try {
        map.addSource('sections', { type: 'geojson', data: features() });
        map.addLayer({ id: 'section-fill', type: 'fill', source: 'sections', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': .84 } }, 'base-water');
        map.addLayer({
          id: 'section-outline', type: 'line', source: 'sections',
          paint: { 'line-color': sectionOutline.color, 'line-width': sectionOutline.width, 'line-opacity': sectionOutline.opacity },
        }, 'callejero-borde');
        map.addLayer({ id: 'selected-section', type: 'line', source: 'sections', filter: ['==', ['get', 'code'], state.selected], paint: { 'line-color': '#193440', 'line-width': 2.1 } }, 'callejero-borde');
        const firstLabel = map.getStyle().layers.find(layer => layer.type === 'symbol')?.id;
        map.addLayer({ id: 'hovered-section', type: 'line', source: 'sections', filter: ['==', ['get', 'code'], ''], layout: { 'line-join': 'round' }, paint: { 'line-color': '#171c22', 'line-width': 2.6 } }, firstLabel);
        map.on('click', 'section-fill', event => selectSectionFromMap(event.features[0].properties.code));
        map.on('mousemove', 'section-fill', event => updateHover(event.features[0]?.properties.code));
        map.on('mouseleave', 'section-fill', () => updateHover());
        map.on('movestart', () => updateHover());
        remote.ready = true;
        $('mapMessage').hidden = true;
        $('addressForm').hidden = false;
        $('town').hidden = false;
        const selected = sectionById.get(state.selected);
        if (mobileMapSnapshot && visibleMobileMapHeight() !== null && selected && geometryFor(selected)) {
          showWholeMap([geometryFor(selected)]);
        }
        resolve();
      } catch (error) { reject(error); }
    });
  });
}

async function loadConfiguredMapboxToken() {
  const isLocal = onDisk || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (!isLocal) {
    if (location.protocol !== 'https:') return '';
    const token = document.querySelector('meta[name="orihuela-mapbox-token"]')?.content.trim();
    return token?.startsWith('pk.') ? token : '';
  }

  return new Promise(resolve => {
    const script = element('script');
    script.src = 'mapbox.local.js';
    script.onload = () => resolve(window.ORIHUELA_MAPBOX_TOKEN || '');
    script.onerror = () => resolve('');
    document.head.append(script);
  });
}

async function activateMapboxOnOpen() {
  let saved = '';
  try { saved = localStorage.getItem(storeKey) || ''; } catch { /* Storage may be disabled. */ }

  const configured = await loadConfiguredMapboxToken();
  const tokens = new Set([saved, configured].filter(Boolean));
  for (const token of tokens) {
    try {
      await useMapbox(token);
      return;
    } catch (error) {
      console.warn('Error al iniciar Mapbox:', String(error.message).replace(/pk\.[\w.-]+/g, '[token]'));
      useBasic();
    }
  }
  if (tokens.size) {
    const status = $('addressStatus');
    status.textContent = 'No se pudo cargar el callejero de Mapbox. El mapa básico sigue disponible.';
    status.hidden = false;
  }
}

function roadLines(source, id, classes, { minzoom, widths, casingWidths, opacity, casingOpacity }) {
  const layer = {
    type: 'line', source, 'source-layer': 'road', minzoom,
    filter: ['all', ['==', ['geometry-type'], 'LineString'], ['in', ['get', 'class'], ['literal', classes]]],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
  };
  return [
    { ...layer, id: `${id}-borde`, paint: { 'line-color': '#8c9fa9', 'line-opacity': casingOpacity, 'line-width': ['interpolate', ['linear'], ['zoom'], ...casingWidths] } },
    { ...layer, id, paint: { 'line-color': '#fff', 'line-opacity': opacity, 'line-width': ['interpolate', ['linear'], ['zoom'], ...widths] } },
  ];
}

function buildElectoralStyle(original) {
  const source = original.layers.find(layer => layer['source-layer'] === 'road' && layer.type === 'line')?.source;
  if (!source || !original.sources[source]) throw new Error('El estilo de Mapbox no incluye el callejero.');

  const geographicLabels = new Set(['place_label', 'natural_label']);
  const waterLabels = new Set(['waterway-label', 'water-line-label', 'water-point-label']);
  const highwayClasses = ['motorway', 'motorway_link', 'trunk', 'trunk_link'];
  const name = ['downcase', ['to-string', ['get', 'name']]];
  const streetNameOnly = [
    'all',
    ['has', 'name'],
    ['!=', ['get', 'name'], ['get', 'ref']],
    ['!', ['in', ['get', 'class'], ['literal', highwayClasses]]],
    ['!', ['in', ['slice', name, 0, 3], ['literal', ['cv-', 'ap-', 'rm-']]]],
    ['!', ['in', ['slice', name, 0, 2], ['literal', ['a-', 'n-', 'e-']]]],
    ['!=', ['slice', name, 0, 9], 'carretera'],
    ['!', ['in', ['slice', name, 0, 5], ['literal', ['ctra.', 'ctra ', 'crta.', 'crta ']]]],
    ['!=', ['slice', name, 0, 9], 'autopista'],
    ['!=', ['slice', name, 0, 7], 'autovía'],
    ['!=', ['slice', name, 0, 7], 'autovia'],
  ];

  const labels = original.layers.flatMap(layer => {
    if (layer.type !== 'symbol' || !layer.layout?.['text-field'] || layer.source !== source) return [];
    const isStreet = layer['source-layer'] === 'road' && !layer.layout['icon-image'] && !/shield|exit|number|golf|ferry|aerial/i.test(layer.id);
    const isPlace = geographicLabels.has(layer['source-layer']) && (layer['source-layer'] === 'place_label' || waterLabels.has(layer.id));
    if (!(isStreet || isPlace) || layer.id === 'block-number-label') return [];
    const layout = { ...layer.layout };
    delete layout['icon-image'];
    const label = { ...layer, layout, paint: { ...layer.paint, 'text-color': '#263a46', 'text-halo-color': '#fff', 'text-halo-width': 1.15 } };
    if (isStreet) {
      label.layout['text-field'] = ['get', 'name'];
      label.filter = layer.filter ? ['all', layer.filter, streetNameOnly] : streetNameOnly;
    }
    return [label];
  });

  const localClasses = ['street', 'street_limited', 'service', 'pedestrian'];
  const mainClasses = [...highwayClasses, 'primary', 'secondary', 'tertiary', 'primary_link', 'secondary_link', 'tertiary_link', 'link'];
  const streetsUrl = 'mapbox://mapbox.mapbox-streets-v8';
  return {
    version: 8,
    glyphs: original.glyphs,
    sources: {
      [source]: { ...original.sources[source], url: streetsUrl },
      'general-water': { type: 'vector', url: streetsUrl, maxzoom: 10 },
    },
    layers: [
      { id: 'white-background', type: 'background', paint: { 'background-color': '#fff' } },
      { id: 'base-water', type: 'fill', source: 'general-water', 'source-layer': 'water', paint: { 'fill-color': '#eff4f7', 'fill-opacity': .56 } },
      { id: 'base-waterways', type: 'line', source, 'source-layer': 'waterway', minzoom: 10, filter: ['==', ['get', 'class'], 'river'],
        paint: { 'line-color': '#dfe8ec', 'line-opacity': .58, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, .7, 15, 3.3, 17, 6.3] } },
      ...roadLines(source, 'callejero', localClasses, {
        minzoom: 12, widths: [12, .4, 16, 1.15, 19, 3.2], casingWidths: [12, .7, 16, 1.65, 19, 4],
        opacity: ['interpolate', ['linear'], ['zoom'], 12, .18, 16, .28, 19, .39], casingOpacity: .18,
      }),
      ...roadLines(source, 'carreteras-principales', mainClasses, {
        minzoom: 7, widths: [7, .75, 11, 1.55, 16, 2.8, 19, 6], casingWidths: [7, 1.35, 11, 2.2, 16, 3.75, 19, 7.2],
        opacity: ['interpolate', ['linear'], ['zoom'], 7, .72, 13, .51, 19, .6], casingOpacity: .36,
      }),
      ...labels,
    ],
  };
}

let openViewMenu = null;

function closeViewMenu(restoreFocus = false) {
  if (!openViewMenu) return;
  const { trigger, menu } = openViewMenu;
  openViewMenu = null;
  menu.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
  if (restoreFocus) trigger.focus();
}

function positionViewMenu() {
  if (!openViewMenu) return;
  const { menu } = openViewMenu;
  menu.style.left = '';
  const overflow = menu.getBoundingClientRect().right - document.documentElement.clientWidth + 12;
  if (overflow > 0) menu.style.left = `${-Math.ceil(overflow)}px`;
}

const partyChoices = partyOptions.map(party => ({ value: party.id, label: partyLabel(party) }));
const turnoutChoices = [
  { value: 'current', label: 'Nivel en 2026' },
  { value: 'change', label: 'Variación con 2023' },
];
const historyChoices = [
  { value: 'winner', label: 'Ganador por sección de 2023' },
  { value: 'second', label: 'Segunda fuerza política de 2023' },
];
const viewMenus = {
  turnout: { stateKey: 'turnoutMode', choices: turnoutChoices },
  history: { stateKey: 'historyRank', choices: historyChoices },
  share: { stateKey: 'partyId', choices: partyChoices },
  change: { stateKey: 'partyId', choices: partyChoices },
};

for (const trigger of document.querySelectorAll('[data-mode]')) {
  const { mode } = trigger.dataset;
  const menu = $(trigger.getAttribute('aria-controls'));
  if (!menu) {
    trigger.addEventListener('click', () => {
      closeViewMenu();
      state.mode = mode;
      updateView();
    });
    continue;
  }
  const { stateKey, choices } = viewMenus[mode];
  const options = choices.map(({ value, label }) => {
    const option = element('button', label);
    option.type = 'button';
    option.addEventListener('click', () => {
      state.mode = mode;
      state[stateKey] = value;
      closeViewMenu(true);
      updateView();
    });
    return option;
  });
  menu.replaceChildren(...options);
  trigger.addEventListener('click', () => {
    const wasOpen = openViewMenu?.trigger === trigger;
    closeViewMenu();
    if (wasOpen) return;
    for (const [index, option] of options.entries()) {
      option.setAttribute('aria-pressed', String(state.mode === mode && state[stateKey] === choices[index].value));
    }
    openViewMenu = { trigger, menu };
    trigger.setAttribute('aria-expanded', 'true');
    menu.hidden = false;
    positionViewMenu();
  });
}

function dismissViewMenuOutside(event) {
  if (openViewMenu && !openViewMenu.trigger.parentElement.contains(event.target)) closeViewMenu();
}

document.addEventListener('click', dismissViewMenuOutside);
document.addEventListener('focusin', dismissViewMenuOutside);
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (openViewMenu) {
    event.preventDefault();
    closeViewMenu(true);
  } else if ($('sectionResults').classList.contains('mobile-open')) {
    event.preventDefault();
    setMobileResults(false, true);
  } else if (mobileMapSnapshot) {
    event.preventDefault();
    closeExpandedMap();
  }
});
window.addEventListener('resize', positionViewMenu);
const analysisPartyButtons = partyChoices.map(({ value, label }) => {
  const button = element('button', label);
  button.type = 'button';
  button.dataset.analysisParty = value;
  button.style.setProperty('--party-color', partyColor(value));
  button.addEventListener('click', () => {
    if (state.partyId === value) return;
    state.partyId = value;
    updateView();
  });
  return button;
});
$('analysisParties').replaceChildren(...analysisPartyButtons);
for (const button of analysisHeadings) button.addEventListener('click', () => {
  const sort = button.dataset.sort;
  analysis.descending = sort === analysis.sort ? !analysis.descending : sort === 'turnout';
  analysis.sort = sort;
  renderSectionTable();
  highlightAnalysisSelection();
});
$('chartPlot').addEventListener('pointerleave', highlightAnalysisSelection);
const chartResize = new ResizeObserver(() => requestAnimationFrame(fitVoteChart));
chartResize.observe($('analysisHeading').parentElement);
chartResize.observe($('analysisChart'));
window.addEventListener('resize', fitVoteChart);
window.addEventListener('resize', fitMobilePartyList);
$('sectionSelect').addEventListener('change', event => selectSectionOnMap(event.target.value));
$('showMobileResults').addEventListener('click', () => {
  selectSectionOnMap(state.selected);
  $('closeMobileResults').focus({ preventScroll: true });
});
$('closeMobileResults').addEventListener('click', () => setMobileResults(false, true));
$('closeExpandedMap').addEventListener('click', closeExpandedMap);
mobileLayout.addEventListener('change', () => {
  if (mobileMapSnapshot) closeExpandedMap();
  else setMobileResults(false);
});
$('fit').addEventListener('click', () => showWholeMap());
$('town').addEventListener('click', () => {
  if (remote.ready) remote.map.easeTo(townView);
});
$('zoomIn').addEventListener('click', () => zoomBasic(1.38));
$('zoomOut').addEventListener('click', () => zoomBasic(1 / 1.38));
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
    updateSelection(section.code, true);
    const mobileFit = mobileSectionFit();
    const offset = mobileFit ? (mobileFit.top + mobileFit.height - $('map').clientHeight) / 2 : 0;
    remote.map.easeTo({ center: point, zoom: 14, offset: [0, offset] });
    status.textContent = `${place.properties.full_address ?? place.properties.name} · Sección ${shortCode(section.code)}`;
    status.hidden = false;
  } catch {
    if (generation === remote.generation) status.textContent = 'La búsqueda de calles no está disponible en este momento.';
  } finally {
    submit.disabled = false;
  }
});

if (sections.length) {
  renderMunicipalSummary();
  setMobileResults(false);
  $('sectionAnalysis').hidden = false;
  useBasic();
  updateView();
  activateMapboxOnOpen();
} else {
  $('mapMessage').textContent = 'No se pudieron cargar los resultados electorales.';
}
