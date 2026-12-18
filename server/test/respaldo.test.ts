import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Respaldo, groupsOf, identicalPairs } from '../providers/smn/respaldo.ts';
import type { WarningFeature } from '../../shared/warnings.ts';
import type { TextFile } from '../github-file.ts';

const H = 3600_000;
const now = Date.parse('2026-12-17T12:00:00Z');
/** Un aviso cuadrado de 1° centrado en (lon, lat). */
const sq = (id: string, lon: number, lat: number, sent: string, prov = 'X'): WarningFeature => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: [[[lon - 0.5, lat - 0.5], [lon + 0.5, lat - 0.5], [lon + 0.5, lat + 0.5], [lon - 0.5, lat + 0.5], [lon - 0.5, lat - 0.5]]] },
  properties: {
    id, capId: id, provider: 'SMN-AR', kind: 'alerta', event: 'Tormentas', headline: '', description: '', instruction: '', areaDesc: '', areaName: '',
    areaNameSource: 'estimado', zones: [{ id: prov, nombre: prov, provincia: prov, share: 1, cover: 1 }], severity: 'Moderate', urgency: '', certainty: '',
    level: 'amarillo', msgType: 'Update', sent, onset: new Date(now - H).toISOString(), expires: new Date(now + 10 * H).toISOString(), web: null, sourceUrl: '',
  },
});
const link = (ts: string, g: string, n: number) => `https://ssl.smn.gob.ar/feeds/CAP/xml_generados/CAP_${ts}_${g}_alertas_alertas_${n}.xml`;
const mem = (): TextFile & { last: string | null } => {
  const f = { persistente: true, donde: 'memoria', last: null as string | null, read: async () => f.last, write: async (t: string) => void (f.last = t),
    readBytes: async () => (f.last === null ? null : Buffer.from(f.last)), writeBytes: async (b: Buffer) => void (f.last = b.toString()) };
  return f;
};

// Emisión buena (05:36): llanura en Buenos Aires, "Patagonia" en San Luis.
const buena = [
  { link: link('20261217053638', 'Tormenta_Llanura', 1), features: [sq('L1', -60, -35, '2026-12-17T05:36:38-03:00', 'Buenos Aires')] },
  { link: link('20261217053640', 'Tormenta_Patagonia', 1), features: [sq('P1', -65.5, -34, '2026-12-17T05:36:40-03:00', 'San Luis')] },
];
// Emisión rota (09:31): Patagonia vino con lo mismo que Llanura.
const llanuraNueva = sq('L2', -60.2, -35.1, '2026-12-17T09:30:11-03:00', 'Buenos Aires');
const rota = [
  { link: link('20261217093143', 'Tormenta_Llanura', 1), features: [llanuraNueva] },
  { link: link('20261217093144', 'Tormenta_Patagonia', 1), features: [llanuraNueva] },
];

test('respaldo: detecta el grupo roto y usa su versión anterior', async () => {
  const file = mem();
  const r = new Respaldo(file);
  await r.ready;
  assert.equal(r.apply(groupsOf(buena), now).nota, null);
  const out = r.apply(groupsOf(rota), now);
  assert.deepEqual(identicalPairs(groupsOf(rota)), [['Tormenta_Llanura', 'Tormenta_Patagonia']]);
  assert.equal(out.extra.length, 1);
  assert.equal(out.extra[0].properties.zones[0].provincia, 'San Luis', 'vuelven las zonas de San Luis');
  assert.equal(out.extra[0].properties.respaldo, '2026-12-17T05:36:40-03:00');
  assert.match(out.nota!, /"Tormenta_Patagonia" vino como copia de "Tormenta_Llanura".*Se completó con la emisión anterior/);
  // El historial anota las dos emisiones y cuál vino rota.
  assert.equal(r.historial.length, 2);
  assert.equal(r.historial[1].grupos.find((g) => g.nombre === 'Tormenta_Patagonia')?.copiaDe, 'Tormenta_Llanura');
  // Se guarda y otro proceso (Render despierta) lo recupera.
  await new Promise((res) => setTimeout(res, 10));
  const r2 = new Respaldo(file);
  await r2.ready;
  assert.equal(r2.apply(groupsOf(rota), now).extra.length, 1, 'tras reiniciar, sigue completando');
});

test('respaldo: sin versión anterior no inventa nada; vencidas no vuelven', async () => {
  const r = new Respaldo(mem());
  await r.ready;
  const out = r.apply(groupsOf(rota), now);
  assert.equal(out.extra.length, 0);
  assert.match(out.nota!, /vinieron idénticos/);

  const r2 = new Respaldo(mem());
  await r2.ready;
  r2.apply(groupsOf(buena), now);
  assert.equal(r2.apply(groupsOf(rota), now + 11 * H).extra.length, 0, 'las de la emisión anterior ya vencieron');
});

test('respaldo: si después llega una emisión buena, se usa esa', async () => {
  const r = new Respaldo(mem());
  await r.ready;
  r.apply(groupsOf(buena), now);
  r.apply(groupsOf(rota), now);
  const buena2 = [
    { link: link('20261217150000', 'Tormenta_Llanura', 1), features: [sq('L3', -60, -35, '2026-12-17T15:00:00-03:00', 'Buenos Aires')] },
    { link: link('20261217150001', 'Tormenta_Patagonia', 1), features: [sq('P3', -66, -33, '2026-12-17T15:00:01-03:00', 'San Luis')] },
  ];
  const out = r.apply(groupsOf(buena2), now);
  assert.equal(out.extra.length, 0);
  assert.equal(out.nota, null);
});
