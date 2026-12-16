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

interface Depto {
  id: string;
  n: string;
  c: string;
  p: string;
  b: [number, number, number, number];
  g: number[][][][]; // MultiPolygon: [polígono][anillo][vértice][lon,lat]
}

const DEPTOS = (deptosJson as unknown as { departamentos: Depto[] }).departamentos;
const deptos = (): Depto[] => DEPTOS;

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
  /** Participación mínima (0–1) para listar un departamento. */
  minShare?: number;
}

/**
 * Departamentos que cubre un aviso, ordenados por participación.
 * `polys`: lista de polígonos, cada uno como lista de anillos [lon,lat].
 */
export function zonesFor(polys: number[][][][], opts: ZoneOptions = {}): ZoneRef[] {
  const grid = opts.grid ?? 14;
  const minShare = opts.minShare ?? 0.12;
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of polys) for (const [x, y] of p[0]) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
  if (!Number.isFinite(b[0])) return [];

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
      if (polys.some((p) => inRings(x, y, p))) add(x, y);
    }
  // Polígonos muy finos pueden no atrapar ningún punto de la grilla: usar sus vértices.
  if (total === 0) for (const p of polys) for (const [x, y] of p[0]) add(x, y);
  if (total === 0) return [];

  const all = [...counts.entries()]
    .map(([k, { d, n }]) => ({
      id: k === CABA ? 'caba' : d.id,
      nombre: k === CABA ? 'Ciudad de Buenos Aires' : d.n,
      provincia: k === CABA ? CABA : d.p,
      share: Math.round((n / total) * 100) / 100,
    }))
    .sort((a, b) => b.share - a.share);
  // Las zonas del SMN suelen ser grupos de departamentos: se suman hasta cubrir el 85 % del área,
  // ignorando franjas < 4 % (desbordes por simplificación del polígono), más cualquiera ≥ minShare.
  const kept: ZoneRef[] = [];
  let cum = 0;
  for (const z of all) {
    if (z.share >= minShare || (cum < 0.85 && z.share >= 0.04)) {
      kept.push(z);
      cum += z.share;
    }
  }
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
