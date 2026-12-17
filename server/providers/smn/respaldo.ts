/**
 * Respaldo de grupos del SMN publicados con error.
 *
 * Cada emisión de alertas viene en grupos de archivos ("Tormenta_Llanura", "Tormenta_Patagonia", "Lluvia_Patagonia"…)
 * y reemplaza a la anterior. A veces el generador del SMN publica un grupo con el contenido de otro (17/12/2026 09:31:
 * los 102 "Tormenta_Patagonia" eran copia de "Tormenta_Llanura"): las zonas de ese grupo desaparecen del CAP, aunque
 * el mapa oficial las sigue mostrando. Otras apps las siguen mostrando porque conservan la emisión anterior.
 *
 * Acá se recuerda la última versión BUENA de cada grupo. Si en una emisión un grupo vino como copia de otro, se usan
 * sus zonas de la emisión anterior (las que no vencieron), marcadas con `respaldo` para que la interfaz lo aclare.
 *
 * ¿Cuál de los dos grupos idénticos es el roto? El que menos se parece a su propia versión anterior: las zonas viejas
 * de "Tormenta_Patagonia" (Cuyo, Patagonia) no caen dentro de lo que vino ahora (la llanura); las de
 * "Tormenta_Llanura", sí. Sin versión anterior no se puede saber y no se toca nada.
 *
 * También se anota un historial corto de emisiones (qué grupos, cuántos avisos, qué provincias), para comparar
 * después con el mapa oficial.
 */
import type { WarningFeature } from '../../../shared/warnings.ts';
import type { TextFile } from '../../github-file.ts';

export interface GroupSnap {
  /** Marca de tiempo del nombre de archivo ("20261217093144"). */
  emision: string;
  /** Hora de envío del CAP (ISO), para mostrarla. */
  sent: string;
  features: WarningFeature[];
}

export interface HistGrupo {
  nombre: string;
  emision: string;
  avisos: number;
  provincias: string[];
  /** Vino como copia de este otro grupo. */
  copiaDe?: string;
  /** Se completó con la versión anterior de este grupo (emisión). */
  respaldoDe?: string;
}

export interface HistEntry {
  /** Cuándo la leyó Nubento (ISO). */
  leida: string;
  grupos: HistGrupo[];
}

interface Saved {
  grupos: Record<string, GroupSnap>;
  historial: HistEntry[];
}

const MAX_HIST = 80;
const fname = /CAP_(\d{8,14})_(.+?)_alertas_/;

export function capGroup(link: string): string | null {
  return fname.exec(link)?.[2] ?? null;
}

export const featureKey = (f: WarningFeature) => {
  const p = f.properties;
  return [p.kind, p.event, p.level, p.onset, p.expires, JSON.stringify(f.geometry)].join('|');
};

/** Agrupa los avisos de una lectura por grupo de archivos. */
export function groupsOf(caps: { link: string; features: WarningFeature[] }[]): Map<string, GroupSnap> {
  const out = new Map<string, GroupSnap>();
  for (const c of caps) {
    const m = fname.exec(c.link);
    if (!m) continue;
    const g = out.get(m[2]) ?? { emision: m[1], sent: '', features: [] };
    if (m[1] > g.emision) g.emision = m[1];
    for (const f of c.features) {
      g.features.push(f);
      if (f.properties.sent > g.sent) g.sent = f.properties.sent;
    }
    out.set(m[2], g);
  }
  return out;
}

/** Pares de grupos con exactamente los mismos avisos: [a, b] con a < b por nombre. */
export function identicalPairs(groups: Map<string, GroupSnap>): [string, string][] {
  const keys = new Map([...groups].map(([n, g]) => [n, new Set(g.features.map(featureKey))]));
  const names = [...keys.keys()].sort();
  const out: [string, string][] = [];
  for (let i = 0; i < names.length; i++)
    for (let j = i + 1; j < names.length; j++) {
      const a = keys.get(names[i])!, b = keys.get(names[j])!;
      if (a.size && a.size === b.size && [...a].every((k) => b.has(k))) out.push([names[i], names[j]]);
    }
  return out;
}

// ---------- geometría mínima (sin dependencias) ----------
function inRing(x: number, y: number, r: number[][]) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const polysOf = (f: WarningFeature): number[][][][] => {
  const g = f.geometry;
  if (!g) return [];
  return g.type === 'Polygon' ? [g.coordinates as number[][][]] : (g.coordinates as number[][][][]);
};
function centroid(f: WarningFeature): [number, number] | null {
  const ring = polysOf(f)[0]?.[0];
  if (!ring?.length) return null;
  let x = 0, y = 0;
  for (const p of ring) {
    x += p[0];
    y += p[1];
  }
  return [x / ring.length, y / ring.length];
}

/** Qué parte de las zonas `old` cae dentro de las zonas `now` (por el centro de cada una). */
export function overlap(old: WarningFeature[], now: WarningFeature[]): number {
  const pts = old.map(centroid).filter((p): p is [number, number] => !!p);
  if (!pts.length) return 1;
  const rings = now.flatMap((f) => polysOf(f).map((p) => p[0]));
  return pts.filter(([x, y]) => rings.some((r) => inRing(x, y, r))).length / pts.length;
}

const provincias = (fs: WarningFeature[]) => [...new Set(fs.flatMap((f) => f.properties.zones.map((z) => z.provincia)))].sort();

