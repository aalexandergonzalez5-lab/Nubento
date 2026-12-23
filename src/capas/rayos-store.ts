/**
 * Rayos guardados en el navegador, minuto a minuto. Cada pedido al servidor trae los últimos minutos; acá se van
 * juntando para poder volver atrás (historial), animarlos y contar acumulados. Los minutos más viejos que lo que
 * eligió el usuario se borran solos.
 *
 * Solo se guarda lo que se recibió con Nubento abierto y los rayos prendidos: si no hubo nadie mirando, ese tramo
 * queda como hueco (se avisa; no se inventa que no hubo rayos).
 */
import type { LightningResponse } from '../../shared/rayos.ts';

const MIN = 60_000;

/** Un rayo con su hora absoluta (ms). */
export interface Strike {
  lon: number;
  lat: number;
  t: number;
}

export class LightningStore {
  /** Minuto (Date.now()/60000, entero) → [lon, lat, segundo dentro del minuto, …]. Vacío = minuto sin rayos. */
  private mins = new Map<number, Float32Array>();
  /** Último minuto recibido (puede estar incompleto: el próximo pedido lo reemplaza). */
  partial: number | null = null;
  /** Hora del último dato del satélite (ms). */
  latest = 0;

  /** Guarda lo que trajo el servidor. Devuelve los minutos completos que cambiaron (para guardarlos en disco). */
  ingest(d: LightningResponse): number[] {
    if (!d.latest) return [];
    const latest = Date.parse(d.latest);
    const from = d.coveredFrom ? Date.parse(d.coveredFrom) : latest - d.windowMin * MIN;
    const first = Math.ceil(from / MIN);
    const last = Math.floor(latest / MIN);
    if (last < first) return [];
    const buckets = new Map<number, number[]>();
    for (let m = first; m <= last; m++) buckets.set(m, []);
    for (const f of d.flashes) {
      const t = latest - f[2] * 1000;
      const m = Math.floor(t / MIN);
      const b = buckets.get(m);
      if (b) b.push(f[0], f[1], (t - m * MIN) / 1000);
    }
    const changed: number[] = [];
    for (const [m, b] of buckets) {
      this.mins.set(m, Float32Array.from(b));
      if (m < last) changed.push(m);
    }
    this.partial = last;
    this.latest = Math.max(this.latest, latest);
    return changed;
  }

  /** Para cargar lo guardado en disco al abrir. No pisa lo que ya llegó del servidor. */
  put(m: number, pts: Float32Array) {
    if (!this.mins.has(m)) this.mins.set(m, pts);
  }

