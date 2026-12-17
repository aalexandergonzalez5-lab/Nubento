/**
 * Núcleos de tormenta del OHMC agrupados: dos núcleos cuyos contornos se tocan (o casi), o el mismo núcleo visto
 * por dos radares, son una misma tormenta. Así el mapa dibuja UN contorno por tormenta (con lo peor de sus
 * núcleos) en vez de varios encimados, y al tocarla se ven los datos de toda la tormenta.
 * Sin DOM ni mapa: se puede probar con node --test.
 */
import type { StormCore } from '../../shared/radar.ts';

export type Core = StormCore & { radar: string; time: string };

export interface CoreGroup {
  cores: Core[];
  /** Contorno de toda la tormenta (envolvente convexa de los contornos de sus núcleos). */
  hull: [number, number][];
  lon: number;
  lat: number;
  /** Lo peor de sus núcleos (null: ninguno lo trae). */
  poh: number | null;
  meshMm: number | null;
  maxDbz: number;
  /** Tope más alto (m s.n.m. si viene del granizo, si no sobre el radar) y si es s.n.m. */
  topM: number | null;
  topAsl: boolean;
  /** Altura más alta de 45 dBZ (m s.n.m.), densidad de VIL máxima (g/m³) e isoterma de 0 °C (m s.n.m.). */
  h45: number | null;
  vild: number | null;
  h0: number | null;
  radars: string[];
  time: string;
}

const kmBetween = (lon1: number, lat1: number, lon2: number, lat2: number) =>
  Math.hypot((lon1 - lon2) * 111.32 * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180), (lat1 - lat2) * 110.57);

export function insideRing(ring: [number, number][], x: number, y: number): boolean {
  let o = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) o = !o;
  }
  return o;
}

/** Distancia mínima (km) entre dos contornos, contando sus vértices (0 si uno tiene un vértice dentro del otro). */
function ringGapKm(a: [number, number][], b: [number, number][]): number {
  if (a.some(([x, y]) => insideRing(b, x, y)) || b.some(([x, y]) => insideRing(a, x, y))) return 0;
  let d = Infinity;
  for (const [x1, y1] of a) for (const [x2, y2] of b) d = Math.min(d, kmBetween(x1, y1, x2, y2));
  return d;
}

/** Envolvente convexa (cadena monótona). */
export function convexHull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [];
  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  const up: [number, number][] = [];
  for (const q of [...p].reverse()) {
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}

/**
 * Agrupa los núcleos: se unen los que se superponen o quedan (casi pegados) a menos de `gapKm`, o cuyos centros están a menos de
 * `centerKm` (el mismo núcleo visto por dos radares). Los núcleos sin contorno usan un círculo chico.
 */
export function groupCores(cores: Core[], gapKm = 0.5, centerKm = 4): CoreGroup[] {
  const rings = cores.map((c) => c.ring ?? circle(c.lon, c.lat, 2));
  const parent = cores.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < cores.length; i++)
    for (let j = i + 1; j < cores.length; j++) {
      const a = cores[i];
      const b = cores[j];
      const cd = kmBetween(a.lon, a.lat, b.lon, b.lat);
      if (cd > 60) continue;
      if (cd <= centerKm || ringGapKm(rings[i], rings[j]) <= gapKm) parent[find(i)] = find(j);
    }
  const byRoot = new Map<number, number[]>();
  cores.forEach((_, i) => byRoot.set(find(i), [...(byRoot.get(find(i)) ?? []), i]));
  return [...byRoot.values()].map((idx) => {
    const cs = idx.map((i) => cores[i]);
    const max = <T extends number>(f: (c: Core) => T | null | undefined) =>
      cs.reduce<T | null>((m, c) => {
        const v = f(c);
        return v === null || v === undefined ? m : m === null || v > m ? v : m;
      }, null);
    const asl = cs.some((c) => c.hail);
    // El núcleo más intenso marca el centro.
    const lead = cs.reduce((a, b) => ((b.maxDbz ?? b.dbz) > (a.maxDbz ?? a.dbz) ? b : a));
    return {
      cores: cs,
      hull: convexHull(idx.flatMap((i) => rings[i])),
      lon: lead.lon,
      lat: lead.lat,
      poh: max((c) => c.hail?.poh),
      meshMm: max((c) => c.hail?.mesh),
      maxDbz: max((c) => c.maxDbz ?? c.dbz) ?? lead.dbz,
      topM: asl ? max((c) => c.hail?.top) : max((c) => c.topM),
      topAsl: asl,
      h45: max((c) => c.hail?.h45),
      vild: max((c) => c.hail?.vild),
      h0: max((c) => c.hail?.h0),
      radars: [...new Set(cs.map((c) => c.radar))],
      time: cs.map((c) => c.time).sort().at(-1)!,
    };
  });
}

