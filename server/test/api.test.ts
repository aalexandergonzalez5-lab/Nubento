import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApi } from '../api.ts';
import { simulatedUpstream } from '../providers/webmet/simulacion.ts';
import type { Fetcher } from '../providers/smn/index.ts';

const FX = join(import.meta.dirname, 'fixtures');
const fx = (f: string) => readFileSync(join(FX, f), 'utf8');

/** SMN falso con fixtures reales: ACP vacío, índice de alertas real y un CAP de alerta real para cada link. */
function fakeSmn(delayMs = 0) {
  let calls = 0;
  const fetcher: Fetcher = async (url) => {
    calls++;
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    if (url.includes('avisocortoplazo/rss')) return fx('real-acp-rss-vacio.xml');
    if (url.endsWith('/CAP/AR.php')) return fx('real-alertas-rss.xml');
    return fx('real-alerta-cap.xml');
  };
  return { fetcher, calls: () => calls };
}

const get = (path: string, headers: Record<string, string> = {}) => new Request(`https://nubento.example${path}`, { headers });

test('API a pedido (Netlify): actualiza los avisos al primer pedido, responde ETag/304 y no repite antes del intervalo', async () => {
  const smn = fakeSmn();
  const api = createApi({ fetcher: smn.fetcher, radarUpstream: simulatedUpstream(), polling: false });
  const r1 = (await api.handle(get('/api/warnings')))!;
  assert.equal(r1.status, 200);
  const body = await r1.json();
  assert.ok(body.data.features.length > 0, 'hay avisos');
  assert.match(r1.headers.get('netlify-cdn-cache-control') ?? '', /s-maxage=30/);
  const etag = r1.headers.get('etag')!;
  const n = smn.calls();

  const r2 = (await api.handle(get('/api/warnings', { 'if-none-match': etag })))!;
  assert.equal(r2.status, 304);
  assert.equal(smn.calls(), n, 'dentro del intervalo no vuelve a pedirle al SMN');
});

test('API a pedido: si el SMN tarda más que el tope, responde 503 "cargando" y termina después', async () => {
  const smn = fakeSmn(80);
  const api = createApi({ fetcher: smn.fetcher, radarUpstream: simulatedUpstream(), polling: false, waitBudgetMs: 20 });
  const r1 = (await api.handle(get('/api/warnings')))!;
  assert.equal(r1.status, 503);
  assert.equal(r1.headers.get('retry-after'), '3');
  await new Promise((r) => setTimeout(r, 400));
  const r2 = (await api.handle(get('/api/warnings')))!;
  assert.equal(r2.status, 200);
});

test('API: lugar, radar y rutas desconocidas', async () => {
  const api = createApi({ fetcher: fakeSmn().fetcher, radarUpstream: simulatedUpstream(), polling: false });
  const lugar = await (await api.handle(get('/api/lugar?lat=-31.42&lon=-64.18')))!.json();
  assert.deepEqual(lugar.lugar, { nombre: 'Capital', provincia: 'Córdoba' });
  assert.equal((await api.handle(get('/api/lugar?lat=x')))!.status, 400);

  const info = await (await api.handle(get('/api/radar')))!.json();
  assert.equal(info.simulation, true);
  const cuadros = await (await api.handle(get('/api/radar/cuadros?radares=RMA1,../x')))!.json();
  assert.ok(cuadros.frames.every((f: { radar: string }) => f.radar === 'RMA1'));
  const tile = (await api.handle(get(`/api/radar/teselas/colmax/${cuadros.frames[0].id}/7/42/76.png`)))!;
  assert.equal(tile.headers.get('content-type'), 'image/png');
  assert.equal((await api.handle(get(`/api/radar/teselas/inventado/${cuadros.frames[0].id}/7/42/76.png`)))!.status, 404);
  const vrad = await (await api.handle(get('/api/radar/cuadros?radares=RMA1&producto=vrad&filtro=1')))!.json();
  assert.deepEqual([vrad.product, vrad.filtered], ['vrad', false], 'VRAD no tiene versión filtrada');
  const crudo = await (await api.handle(get('/api/radar/cuadros?radares=RMA1&producto=zdr&filtro=0')))!.json();
  assert.deepEqual([crudo.product, crudo.filtered], ['zdr', false]);

  assert.equal((await api.handle(get('/api/nada')))!.status, 404);
  assert.equal(await api.handle(get('/index.html')), null, 'lo que no es /api/ no lo atiende');
});
