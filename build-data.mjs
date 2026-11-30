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

const [rows23, rows26, geometry23, geometry26, supplemental] = await Promise.all([
  csv(oldCsv), csv(newCsv), read(oldMap).then(JSON.parse), read(newMap).then(JSON.parse),
  extraMap ? read(extraMap).then(JSON.parse) : null,
]);

const sections = new Map();
const entries = (code) => {
  if (!/^03099\d{5}$/.test(code)) throw new Error(`CUSEC ajeno a Orihuela: ${code}`);
  if (!sections.has(code)) sections.set(code, { code, data: {}, boundary: {} });
  return sections.get(code);
};

for (const row of rows23) {
  const section = entries(row.CUSEC);
  if (section.data[2023]) throw new Error(`Sección repetida en 2023: ${row.CUSEC}`);
  const valid = votesFor(row.VALIDOS, row.CUSEC);
  if (!valid) throw new Error(`Faltan votos válidos: ${row.CUSEC}`);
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

attachBoundaries(geometry23, 2023);
attachBoundaries(geometry26, 2026);
if (supplemental) attachBoundaries(supplemental, 2026, true);

const sorted = [...sections.values()].sort((first, second) => first.code.localeCompare(second.code));
for (const section of sorted) {
  for (const parties of Object.values(section.data)) parties.sort((first, second) => second.votes - first.votes || first.id.localeCompare(second.id));
  const [prior, current] = [section.boundary[2023], section.boundary[2026]];
  section.sameBoundary = !!prior && !!current && JSON.stringify(prior) === JSON.stringify(current);
}

const report = Object.fromEntries([2023, 2026].map(year => {
  const present = sorted.filter(section => section.data[year]);
  return [year, { sections: present.length, votes: present.flatMap(section => section.data[year]).reduce((sum, party) => sum + party.votes, 0), noGeometry: present.filter(section => !section.boundary[year]).map(section => section.code) }];
}));
console.log(JSON.stringify({ ...report, matchingBoundaries: sorted.filter(section => section.sameBoundary).length }, null, 2));
await writeFile(target, `window.ORIHUELA_SECTIONS = ${JSON.stringify(sorted)};\n`, 'utf8');
