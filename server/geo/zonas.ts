/**
 * Nombres de zona para polígonos de avisos. El CAP del SMN no trae nombre
 * (areaDesc vacío), así que Nubento lo ESTIMA cruzando el polígono con los
 * límites oficiales de departamentos/partidos (Georef/IGN).
 *
 * Método: se muestrean puntos en una grilla dentro del polígono del aviso y se
 * cuenta en qué departamento cae cada uno. Eso tolera que los polígonos del SMN
 * estén simplificados (se desbordan un poco sobre el vecino) y que una zona
 * parta un departamento (p. ej. zona cordillerana).
 */
import type { ZoneRef } from '../../shared/warnings.ts';
// Import directo (no readFile): así el empaquetador de Netlify lo incluye en la función.
import deptosJson from '../data/departamentos.json' with { type: 'json' };

export interface Depto {
  id: string;
  n: string;
  c: string;
  p: string;
  b: [number, number, number, number];
  g: number[][][][]; // MultiPolygon: [polígono][anillo][vértice][lon,lat]
}

const DEPTOS = (deptosJson as unknown as { departamentos: Depto[] }).departamentos;
const deptos = (): Depto[] => DEPTOS;

/** Todos los departamentos/partidos/comunas (límites del IGN). */
export const listaDeptos = (): readonly Depto[] => DEPTOS;
const BY_ID = new Map(DEPTOS.map((d) => [d.id, d]));
export const deptoPorId = (id: string): Depto | undefined => BY_ID.get(id);

const CABA = 'Ciudad Autónoma de Buenos Aires';

