/**
 * Memoria propia de las estaciones oficiales. Varias fuentes solo publican la última lectura: lo que se quiera ver
 * después hay que guardarlo cuando sale. Las lecturas quedan 31 días; el resumen de cada día, para siempre.
 * Se guarda en una carpeta del servidor (datos/estaciones, fuera de git). Si no se puede escribir, queda en memoria.
 */
import { appendFile, mkdir, readFile, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { DiaHist, EstacionMeteo, PuntoHist } from '../../../shared/estaciones.ts';

const HORA = 3600_000;
const DIA = 24 * HORA;
export const GUARDA_DIAS = 31;
/** Con menos lecturas que esto en el día, la máxima y la mínima pueden no ser las del día: no se dan. */
const LECTURAS_DIA = 12;

/** Día en hora argentina. */
export const diaDe = (t: number) => new Date(t - 3 * HORA).toISOString().slice(0, 10);

/** Resume lecturas por día. `hoy` queda sin exigir lecturas mínimas (todavía no terminó). */
export function porDia(ps: PuntoHist[], hoy: string): DiaHist[] {
  const m = new Map<string, DiaHist & { n: number }>();
  const mas = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));
  for (const [t, te, , v, r, mm] of ps) {
    // La lluvia de las 00:00 cayó en la hora anterior: es del día que terminó.
    const d = diaDe(t);
    const x = m.get(d) ?? { d, max: null, min: null, viento: null, rafaga: null, mm: null, n: 0 };
    if (te !== null) {
      x.n++;
      x.max = mas(x.max, te);
      x.min = x.min === null ? te : Math.min(x.min, te);
    }
    x.viento = mas(x.viento, v);
    x.rafaga = mas(x.rafaga, r);
    m.set(d, x);
    if (mm !== null) {
      const dm = diaDe(t - 1);
      const y = m.get(dm) ?? { d: dm, max: null, min: null, viento: null, rafaga: null, mm: null, n: 0 };
      y.mm = Math.round(((y.mm ?? 0) + mm) * 10) / 10;
      m.set(dm, y);
    }
  }
  return [...m.values()].sort((a, b) => a.d.localeCompare(b.d)).map(({ n, ...x }) => (n >= LECTURAS_DIA || x.d === hoy ? x : { ...x, max: null, min: null }));
}

export class Registro {
  private dir: string | null;
  private lecturas = new Map<string, PuntoHist[]>();
  private dias = new Map<string, DiaHist[]>();
  private cerrado = '';
  private cola: string[] = [];
  readonly listo: Promise<void>;

  constructor(dir: string | null, now = Date.now()) {
    this.dir = dir;
    this.listo = this.cargar(now);
  }

  private async cargar(now: number) {
    if (!this.dir) return;
    try {
      await mkdir(this.dir, { recursive: true });
      for (const f of (await readdir(this.dir)).sort()) {
        const m = /^lecturas-(\d{4}-\d\d-\d\d)\.jsonl$/.exec(f);
        if (!m) continue;
        const ruta = join(this.dir, f);
        if (now - Date.parse(m[1]) > (GUARDA_DIAS + 2) * DIA) await unlink(ruta);
        else for (const [id, ...p] of lineas<[string, ...PuntoHist]>(await readFile(ruta, 'utf8'))) this.poner(id, p as PuntoHist);
      }
      for (const [id, d, max, min, viento, rafaga, mm] of lineas<[string, string, ...(number | null)[]]>(await readFile(join(this.dir, 'dias.jsonl'), 'utf8').catch(() => ''))) {
        const xs = this.dias.get(id) ?? [];
        xs.push({ d, max, min, viento, rafaga, mm });
        this.dias.set(id, xs);
        if (d > this.cerrado) this.cerrado = d;
      }
    } catch (e) {
      console.log(`estaciones: el historial queda solo en memoria (${(e as Error).message})`);
      this.dir = null;
    }
  }

