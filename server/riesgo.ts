/** Grilla del mapa de riesgo: los peligros de un día en cada casilla de la región, con las mismas cuentas que un punto. */
import { createHash } from 'node:crypto';
import { setImmediate as ceder } from 'node:timers/promises';
import { CAJA, CAPAS, latDe, lonDe, partesDe, peligrosDia, SIN_DATO, type CapaRiesgo, type RiesgoResponse } from '../shared/riesgo.ts';
import type { ModelStore } from './providers/modelos/index.ts';
import { cellOf } from './providers/modelos/region.ts';

export async function calcularRiesgo(m: Pick<ModelStore, 'dia'>, fecha: string): Promise<RiesgoResponse> {
  const d = m.dia(fecha), N = CAJA.ni * CAJA.nj;
  const g = Object.fromEntries(CAPAS.map((k) => [k, Buffer.alloc(N)])) as Record<CapaRiesgo, Buffer>;
  const u8 = (x: number) => Math.max(0, Math.min(254, Math.round(x)));
  const muestra = partesDe(d.en(cellOf(-64, -31)));
  for (let j = 0; j < CAJA.nj; j++) {
    for (let i = 0; i < CAJA.ni; i++) {
      const c = cellOf(lonDe(i), latDe(j)), k = j * CAJA.ni + i;
      if (!d.llueve(c)) continue;
      const ds = d.en(c), p = peligrosDia(ds);
      g.tormenta[k] = p.tormenta.c;
      g.granizo[k] = p.granizo.c;
      g.rafagas[k] = p.rafagas.c;
      g.supercelda[k] = p.supercelda.c;
      g.lluvia[k] = p.lluvia.c;
      g.tam[k] = p.granizo.tam;
      g.kmh[k] = u8(Math.max(p.rafagas.kmh, p.rafagas.viento ?? 0));
      g.mm[k] = u8(p.lluvia.mm);
      partesDe(ds, p.tormenta.c).forEach((q, h) => (g[`p${h}` as CapaRiesgo][k] = q ? q.c : SIN_DATO));
    }
    // Que el servidor siga atendiendo mientras tanto.
    if (j % 4 === 3) await ceder();
  }
  return { fecha, modelos: d.modelos, partes: muestra.map((q) => q !== null), capas: Object.fromEntries(CAPAS.map((k) => [k, g[k].toString('base64')])) as RiesgoResponse['capas'] };
}

/** Se calcula cuando alguien lo pide, una sola vez por corrida y día. */
export function crearRiesgo(modelos: () => ModelStore | null) {
  const listo = new Map<number, { v: string; r: Promise<{ json: string; etag: string }> }>();
  return async (dia: number): Promise<{ json: string; etag: string } | null> => {
    const m = modelos(), fecha = m?.fechas()[dia];
    if (!m || !fecha) return null;
    const v = `${fecha}|${m.version()}`, hit = listo.get(dia);
    if (hit?.v === v) return hit.r;
    const r = calcularRiesgo(m, fecha).then((x) => {
      const json = JSON.stringify(x);
      return { json, etag: `"r${createHash('sha1').update(json).digest('hex').slice(0, 16)}"` };
    });
    listo.set(dia, { v, r });
    r.catch(() => listo.delete(dia));
    return r;
  };
}