/** Even-odd sobre todos los anillos: respeta huecos. */
function inRings(x: number, y: number, rings: number[][][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

function findDepto(x: number, y: number): Depto | null {
  for (const d of deptos()) {
    if (x < d.b[0] || x > d.b[2] || y < d.b[1] || y > d.b[3]) continue;
    if (d.g.some((poly) => inRings(x, y, poly))) return d;
  }
  return null;
}

/** Departamento que contiene un punto (para "¿dónde estoy?"). */
export function placeAt(lon: number, lat: number): { nombre: string; provincia: string } | null {
  const d = findDepto(lon, lat);
  if (!d) return null;
  return d.c === 'Comuna' ? { nombre: 'Ciudad de Buenos Aires', provincia: CABA } : { nombre: d.n, provincia: d.p };
}

export interface ZoneOptions {
  /** Puntos por lado de la grilla de muestreo. */
  grid?: number;
  /** Participación mínima (0–1) del aviso en un departamento para listarlo aunque el aviso cubra poco de él. */
  minShare?: number;
  /** Parte mínima (0–1) del departamento dentro del aviso para listarlo, por chico que sea. */
  minCover?: number;
}

/** Puntos de muestra dentro de cada departamento (se calculan una vez, a pedido). */
const samples = new Map<Depto, [number, number][]>();
function samplesOf(d: Depto): [number, number][] {
  let pts = samples.get(d);
  if (pts) return pts;
  // Grilla sobre la caja del departamento, solo los puntos que caen adentro. Si la forma es rara y quedan pocos,
  // se densifica.
  for (const n of [12, 24, 48]) {
    pts = [];
    const dx = (d.b[2] - d.b[0]) / n, dy = (d.b[3] - d.b[1]) / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = d.b[0] + (i + 0.5) * dx, y = d.b[1] + (j + 0.5) * dy;
        if (d.g.some((poly) => inRings(x, y, poly))) pts.push([x, y]);
      }
    if (pts.length >= 30) break;
  }
  samples.set(d, pts!);
  return pts!;
}

/**
 * Departamentos que cubre un aviso, ordenados por participación.
 * `polys`: lista de polígonos, cada uno como lista de anillos [lon,lat].
 *
 * Se miran dos cosas de cada departamento:
 *  - cover: qué parte DEL DEPARTAMENTO cae dentro del aviso. Las zonas de alerta del SMN son grupos de
 *    departamentos enteros (con el polígono simplificado): si la mitad o más del departamento está adentro, es
 *    parte de la zona, por chico que sea frente al aviso.
 *  - share: qué parte DEL AVISO cae en el departamento. Sirve para avisos más chicos que un departamento
 *    (ACP dibujados a mano, zonas que parten un departamento, como la cordillerana): ahí se lista el
 *    departamento si tiene al menos `minShare` del aviso.
 * (Antes solo se usaba share y se cortaba al llegar al 85 % del área: en avisos grandes quedaban afuera
 * departamentos enteros que sí estaban en alerta.)
 */
export function zonesFor(polys: number[][][][], opts: ZoneOptions = {}): ZoneRef[] {
  const grid = opts.grid ?? 14;
  const minShare = opts.minShare ?? 0.12;
  const minCover = opts.minCover ?? 0.5;
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of polys) for (const [x, y] of p[0]) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
  if (!Number.isFinite(b[0])) return [];
  const inAlert = (x: number, y: number) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && polys.some((p) => inRings(x, y, p));

  // share: puntos de una grilla dentro del aviso, contados por departamento.
  const counts = new Map<string, { d: Depto; n: number }>();
  let total = 0;
  const add = (x: number, y: number) => {
    const d = findDepto(x, y);
    if (!d) return; // mar, país vecino
    total++;
    const k = d.c === 'Comuna' ? CABA : d.id; // las 15 comunas porteñas se nombran como CABA
    const e = counts.get(k);
    if (e) e.n++;
    else counts.set(k, { d, n: 1 });
  };
  const dx = (b[2] - b[0]) / grid;
  const dy = (b[3] - b[1]) / grid;
  for (let i = 0; i < grid; i++)
    for (let j = 0; j < grid; j++) {
      const x = b[0] + (i + 0.5) * dx;
      const y = b[1] + (j + 0.5) * dy;
      if (inAlert(x, y)) add(x, y);
    }
  // Polígonos muy finos pueden no atrapar ningún punto de la grilla: usar sus vértices.
  if (total === 0) for (const p of polys) for (const [x, y] of p[0]) add(x, y);

  // cover: para cada departamento que toca la caja del aviso, qué parte de sus puntos de muestra cae adentro.
  const covers = new Map<string, { d: Depto; cover: number }>();
  const caba: { inside: number; n: number; d: Depto | null } = { inside: 0, n: 0, d: null };
  for (const d of deptos()) {
    if (d.b[2] < b[0] || d.b[0] > b[2] || d.b[3] < b[1] || d.b[1] > b[3]) continue;
    const pts = samplesOf(d);
    if (!pts.length) continue;
    let inside = 0;
    for (const [x, y] of pts) if (inAlert(x, y)) inside++;
    if (d.c === 'Comuna') {
      caba.inside += inside;
      caba.n += pts.length;
      caba.d ??= d;
    } else if (inside) covers.set(d.id, { d, cover: inside / pts.length });
  }
  if (caba.d && caba.inside) covers.set(CABA, { d: caba.d, cover: caba.inside / caba.n });

  const keys = new Set([...counts.keys(), ...covers.keys()]);
  if (!keys.size) return [];
  const all = [...keys]
    .map((k) => {
      const d = (counts.get(k) ?? covers.get(k))!.d;
      return {
        id: k === CABA ? 'caba' : d.id,
        nombre: k === CABA ? 'Ciudad de Buenos Aires' : d.n,
        provincia: k === CABA ? CABA : d.p,
        share: total ? Math.round(((counts.get(k)?.n ?? 0) / total) * 100) / 100 : 0,
        cover: Math.round((covers.get(k)?.cover ?? 0) * 100) / 100,
      };
    })
    .sort((a, b) => b.share - a.share || b.cover - a.cover);
  // También un pedazo grande de un departamento partido (≥ 25 % de él y ≥ 4 % del aviso): el SMN parte algunos,
  // como los cordilleranos (Lácar, 17/12/2026: 67 % en una zona y 32 % en otra). Mejor que sobre a que falte.
  const kept = all.filter((z) => z.cover >= minCover || z.share >= minShare || (z.cover >= 0.25 && z.share >= 0.04));
  return kept.length ? kept : all.slice(0, 1);
}

/** "Puan, Buenos Aires" · "Puan y Tornquist, Buenos Aires" · "Malargüe (Mendoza) y Pehuenches (Neuquén)" */
export function zoneLabel(zones: ZoneRef[], max = 3): string {
  if (!zones.length) return '';
  const prov = (p: string) => (p === CABA ? '' : p);
  const provs = [...new Set(zones.map((z) => z.provincia))];
  const shown = zones.slice(0, max);
  const extra = zones.length - shown.length;
  const join = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);
  if (provs.length === 1) {
    const names = shown.map((z) => z.nombre);
    if (extra) names.push(`${extra} más`);
    const p = prov(provs[0]);
    return p ? `${join(names)}, ${p}` : join(names);
  }
  const names = shown.map((z) => (prov(z.provincia) ? `${z.nombre} (${z.provincia})` : z.nombre));
  if (extra) names.push(`${extra} más`);
  return join(names);
}