  /** Una hora de la historia del servidor (formato: server/providers/glm/historia.ts). */
  putHora(h: number, a: Int16Array) {
    for (let i = 0; i + 1 < a.length; ) {
      const n = a[i + 1], p = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) {
        p[k * 3] = a[i + 2 + k * 3] / 100;
        p[k * 3 + 1] = a[i + 3 + k * 3] / 100;
        p[k * 3 + 2] = a[i + 4 + k * 3] / 100;
      }
      this.put(h * 60 + a[i], p);
      i += 2 + n * 3;
    }
  }

  get(m: number): Float32Array | undefined {
    return this.mins.get(m);
  }

  has(m: number) {
    return this.mins.has(m);
  }

  /** Borra los minutos anteriores a `beforeMs`. */
  prune(beforeMs: number): number[] {
    const cut = Math.floor(beforeMs / MIN);
    const gone: number[] = [];
    for (const m of this.mins.keys()) if (m < cut) gone.push(m);
    for (const m of gone) this.mins.delete(m);
    return gone;
  }

  /** Primer minuto guardado (ms) o null. */
  oldest(): number | null {
    let o = Infinity;
    for (const m of this.mins.keys()) o = Math.min(o, m);
    return Number.isFinite(o) ? o * MIN : null;
  }

  /** El minuto más viejo (ms) que falta entre `fromMs` y `toMs`, o null si está todo. */
  firstGap(fromMs: number, toMs: number): number | null {
    for (let m = Math.ceil(fromMs / MIN); m <= Math.floor(toMs / MIN); m++) if (!this.mins.has(m)) return m * MIN;
    return null;
  }

  /** Minutos que faltan (huecos) entre dos horas. */
  missing(fromMs: number, toMs: number): number {
    let n = 0;
    for (let m = Math.ceil(fromMs / MIN); m < Math.floor(toMs / MIN); m++) if (!this.mins.has(m)) n++;
    return n;
  }

  /** Recorre los rayos con fromMs < t ≤ toMs. */
  each(fromMs: number, toMs: number, fn: (lon: number, lat: number, t: number) => void) {
    for (let m = Math.floor(fromMs / MIN); m <= Math.floor(toMs / MIN); m++) {
      const a = this.mins.get(m);
      if (!a) continue;
      const base = m * MIN;
      for (let i = 0; i < a.length; i += 3) {
        const t = base + a[i + 2] * 1000;
        if (t > fromMs && t <= toMs) fn(a[i], a[i + 1], t);
      }
    }
  }

  /** Rayos por cada `stepMin` minutos entre dos horas (null = tramo sin datos guardados). Para el gráfico. */
  histogram(fromMs: number, toMs: number, stepMin: number, inside?: (lon: number, lat: number) => boolean): (number | null)[] {
    const n = Math.max(1, Math.ceil((toMs - fromMs) / (stepMin * MIN)));
    const out: (number | null)[] = Array.from({ length: n }, () => null);
    for (let m = Math.floor(fromMs / MIN); m < Math.ceil(toMs / MIN); m++) {
      const a = this.mins.get(m);
      const i = Math.floor((m * MIN - fromMs) / (stepMin * MIN));
      if (i < 0 || i >= n || !a) continue;
      let c = 0;
      for (let k = 0; k < a.length; k += 3) if (!inside || inside(a[k], a[k + 1])) c++;
      out[i] = (out[i] ?? 0) + c;
    }
    return out;
  }
}

/** Ventana a pedir para llenar desde `needFromMs` (las que ofrece el servidor: 5, 15, 30 o 60 min). */
export function windowToAsk(latestMs: number, needFromMs: number | null): 5 | 15 | 30 | 60 {
  if (needFromMs === null) return 5;
  const min = (latestMs - needFromMs) / MIN + 1;
  return min <= 5 ? 5 : min <= 15 ? 15 : min <= 30 ? 30 : 60;
}

// ---------------- en disco (IndexedDB) ----------------

const DB = 'nb-rayos';
const OS = 'min';

function open(): Promise<IDBDatabase> {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(OS);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}

/** Guardado en disco. Si el navegador no deja (modo privado, sin espacio), sigue andando solo en memoria. */
export class LightningDisk {
  private db: Promise<IDBDatabase | null> = typeof indexedDB === 'undefined' ? Promise.resolve(null) : open().catch(() => null);

  async load(store: LightningStore, sinceMs: number) {
    const db = await this.db;
    if (!db) return;
    const since = Math.floor(sinceMs / MIN);
    await new Promise<void>((ok) => {
      const tx = db.transaction(OS, 'readonly');
      const req = tx.objectStore(OS).openCursor(IDBKeyRange.lowerBound(since));
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return ok();
        store.put(Number(c.key), new Float32Array(c.value as ArrayBuffer));
        c.continue();
      };
      req.onerror = () => ok();
    });
  }

  async save(store: LightningStore, minutes: number[]) {
    const db = await this.db;
    if (!db || !minutes.length) return;
    const tx = db.transaction(OS, 'readwrite');
    const os = tx.objectStore(OS);
    for (const m of minutes) {
      const a = store.get(m);
      if (a) os.put(a.slice().buffer, m);
    }
  }

  /** Borra todo lo anterior a `beforeMs` (o todo, sin argumento). */
  async clear(beforeMs?: number) {
    const db = await this.db;
    if (!db) return;
    const tx = db.transaction(OS, 'readwrite');
    tx.objectStore(OS).delete(beforeMs === undefined ? IDBKeyRange.lowerBound(-Infinity) : IDBKeyRange.upperBound(Math.floor(beforeMs / MIN), true));
  }
}
