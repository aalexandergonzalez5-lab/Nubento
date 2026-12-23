/** El viento de los mapas de la sinóptica (ECMWF), siempre a mano para el rumbo de las tormentas: se relee cuando cambia la hora. */
import { en, NO, O, PASO } from '../shared/grilla.ts';
import type { Mapas } from './providers/sinoptica/mapas.ts';
import type { VientoEn } from './rumbo.ts';

const TRES_H = 3 * 3600_000, REVISA_MS = 10 * 60_000;
const NIVELES = ['850', '700', '500', '250'] as const;

export function vientoDeMapas(mapas: () => Mapas | null): VientoEn {
  let m: Record<string, Float32Array> | null = null, de = 0, visto = 0;
  const leer = async (now: number) => {
    const ms = mapas(), t = Math.round(now / TRES_H) * TRES_H;
    if (!ms) return;
    // La hora más cercana que haya.
    const h = [t, t - TRES_H, t + TRES_H].find((x) => ms.tiene(x));
    if (h === undefined) return;
    const v = await ms.valores(h, NIVELES.flatMap((n) => [`u${n}` as const, `v${n}` as const]));
    if (v) (m = v), (de = h);
  };
  return (lon, lat) => {
    const now = Date.now();
    if (now - visto > REVISA_MS || (!m && now - visto > 5000)) {
      visto = now;
      void leer(now).catch(() => undefined);
    }
    // Un viento de hace más de 9 h ya no sirve.
    if (!m || Math.abs(now - de) > 9 * 3600_000) return null;
    const x = (lon - O) / PASO, y = (NO - lat) / PASO;
    return NIVELES.map((n) => [en(m![`u${n}`], x, y), en(m![`v${n}`], x, y)]) as ReturnType<VientoEn>;
  };
}
