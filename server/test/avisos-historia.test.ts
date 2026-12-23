import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { avisosA } from '../../shared/avisos-historia.ts';
import type { WarningFeature } from '../../shared/warnings.ts';
import { HistoriaAvisos } from '../avisos-historia.ts';

const H = 3_600_000, T0 = Date.parse('2026-12-22T12:00:00Z'), iso = (t: number) => new Date(t).toISOString();
const av = (id: string, kind: 'acp' | 'alerta', sent: number, expires: number, level = 'naranja', x = 0) =>
  ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 0]]] }, properties: { id, capId: id, kind, event: 'TORMENTAS', level, sent: iso(sent), onset: null, expires: iso(expires) } }) as unknown as WarningFeature;
const ids = (fs: WarningFeature[]) => fs.map((f) => f.properties.id).sort().join();

test('historial de avisos: cada hora muestra lo que estaba publicado', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'av-')), file = join(dir, 'h', 'avisos.gz');
  try {
    const h = new HistoriaAvisos(file), acp = av('acp1', 'acp', T0 - 0.5 * H, T0 + 1.5 * H), a1 = av('a1', 'alerta', T0 - 2 * H, T0 + 12 * H, 'amarillo');
    await h.anotar('acp', [acp], true, T0);
    await h.anotar('al', [a1], true, T0);
    // La alerta sube de nivel: la emisión nueva es de 12:40 y se ve a las 13:00. El ACP se retira antes de vencer.
    const a2 = av('a2', 'alerta', T0 + (40 / 60) * H, T0 + 12 * H, 'rojo');
    await h.anotar('al', [a2], true, T0 + H);
    await h.anotar('acp', [], true, T0 + H);
    const d = h.datos(T0 + 2 * H), en = (t: number) => ids(avisosA(t, [a2], d));
    assert.equal(en(T0 - 3 * H), '', 'antes de emitirse no existían');
    assert.equal(en(T0 - H), 'a1');
    assert.equal(en(T0), 'a1,acp1');
    assert.equal(en(T0 + 0.9 * H), 'a2,acp1', 'la vieja termina cuando se emitió la nueva');
    assert.equal(en(T0 + 1.2 * H), 'a2');
    assert.equal(d.desde, T0);
    // Se guarda y se vuelve a leer.
    await h.escrito();
    const b = new HistoriaAvisos(file);
    await b.lista;
    assert.deepEqual(b.datos(T0 + 2 * H), d);
    // A las 25 h de terminado se olvida.
    await b.anotar('acp', [], true, T0 + 27 * H);
    assert.equal(b.datos(T0 + 27 * H).cerrados.some((c) => c.f.properties.id === 'acp1'), false);
    await b.escrito();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('historial de avisos: una lectura con fallas no cierra nada y la misma alerta reemitida sigue de largo', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'av-'));
  try {
    const h = new HistoriaAvisos(join(dir, 'a.gz')), a = av('x1', 'alerta', T0 - H, T0 + 9 * H);
    await h.anotar('al', [a], true, T0);
    await h.anotar('al', [], false, T0 + 0.2 * H);
    assert.equal(h.datos(T0 + 0.3 * H).cerrados.length, 0);
    const otra = av('x2', 'alerta', T0 + 0.5 * H, T0 + 9 * H);
    await h.anotar('al', [otra], true, T0 + 0.5 * H);
    const d = h.datos(T0 + H);
    assert.equal(d.cerrados.length, 0);
    assert.equal(ids(avisosA(T0, [otra], d)), 'x2');
    // Más de una hora apagado: el registro completo empieza de nuevo.
    await h.anotar('al', [otra], true, T0 + 4 * H);
    assert.equal(h.datos(T0 + 4 * H).desde, T0 + 4 * H);
    await h.escrito();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
