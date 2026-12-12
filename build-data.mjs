import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const [oldCsv, newCsv, oldMap, newMap, target, extraMap] = process.argv.slice(2);
if (!target) throw new Error('Uso: node build-data.mjs votos2023.csv votos2026.csv limites2023.geojson limites2026.geojson datos.js [limites-adicionales.geojson]');

const read = async path => (await readFile(resolve(path), 'utf8')).replace(/^\uFEFF/, '');
const fields = line => Array.from(line.matchAll(/(?:^|;)(?:"((?:[^"]|"")*)"|([^;]*))/g),
  ([, quoted, plain]) => quoted === undefined ? plain : quoted.replaceAll('""', '"'));

async function csv(path) {
  const [header, ...data] = (await read(path)).trimEnd().split(/\r?\n/);
  const columns = fields(header);
  return data.filter(Boolean).map(line => {
    const values = fields(line);
    if (values.length !== columns.length) throw new Error(`Fila incompleta: ${line}`);
    return Object.fromEntries(columns.map((key, i) => [key, values[i]]));
  });
}

const oldParties = {
  CJ: 'cj', FO: 'fo', PACMA: 'pacma', 'PARTIDO AUTÓNOMOS': 'partido-autonomos',
  PP: 'pp', PSOE: 'psoe', 'RECORTES CERO': 'recortes-cero', 'SUMAR-COMPROMÍS': 'sumar-compromis', VOX: 'vox',
};

const votesFor = (n, code) => {
  if (!/^\d+$/.test(n)) throw new Error(`Votos no válidos en ${code}: ${n}`);
  return Number(n);
};

const [rows23, rows26, geometry23, geometry26, supplemental, results26] = await Promise.all([
  csv(oldCsv), csv(newCsv), read(oldMap).then(JSON.parse), read(newMap).then(JSON.parse),
  extraMap ? read(extraMap).then(JSON.parse) : null,
  readFile(new URL('./participacion-2026.json', import.meta.url), 'utf8').then(JSON.parse),
]);

if (results26.eleccion !== '2026_11' || !Array.isArray(results26.siglas) || !results26.s) {
  throw new Error('El fichero de participación no corresponde al Congreso de noviembre de 2026.');
}

const sections = new Map();
const entries = (code) => {
  if (!/^03099\d{5}$/.test(code)) throw new Error(`CUSEC ajeno a Orihuela: ${code}`);
  if (!sections.has(code)) sections.set(code, { code, data: {}, boundary: {}, turnout: {} });
  return sections.get(code);
};

for (const row of rows23) {
  const section = entries(row.CUSEC);
  if (section.data[2023]) throw new Error(`Sección repetida en 2023: ${row.CUSEC}`);
  const valid = votesFor(row.VALIDOS, row.CUSEC);
  if (!valid) throw new Error(`Faltan votos válidos: ${row.CUSEC}`);
  const census = votesFor(row.CENSO, row.CUSEC);
  const voters = votesFor(row.VOTANTES, row.CUSEC);
  const abstentions = votesFor(row.ABSTENCIONES, row.CUSEC);
  if (!census || voters + abstentions !== census || valid + votesFor(row.NULOS, row.CUSEC) !== voters) {
    throw new Error(`La participación de 2023 no cuadra: ${row.CUSEC}`);
  }
  section.turnout[2023] = { census, voters, validVotes: valid };
  section.data[2023] = Object.entries(oldParties).map(([label, id]) => {
    const votes = votesFor(row[label], row.CUSEC);
    return { id, label, votes, share: votes / valid * 100 };
  });
  if (section.data[2023].reduce((sum, party) => sum + party.votes, 0) + Number(row.BLANCOS) !== valid) {
    throw new Error(`Los votos de 2023 no cuadran: ${row.CUSEC}`);
  }
}

for (const row of rows26) {
  const section = entries(row.CUSEC);
  const parties = section.data[2026] ??= [];
  if (parties.some(party => party.id === row.id_partido)) throw new Error(`Candidatura repetida en ${row.CUSEC}`);
  const share = Number(row.porcentaje.replace(',', '.'));
  if (!Number.isFinite(share) || share < 0 || share > 100) throw new Error(`Porcentaje no válido: ${row.CUSEC}`);
  parties.push({ id: row.id_partido, label: row.partido, votes: votesFor(row.votos, row.CUSEC), share });
}

