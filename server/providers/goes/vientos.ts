/**
 * Vientos medidos por el GOES-19 (producto ABI-L2-DMWF de NOAA, «Derived Motion Winds»): NOAA sigue nubes y humedad en tres
 * imágenes seguidas y publica, una vez por hora, para dónde y a cuánto se movían y a qué presión estaban. Datos públicos
 * (https://registry.opendata.aws/noaa-goes/), ~2,5 MB por hora entre todos los canales. Se guardan 24 h.
 */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { VientoMedido, VientosResponse } from '../../../shared/campos.ts';
import { ABI_BUCKET, type AbiReader } from './index.ts';
import { errorText, fileTimes, listKeys, type GlmUpstream } from '../glm/index.ts';

const PRODUCTO = 'ABI-L2-DMWF', HORA = 3600_000, CADA_MS = 5 * 60_000, GUARDA_H = 25;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
/** Capas de presión para no quedarse con diez flechas en el mismo lugar. */
const CAPAS = [1000, 888, 775, 600, 400, 325, 175];
const LADO = 0.5;

/** De miles de flechas a una por cuadro de 0,5° y capa: la del medio (por velocidad), que no es un valor suelto raro. */
export function ralearVientos(vs: VientoMedido[]): VientoMedido[] {
  const g = new Map<string, VientoMedido[]>();
  for (const v of vs) {
    const k = `${Math.floor(v[0] / LADO)},${Math.floor(v[1] / LADO)},${CAPAS.findIndex((p, i) => v[4] <= p && v[4] > (CAPAS[i + 1] ?? 0))}`;
    (g.get(k) ?? g.set(k, []).get(k)!).push(v);
  }
  return [...g.values()].map((x) => x.sort((a, b) => a[2] - b[2])[x.length >> 1]);
}

export class VientosSat {
  private up: GlmUpstream;
  private leer: AbiReader;
  private dir: string | null;
  private log: (m: string) => void;
  /** Hora → cuántos archivos tenía y los vientos. */
  private horas = new Map<number, { n: number; v: VientoMedido[] }>();
  private ocupado = false;

  constructor(up: GlmUpstream, leer: AbiReader, dir: string | null, log: (m: string) => void = () => {}) {
    this.up = up;
    this.leer = leer;
    this.dir = dir;
    this.log = log;
  }

  async start(esperaMs = 45_000) {
    for (const f of this.dir ? await readdir(this.dir).catch(() => []) : [])
      if (/^\d+\.json$/.test(f)) try {
        this.horas.set(parseInt(f) * HORA, JSON.parse(await readFile(join(this.dir!, f), 'utf8')));
      } catch {
        /* roto: se baja otra vez */
      }
    const tic = () => void this.refresh();
    setTimeout(() => {
      tic();
      setInterval(tic, CADA_MS).unref();
    }, esperaMs).unref();
  }

  /** Lo que falta: de la hora más nueva para atrás. Las dos últimas se miran de nuevo, porque los canales salen de a uno. */
  async refresh(now = Date.now(), atras = GUARDA_H - 1) {
    if (this.ocupado) return;
    this.ocupado = true;
    try {
      let fallas = 0;
      const ult = Math.floor(now / HORA) * HORA;
      for (let k = 0; k < atras; k++) {
        const t = ult - k * HORA, ya = this.horas.get(t);
        if (ya && (k > 1 || ya.n >= 6)) continue;
        try {
          await this.hora(t, ya?.n ?? 0);
        } catch (e) {
          this.log(`vientos del satélite: ${errorText(e)}`);
          // Un archivo suelto puede fallar; varios seguidos, no hay red: en 5 minutos se prueba de nuevo.
          if (++fallas >= 3) break;
        }
      }
      for (const t of this.horas.keys()) if (t < now - GUARDA_H * HORA) {
        this.horas.delete(t);
        if (this.dir) await rm(join(this.dir, `${t / HORA}.json`), { force: true });
      }
    } finally {
      this.ocupado = false;
    }
  }

  private async hora(t: number, tenia: number) {
    const d = new Date(t), doy = Math.floor((t - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000) + 1;
    const ks = listKeys(await this.up.text(`${ABI_BUCKET}/?list-type=2&prefix=${PRODUCTO}/${d.getUTCFullYear()}/${pad(doy, 3)}/${pad(d.getUTCHours())}/`)).filter((k) => fileTimes(k));
    if (ks.length <= tenia) return;
    const v: VientoMedido[] = [];
    for (const k of ks) {
      const b = await this.leer(`${ABI_BUCKET}/${k}`, t), f = new Float32Array(b.slice().buffer);
      for (let i = 0; i + 4 < f.length; i += 5) v.push([f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4]]);
    }
    const x = { n: ks.length, v: ralearVientos(v).map((w): VientoMedido => [Math.round(w[0] * 100) / 100, Math.round(w[1] * 100) / 100, Math.round(w[2] * 10) / 10, Math.round(w[3]), Math.round(w[4])]) };
    this.horas.set(t, x);
    if (!this.dir) return;
    await mkdir(this.dir, { recursive: true });
    await writeFile(join(this.dir, `${t / HORA}.json`), JSON.stringify(x));
  }

  /** Los de la hora más cercana a `t`, si hay a menos de una hora y media. */
  ver(t: number): VientosResponse {
    let b: number | null = null;
    for (const [h, x] of this.horas) if (x.v.length && Math.abs(h - t) <= 1.5 * HORA && (b === null || Math.abs(h - t) < Math.abs(b - t))) b = h;
    return { t: b, v: b === null ? [] : this.horas.get(b)!.v };
  }
}
