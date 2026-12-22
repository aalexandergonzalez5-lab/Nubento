/** Dónde va el ícono de cada alerta en el mapa y qué dice (sin DOM: se prueba solo). */
import type { WarningFeature, WarningLevel } from '../../shared/warnings.ts';
import { fenomenoDe } from './fenomeno.ts';
import { trae, type Icono } from './iconos.ts';
import { LEVEL_ORDER, acpType } from './logic.ts';

type Anillo = number[][];

/** El punto más «adentro» del polígono más grande: así el ícono no cae en un borde ni afuera de una zona curva. */
export function centro(g: WarningFeature['geometry']): [number, number] | null {
  if (!g) return null;
  const polis = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as Anillo[][];
  let mejor: Anillo | null = null, area = -1;
  for (const p of polis) {
    let a = 0;
    const r = p[0] ?? [];
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
    if (r.length > 2 && Math.abs(a) > area) [mejor, area] = [r, Math.abs(a)];
  }
  if (!mejor) return null;
  const cada = Math.ceil(mejor.length / 160);
  const r = mejor.filter((_, i) => i % cada === 0);
  const xs = r.map((p) => p[0]), ys = r.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  const kx = Math.cos(((y0 + h / 2) * Math.PI) / 180);
  let out: [number, number] = [x0 + w / 2, y0 + h / 2], top = -1;
  const N = 14;
  for (let a = 0; a < N; a++)
    for (let b = 0; b < N; b++) {
      const x = x0 + ((a + 0.5) / N) * w, y = y0 + ((b + 0.5) / N) * h;
      let dentro = false, d = Infinity;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [x1, y1] = r[j], [x2, y2] = r[i];
        if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) dentro = !dentro;
        const dx = (x2 - x1) * kx, dy = y2 - y1, px = (x - x1) * kx, py = y - y1;
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
        d = Math.min(d, (px - t * dx) ** 2 + (py - t * dy) ** 2);
      }
      if (dentro && d > top) [out, top] = [[x, y], d];
    }
  return out;
}

export interface Insignia {
  en: [number, number];
  icono: Icono;
  trae: Icono[];
  /** Nivel de la alerta, o el tipo de ACP. */
  color: WarningLevel | 'acp-fuertes' | 'acp-severas';
  /** Lugar en la pila cuando hay varios fenómenos en la misma zona. */
  fila: number;
  orden: number;
}

const centros = new Map<string, [number, number] | null>();

export function insignias(fs: WarningFeature[], viejos = new Set<string>()): Insignia[] {
  const vistos = new Set(fs.map((f) => f.properties.id));
  for (const k of centros.keys()) if (!vistos.has(k)) centros.delete(k);
  // Una por fenómeno y lugar: si la misma zona tiene varios horarios, queda el nivel más alto.
  const pilas = new Map<string, Insignia[]>();
  for (const f of fs) {
    const p = f.properties;
    if (viejos.has(p.id)) continue;
    if (!centros.has(p.id)) centros.set(p.id, centro(f.geometry));
    const en = centros.get(p.id);
    if (!en) continue;
    const acp = p.kind === 'acp';
    const icono = fenomenoDe(p.event);
    const i: Insignia = { en, icono, trae: trae(icono, p.event, p.description), color: acp ? (acpType(p.event) === 'severas' ? 'acp-severas' : 'acp-fuertes') : p.level, fila: 0, orden: acp ? 9 : LEVEL_ORDER[p.level] };
    const k = `${acp ? p.id : ''}${en[0].toFixed(1)},${en[1].toFixed(1)}`;
    const pila = pilas.get(k) ?? [];
    const ya = pila.findIndex((x) => x.icono === icono);
    if (ya < 0) pila.push(i);
    else {
      const otros = [...new Set([...pila[ya].trae, ...i.trae])];
      pila[ya] = { ...(i.orden > pila[ya].orden ? i : pila[ya]), trae: otros };
    }
    pilas.set(k, pila);
  }
  return [...pilas.values()].flatMap((pila) => pila.sort((a, b) => b.orden - a.orden).map((x, n) => ({ ...x, en: pila[0].en, fila: n })));
}
