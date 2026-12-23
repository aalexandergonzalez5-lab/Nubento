/** Grilla del mapa de riesgo: los peligros de un día en cada casilla de la región, con las mismas cuentas que un punto. */
import { createHash } from 'node:crypto';
import { setImmediate as ceder } from 'node:timers/promises';
import { CAJA, CAPAS, latDe, lonDe, partesDe, peligrosDia, SIN_DATO, tornadoPartes, type CapaRiesgo, type RiesgoResponse } from '../shared/riesgo.ts';
import type { ModelStore } from './providers/modelos/index.ts';
import { cellOf } from './providers/modelos/region.ts';
import { potencialEn, type Potenciales } from './potencial.ts';

export async function calcularRiesgo(m: Pick<ModelStore, 'dia'>, fecha: string, pot: Awaited<ReturnType<Potenciales['dia']>> = []): Promise<RiesgoResponse> {
  const d = m.dia(fecha), N = CAJA.ni * CAJA.nj;
  const g = Object.fromEntries(CAPAS.map((k) => [k, Buffer.alloc(N)])) as Record<CapaRiesgo, Buffer>;
  const muestra = partesDe(d.en(cellOf(-64, -31)));
  for (let j = 0; j < CAJA.nj; j++) {
    for (let i = 0; i < CAJA.ni; i++) {
      const c = cellOf(lonDe(i), latDe(j)), k = j * CAJA.ni + i;
      for (let h = 0; h < 4; h++) {
        const q = potencialEn(pot[h] ?? null, lonDe(i), latDe(j));
        g[`q${h}` as CapaRiesgo][k] = q?.c ?? SIN_DATO;
        g[`u${h}` as CapaRiesgo][k] = q?.r ?? SIN_DATO;
      }
      for (let h = 0; h < 4; h++) g[`t${h}` as CapaRiesgo][k] = SIN_DATO;
      if (!d.llueve(c)) continue;
      const ds = d.en(c), p = peligrosDia(ds), ps = partesDe(ds, p.tormenta.c);
      g.tormenta[k] = p.tormenta.c;
      g.granizo[k] = p.granizo.c;
      g.rafagas[k] = p.rafagas.c;
      g.supercelda[k] = p.supercelda.c;
      g.tornado[k] = p.tornado.r;
      g.lluvia[k] = p.lluvia.c;
      for (const id of ['granizo', 'rafagas', 'supercelda', 'lluvia'] as const) g[`f${id}`][k] = p[id].f;
      ps.forEach((q, h) => (g[`p${h}` as CapaRiesgo][k] = q ? q.c : SIN_DATO));
      tornadoPartes(ds, ps).forEach((x, h) => (g[`t${h}` as CapaRiesgo][k] = x?.r ?? SIN_DATO));
    }
    // Que el servidor siga atendiendo mientras tanto.
    if (j % 4 === 3) await ceder();
  }
  return { fecha, modelos: d.modelos, partes: muestra.map((q) => q !== null), capas: Object.fromEntries(CAPAS.map((k) => [k, g[k].toString('base64')])) as RiesgoResponse['capas'] };
}

/** Se calcula cuando alguien lo pide, una sola vez por corrida y día. */
export function crearRiesgo(modelos: () => ModelStore | null, pot: Potenciales) {
  const listo = new Map<number, { v: string; r: Promise<{ json: string; etag: string }> }>();
  return async (dia: number): Promise<{ json: string; etag: string } | null> => {
    const m = modelos(), fecha = m?.fechas()[dia];
    if (!m || !fecha) return null;
    const v = `${fecha}|${m.version()}|${pot.version()}`, hit = listo.get(dia);
    if (hit?.v === v) return hit.r;
    const r = pot.dia(fecha).catch(() => []).then((p) => calcularRiesgo(m, fecha, p)).then((x) => {
      const json = JSON.stringify(x);
      return { json, etag: `"r${createHash('sha1').update(json).digest('hex').slice(0, 16)}"` };
    });
    listo.set(dia, { v, r });
    r.catch(() => listo.delete(dia));
    return r;
  };
}
