import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const raiz = new URL('../../', import.meta.url);
const leer = (p: string) => readFileSync(new URL(p, raiz), 'utf8');
const pagina = leer('public/fuentes/index.html');

/** Cada servidor de donde bajamos datos y cómo figura en la página. Si se suma una fuente, el test avisa que falta nombrarla. */
const QUIEN: Record<string, string> = {
  'ssl.smn.gob.ar': 'SMN', 'www.smn.gob.ar': 'SMN', 'alerta.ina.gob.ar': 'INA', 'www.ina.gob.ar': 'INA', 'www.inumet.gub.uy': 'INUMET',
  'cap-sources.s3.amazonaws.com': 'DMH', 'www.meteorologia.gov.py': 'DMH', 'apiprevmet3.inmet.gov.br': 'INMET', 'avisos.inmet.gov.br': 'INMET',
  'archivos.meteochile.gob.cl': 'DMC', 'www.meteochile.gob.cl': 'DMC', 'sace.sgb.gov.br': 'SGB', 'aviationweather.gov': 'METAR',
  'tgftp.nws.noaa.gov': 'Globos sonda', 'www.ncei.noaa.gov': 'IGRA', 'www.cpc.ncep.noaa.gov': 'Centro de Predicción Climática', 'noaa-goes19.s3.amazonaws.com': 'GOES-19',
  'noaa-gfs-bdp-pds.s3.amazonaws.com': 'GFS', 'storage.googleapis.com': 'ECMWF', 'opendata.dwd.de': 'ICON', 'gibs.earthdata.nasa.gov': 'NASA, GIBS y FIRMS', 'ftp.cpc.ncep.noaa.gov': 'Centro de Predicción Climática', 'tiles.openfreemap.org': 'OpenFreeMap',
};
/** Solo aparecen en explicaciones o en el índice de emisores; no traen datos que se muestren. */
const NO_DATOS = new Set(['alert-hub-sources.s3.amazonaws.com', 'www.hidro.gob.ar', 'registry.opendata.aws', 'www.spc.noaa.gov', 'github.com', 'www.w3.org']);

test('fuentes: cada servidor de datos está en la página', () => {
  const hosts = new Set<string>();
  for (const f of readdirSync(new URL('server/providers/', raiz), { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.ts') && !x.includes('test')))
    for (const m of leer(`server/providers/${f}`).matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]+)/g)) hosts.add(m[1]);
  const faltan = [...hosts].filter((h) => !NO_DATOS.has(h) && !(QUIEN[h] && pagina.includes(QUIEN[h])));
  assert.deepEqual(faltan, []);
});

test('fuentes: tiene contacto, y guardarla no pisa la página principal en el celu', () => {
  assert.match(pagina, /mailto:aalexandergonzalez5@gmail\.com/);
  assert.match(leer('public/sw.js'), /req\.mode === 'navigate' && url\.pathname === '\/'/);
});

test('licencias: están todos los programas que usa la web', () => {
  const t = leer('public/licencias.txt');
  for (const k of Object.keys(JSON.parse(leer('package.json')).dependencies)) assert.ok(t.includes(`\n${k} `), k);
});