// Each 2026 row holds the census, voters, blank ballots, null ballots and votes by signature.
const signatures = results26.siglas.map(label => label.normalize());
for (const [code, row] of Object.entries(results26.s)) {
  const parties = sections.get(code)?.data[2026];
  if (!parties || !Array.isArray(row) || row.length !== 4 + results26.siglas.length ||
      row.some(value => !Number.isSafeInteger(value) || value < 0)) {
    throw new Error(`Registro de participación de 2026 no válido: ${code}`);
  }
  const [census, voters, blank, invalid, ...votes] = row;
  if (!census || voters > census || votes.reduce((sum, count) => sum + count, blank + invalid) !== voters) {
    throw new Error(`La participación de 2026 no cuadra: ${code}`);
  }
  const votesByParty = new Map(parties.map(party => [party.label.normalize(), party.votes]));
  if (signatures.some((label, index) => (votesByParty.get(label) ?? 0) !== votes[index]) ||
      parties.some(party => !signatures.includes(party.label.normalize()))) {
    throw new Error(`Los votos del fichero de participación y del CSV de 2026 difieren: ${code}`);
  }
  sections.get(code).turnout[2026] = { census, voters, validVotes: voters - invalid };
}
for (const section of sections.values()) {
  if (section.data[2026] && !section.turnout[2026]) {
    throw new Error(`Falta la participación de 2026: ${section.code}`);
  }
}

function attachBoundaries(collection, year, supplement = false) {
  if (collection.type !== 'FeatureCollection') throw new Error(`Cartografía inválida: ${year}`);
  for (const feature of collection.features) {
    const code = feature.properties.CUSEC;
    if (!sections.has(code)) continue;
    const section = sections.get(code);
    if (section.boundary[year]) {
      if (supplement) continue;
      throw new Error(`Geometría repetida: ${code}`);
    }
    const geometry = feature.geometry;
    if (!geometry || !['MultiPolygon', 'Polygon'].includes(geometry.type)) throw new Error(`Polígono inválido: ${code}`);
    section.boundary[year] = geometry;
  }
}

function ringKey(ring) {
  // A closed ring can start at any vertex and run in either direction.
  const vertices = ring.slice(0, -1).map(point => JSON.stringify(point));
  const first = [...vertices].sort()[0];
  let key;
  for (const order of [vertices, [...vertices].reverse()]) {
    for (const [index, vertex] of order.entries()) {
      if (vertex !== first) continue;
      const rotated = order.slice(index).concat(order.slice(0, index)).join(',');
      if (key === undefined || rotated < key) key = rotated;
    }
  }
  return key;
}

function boundaryKey(geometry) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return JSON.stringify(polygons.map(([outline, ...holes]) =>
    JSON.stringify([ringKey(outline), holes.map(ringKey).sort()])).sort());
}

attachBoundaries(geometry23, 2023);
attachBoundaries(geometry26, 2026);
if (supplemental) attachBoundaries(supplemental, 2026, true);

const sorted = [...sections.values()].sort((first, second) => first.code.localeCompare(second.code));
for (const section of sorted) {
  for (const parties of Object.values(section.data)) parties.sort((first, second) => second.votes - first.votes || first.id.localeCompare(second.id));
  const [prior, current] = [section.boundary[2023], section.boundary[2026]];
  section.sameBoundary = !!prior && !!current && boundaryKey(prior) === boundaryKey(current);
}

const report = Object.fromEntries([2023, 2026].map(year => {
  const present = sorted.filter(section => section.data[year]);
  return [year, { sections: present.length, votes: present.flatMap(section => section.data[year]).reduce((sum, party) => sum + party.votes, 0), noGeometry: present.filter(section => !section.boundary[year]).map(section => section.code) }];
}));
console.log(JSON.stringify({ ...report, matchingBoundaries: sorted.filter(section => section.sameBoundary).length }, null, 2));
await writeFile(target, `window.ORIHUELA_SECTIONS = ${JSON.stringify(sorted)};\n`, 'utf8');