function circle(lon: number, lat: number, km: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 2 * Math.PI;
    out.push([lon + (km * Math.sin(a)) / (111.32 * Math.cos((lat * Math.PI) / 180)), lat + (km * Math.cos(a)) / 110.57]);
  }
  return out;
}

/** El grupo en ese punto: dentro de su contorno o a menos de `km` de alguno de sus núcleos (el más cercano). */
export function groupAt(groups: CoreGroup[], lon: number, lat: number, km: number): CoreGroup | null {
  let best: CoreGroup | null = null;
  let bd = Infinity;
  for (const g of groups) {
    const d = insideRing(g.hull, lon, lat) ? 0 : Math.min(...g.cores.map((c) => kmBetween(c.lon, c.lat, lon, lat)));
    if (d <= km && d < bd) {
      bd = d;
      best = g;
    }
  }
  return best;
}

/**
 * Los núcleos de cada radar en la hora del cuadro: el volumen del mismo radar a ±90 s del barrido. Si `latest`, y
 * no hay volumen a esa hora, el más reciente de hasta 20 min antes (para los datos al tocar una tormenta).
 */
export function coresForFrames(records: { radar: string; time: string; cores: StormCore[] }[], frames: { radar: string; time: string }[], latest = false): Core[] {
  const out: Core[] = [];
  for (const f of frames) {
    const t = Date.parse(f.time);
    let rec = records.find((r) => r.radar === f.radar && Math.abs(Date.parse(r.time) - t) <= 90_000);
    if (!rec && latest)
      rec = records
        .filter((r) => r.radar === f.radar && Date.parse(r.time) <= t + 90_000 && t - Date.parse(r.time) <= 20 * 60_000)
        .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))[0];
    if (rec) for (const c of rec.cores) out.push({ ...c, radar: rec.radar, time: rec.time });
  }
  return out;
}

export interface StormMotion {
  /** Hacia el este y hacia el norte (km/h). */
  u: number;
  v: number;
  kmh: number;
  /** Rumbo hacia el que van (0° = norte). */
  heading: number;
  /** Cuántos desplazamientos de núcleos se usaron, y entre qué horas (ms). */
  n: number;
  from: number;
  to: number;
}

/**
 * Movimiento medio de las tormentas medido con los núcleos del OHMC: cada tormenta (grupo de núcleos) del volumen se
 * busca en el volumen anterior del mismo radar (la más cercana, y que la elección sea mutua), en los últimos
 * `pairs` pares de volúmenes. Se toma la mediana de los desplazamientos (los cruces equivocados no la mueven).
 * null: menos de `minN` desplazamientos.
 */
export function stormMotion(records: { radar: string; time: string; cores: StormCore[] }[], pairs = 3, maxKmh = 110, minN = 3): StormMotion | null {
  const byRadar = new Map<string, typeof records>();
  for (const r of records) byRadar.set(r.radar, [...(byRadar.get(r.radar) ?? []), r]);
  const us: number[] = [];
  const vs: number[] = [];
  let from = Infinity;
  let to = -Infinity;
  for (const list of byRadar.values()) {
    const recs = [...list].sort((a, b) => Date.parse(a.time) - Date.parse(b.time)).slice(-(pairs + 1));
    for (let k = 1; k < recs.length; k++) {
      const t0 = Date.parse(recs[k - 1].time);
      const t1 = Date.parse(recs[k].time);
      const h = (t1 - t0) / 3_600_000;
      if (h < 3 / 60 || h > 20 / 60) continue;
      const g0 = groupCores(recs[k - 1].cores.map((c) => ({ ...c, radar: recs[k - 1].radar, time: recs[k - 1].time })));
      const g1 = groupCores(recs[k].cores.map((c) => ({ ...c, radar: recs[k].radar, time: recs[k].time })));
      const maxKm = maxKmh * h;
      const nearest = (g: CoreGroup, list: CoreGroup[]) => {
        let best = -1;
        let bd = Infinity;
        list.forEach((o, i) => {
          const d = kmBetween(g.lon, g.lat, o.lon, o.lat);
          if (d < bd) {
            bd = d;
            best = i;
          }
        });
        return { i: best, d: bd };
      };
      g1.forEach((g, i) => {
        const back = nearest(g, g0);
        if (back.i < 0 || back.d > maxKm || nearest(g0[back.i], g1).i !== i) return;
        const p = g0[back.i];
        us.push(((g.lon - p.lon) * 111.32 * Math.cos((((g.lat + p.lat) / 2) * Math.PI) / 180)) / h);
        vs.push(((g.lat - p.lat) * 110.57) / h);
        from = Math.min(from, t0);
        to = Math.max(to, t1);
      });
    }
  }
  if (us.length < minN) return null;
  const med = (a: number[]) => {
    const s = [...a].sort((x, y) => x - y);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const u = med(us);
  const v = med(vs);
  return { u, v, kmh: Math.hypot(u, v), heading: ((Math.atan2(u, v) * 180) / Math.PI + 360) % 360, n: us.length, from, to };
}