export class Respaldo {
  private grupos = new Map<string, GroupSnap>();
  historial: HistEntry[] = [];
  private lastSig = '';
  readonly ready: Promise<void>;
  private file: TextFile | null;

  constructor(file: TextFile | null) {
    this.file = file;
    this.ready = (async () => {
      if (!file) return;
      try {
        const t = await file.read();
        if (!t) return;
        const s = JSON.parse(t) as Saved;
        for (const [k, v] of Object.entries(s.grupos ?? {})) this.grupos.set(k, v);
        this.historial = Array.isArray(s.historial) ? s.historial.slice(-MAX_HIST) : [];
        const last = this.historial.at(-1);
        if (last) this.lastSig = last.grupos.map((g) => `${g.nombre}@${g.emision}`).join(',');
      } catch {
        /* sin respaldo guardado: se arma de nuevo */
      }
    })();
  }

  /**
   * Procesa una lectura completa del índice. Devuelve los avisos de respaldo para agregar (no vencidos) y un texto
   * para el estado de la fuente si hubo un grupo roto (null si todo vino bien).
   */
  apply(groups: Map<string, GroupSnap>, now = Date.now()): { extra: WarningFeature[]; nota: string | null } {
    const pairs = identicalPairs(groups);
    const broken = new Map<string, string>(); // roto → copia de
    const unsure = new Set<string>();
    for (const [a, b] of pairs) {
      const score = (g: string) => {
        const old = this.grupos.get(g);
        return old && old.emision !== groups.get(g)!.emision ? overlap(old.features, groups.get(g)!.features) : null;
      };
      const sa = score(a), sb = score(b);
      const cand = sa === null && sb === null ? null : sb === null || (sa !== null && sa < sb) ? a : b;
      const s = cand === a ? sa : sb;
      if (cand && s !== null && s < 0.5) broken.set(cand, cand === a ? b : a);
      // Sin forma de saber cuál está roto: no se actualiza ninguno de los dos.
      else unsure.add(a).add(b);
    }

    const extra: WarningFeature[] = [];
    const usados: string[] = [];
    for (const [g, copia] of broken) {
      const old = this.grupos.get(g)!;
      const vivos = old.features.filter((f) => !f.properties.expires || Date.parse(f.properties.expires) > now);
      if (!vivos.length) continue;
      usados.push(`${g} (emisión de ${old.sent || old.emision}) en lugar de la copia de ${copia}`);
      for (const f of vivos)
        extra.push({ ...f, properties: { ...f.properties, id: `${f.properties.id}#respaldo`, respaldo: old.sent || old.emision } });
    }

    // Recordar las versiones buenas.
    let changed = false;
    for (const [g, snap] of groups) {
      if (broken.has(g) || unsure.has(g)) continue;
      const prev = this.grupos.get(g);
      if (!prev || prev.emision !== snap.emision) {
        this.grupos.set(g, snap);
        changed = true;
      }
    }
    // Grupos viejos que ya vencieron del todo: no hace falta guardarlos.
    for (const [g, snap] of this.grupos)
      if (!groups.has(g) && snap.features.every((f) => f.properties.expires && Date.parse(f.properties.expires) < now)) {
        this.grupos.delete(g);
        changed = true;
      }

    // Historial: una entrada por combinación nueva de emisiones.
    const sig = [...groups].sort((a, b) => a[0].localeCompare(b[0])).map(([n, g]) => `${n}@${g.emision}`).join(',');
    if (sig && sig !== this.lastSig) {
      this.lastSig = sig;
      const copiaDe = new Map<string, string>();
      for (const [a, b] of pairs) {
        if (broken.has(a)) copiaDe.set(a, b);
        else if (broken.has(b)) copiaDe.set(b, a);
        else copiaDe.set(b, a); // sin saber cuál, se marca el segundo
      }
      this.historial.push({
        leida: new Date(now).toISOString(),
        grupos: [...groups]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([n, g]) => ({
            nombre: n,
            emision: g.emision,
            avisos: g.features.length,
            provincias: provincias(g.features),
            ...(copiaDe.has(n) ? { copiaDe: copiaDe.get(n) } : {}),
            ...(broken.has(n) && extra.some((f) => f.properties.id.includes('#respaldo')) ? { respaldoDe: this.grupos.get(n)?.emision } : {}),
          })),
      });
      this.historial = this.historial.slice(-MAX_HIST);
      changed = true;
    }
    if (changed) void this.save();

    const roto = pairs.length
      ? `${pairs.map(([a, b]) => (broken.has(a) ? `"${a}" vino como copia de "${b}"` : broken.has(b) ? `"${b}" vino como copia de "${a}"` : `"${a}" y "${b}" vinieron idénticos`)).join('; ')} (error del SMN).`
      : null;
    const nota = roto && (usados.length ? `${roto} Se completó con la emisión anterior: ${usados.join('; ')}.` : `${roto} Las zonas de ese grupo no están en los datos abiertos.`);
    return { extra, nota };
  }

  private saving: Promise<void> = Promise.resolve();
  private save() {
    if (!this.file) return;
    const body: Saved = { grupos: Object.fromEntries(this.grupos), historial: this.historial };
    const text = JSON.stringify(body);
    // En fila: nunca dos escrituras a la vez sobre el mismo archivo.
    this.saving = this.saving.then(() => this.file!.write(text, 'smn: respaldo de alertas').catch(() => {}));
  }
}