  /** Suma una lectura en su lugar; false si ya estaba (o hay otra a menos de 10 min). */
  private poner(id: string, p: PuntoHist): boolean {
    const xs = this.lecturas.get(id);
    if (!xs) {
      this.lecturas.set(id, [p]);
      return true;
    }
    let i = xs.length;
    while (i > 0 && xs[i - 1][0] > p[0]) i--;
    if ((i > 0 && p[0] - xs[i - 1][0] < 10 * 60_000) || (i < xs.length && xs[i][0] - p[0] < 10 * 60_000)) return false;
    xs.splice(i, 0, p);
    return true;
  }

  sumar(id: string, p: PuntoHist) {
    if (this.poner(id, p)) this.cola.push(JSON.stringify([id, ...p]));
  }

  anotar(es: EstacionMeteo[]) {
    for (const e of es)
      // La presión, solo al nivel del mar: una estación del SMN alterna entre las dos y la curva saltaría.
      this.sumar(e.id, [Date.parse(e.t), e.temp, e.hum, e.viento, e.rafaga, e.lluvia?.que === 'hora' ? e.lluvia.mm : null, e.presionEn === 'mar' ? e.presion : null]);
  }

  /** Guarda lo nuevo, cierra los días terminados y olvida lo viejo. */
  async guardar(now = Date.now()) {
    await this.listo;
    const desde = now - GUARDA_DIAS * DIA;
    // Un día se cierra 12 h después de terminar: el archivo horario del SMN llega a la mañana siguiente.
    const hasta = diaDe(now - 36 * HORA);
    const nuevos: string[] = [];
    if (hasta > this.cerrado) {
      for (const [id, ps] of this.lecturas)
        for (const x of porDia(ps, '')) {
          if (x.d <= this.cerrado || x.d > hasta) continue;
          const xs = this.dias.get(id) ?? [];
          xs.push(x);
          this.dias.set(id, xs);
          nuevos.push(JSON.stringify([id, x.d, x.max, x.min, x.viento, x.rafaga, x.mm]));
        }
      this.cerrado = hasta;
    }
    for (const [id, ps] of this.lecturas) {
      const i = ps.findIndex((p) => p[0] >= desde);
      if (i < 0) this.lecturas.delete(id);
      else if (i) ps.splice(0, i);
    }
    const cola = this.cola;
    this.cola = [];
    if (!this.dir) return;
    try {
      if (cola.length) await appendFile(join(this.dir, `lecturas-${new Date(now).toISOString().slice(0, 10)}.jsonl`), cola.join('\n') + '\n');
      if (nuevos.length) await appendFile(join(this.dir, 'dias.jsonl'), nuevos.join('\n') + '\n');
      const limite = now - (GUARDA_DIAS + 2) * DIA;
      for (const f of await readdir(this.dir)) {
        const m = /^lecturas-(\d{4}-\d\d-\d\d)\.jsonl$/.exec(f);
        if (m && Date.parse(m[1]) < limite) await unlink(join(this.dir, f));
      }
    } catch (e) {
      console.log(`estaciones: no se pudo guardar el historial (${(e as Error).message})`);
    }
  }

  puntos(id: string, desde: number): PuntoHist[] {
    return (this.lecturas.get(id) ?? []).filter((p) => p[0] >= desde);
  }
  diasDe(id: string): DiaHist[] {
    return this.dias.get(id) ?? [];
  }
  /** Lluvia sumada en las últimas 24 h, o null si no hay datos de lluvia. */
  lluvia24(id: string, now: number): number | null {
    const xs = this.puntos(id, now - 24 * HORA).filter((p) => p[5] !== null);
    return xs.length ? Math.round(xs.reduce((a, p) => a + p[5]!, 0) * 10) / 10 : null;
  }
}

/** Un corte de luz puede dejar la última línea a medias: esa se saltea. */
function* lineas<T>(txt: string): Generator<T> {
  for (const l of txt.split('\n')) {
    if (!l) continue;
    try {
      yield JSON.parse(l) as T;
    } catch {
      /* línea cortada */
    }
  }
}
