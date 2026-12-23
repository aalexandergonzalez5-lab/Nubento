/**
 * Carta sinóptica (shared/sinoptica.ts). Con cada corrida nueva del ECMWF (00 y 12 UTC) se calculan las horas que siguen;
 * las que ya pasaron quedan de la corrida anterior, así se ve cómo vino avanzando. Se guarda en el disco del servidor.
 */
import { fork } from 'node:child_process';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { setPriority } from 'node:os';
import { dirname, join } from 'node:path';
import { ADELANTE_H, ATRAS_H, cartaDe, HORA_MS, type FuenteFrente, type SinopticaResponse } from '../../../shared/sinoptica.ts';
import { motivo } from '../../github-file.ts';
import { httpNet, type Net } from '../modelos/fuentes.ts';
import { existe, type Carta, type Extra } from './datos.ts';
import { Mapas } from './mapas.ts';
import { BOLETINES, leerBoletin, VALE_H, type Guia } from './oficial.ts';

const CADA_MS = 10 * 60_000, CORRIDA_MS = 12 * HORA_MS, TIMEOUT_MS = 20 * 60_000;
/** Hasta qué hora de la corrida: la nueva sale ~8 h después, así que siempre quedan 48 h para adelante. */
const HASTA = 72;
/** Los mapas van cada 3 h: para las 24 h de historia hace falta el de antes. */
const DESDE_MS = (ATRAS_H + 4) * HORA_MS;
type Cuenta = (run: Date, desde: number, hasta: number, extra: Extra) => Promise<Carta[]>;
/** El boletín del SMN sale 2 h después de su análisis, cada 12 h: hasta que no toca el próximo no se pide. */
const BOLETIN_NUEVO_MS: Record<FuenteFrente, number> = { SMN: 13.5 * HORA_MS, 'Marina de Brasil': 14 * HORA_MS }, BOLETIN_CADA_MS: Record<FuenteFrente, number> = { SMN: HORA_MS / 2, 'Marina de Brasil': 3 * HORA_MS };

const enProceso: Cuenta = (run, desde, hasta, extra) =>
  new Promise((ok, mal) => {
    const c = fork(new URL('./proc.ts', import.meta.url), [], { serialization: 'advanced', stdio: ['ignore', 'inherit', 'inherit', 'ipc'], execArgv: [...process.execArgv.filter((a) => !a.startsWith('--cpu-prof')), '--max-old-space-size=128'] });
    try {
      setPriority(c.pid!, 19);
    } catch {
      /* sin permiso: igual anda */
    }
    const t = setTimeout(() => c.kill(), TIMEOUT_MS);
    c.on('message', (m: { cartas?: Carta[]; error?: string }) => (m.cartas ? ok(m.cartas) : mal(new Error(m.error ?? 'error'))));
    c.on('error', mal);
    c.on('exit', (n) => (clearTimeout(t), mal(new Error(`el proceso terminó (${n})`))));
    c.send({ run: run.toISOString(), desde, hasta, extra });
  });

export class Sinoptica {
  private run = 0;
  private cartas = new Map<number, Carta>();
  private guias: Guia[] = [];
  private pedido = new Map<FuenteFrente, number>();
  private ocupado = false;
  private archivo: string | null;
  /** Los mapas por nivel (viento, energía…); null: sin carpeta donde guardarlos. */
  readonly mapas: Mapas | null;
  private log: (m: string) => void;
  private cuenta: Cuenta;
  private net: Net;

  constructor(archivo: string | null, log: (m: string) => void = () => {}, cuenta: Cuenta = enProceso, net: Net = httpNet()) {
    this.archivo = archivo;
    this.mapas = archivo ? new Mapas(join(dirname(archivo), 'sinoptica-mapas')) : null;
    this.log = log;
    this.cuenta = cuenta;
    this.net = net;
  }

  async start(esperaMs = 20_000) {
    if (this.archivo)
      try {
        const g = JSON.parse(await readFile(this.archivo, 'utf8')) as { run: number; cartas: Carta[]; guias?: Guia[] };
        this.guias = g.guias ?? [];
        for (const c of g.cartas) this.cartas.set(c.hora.t, c);
        this.run = g.run;
      } catch {
        /* la primera vez no hay nada */
      }
    await this.mapas?.revisar(Date.now() - DESDE_MS);
    const tic = () => void this.refresh().catch((e) => this.log(`sinóptica: ${motivo(e)}`));
    setTimeout(() => {
      tic();
      setInterval(tic, CADA_MS).unref();
    }, esperaMs).unref();
  }

  /** Pide los boletines solo cuando toca uno nuevo. true: cambió algún frente marcado. */
  private async boletines(now: number): Promise<boolean> {
    let cambio = false;
    for (const de of ['SMN', 'Marina de Brasil'] as const) {
      const ultimo = Math.max(0, ...this.guias.filter((g) => g.de === de).map((g) => g.t));
      if (now - ultimo < BOLETIN_NUEVO_MS[de] || now - (this.pedido.get(de) ?? 0) < BOLETIN_CADA_MS[de]) continue;
      this.pedido.set(de, now);
      for (const b of BOLETINES.filter((x) => x.de === de))
        try {
          const nuevas = leerBoletin((await this.net.text(b.url)) ?? '', de, now).filter((g) => now - g.t < 2 * VALE_H * HORA_MS);
          if (!nuevas.length || this.guias.some((g) => g.de === de && g.t >= nuevas[0].t)) continue;
          this.guias = [...this.guias.filter((g) => now - g.t < 3 * VALE_H * HORA_MS), ...nuevas];
          this.log(`sinóptica: ${nuevas.length} frentes del boletín de ${de}, ${new Date(nuevas[0].t).toISOString()}`);
          cambio = true;
        } catch (e) {
          this.log(`sinóptica: boletín de ${de}: ${motivo(e)}`);
        }
    }
    return cambio;
  }

  /** Busca una corrida más nueva y calcula lo que falta. Con un boletín nuevo se rehace la corrida que ya está. */
  async refresh(now = Date.now()) {
    if (this.ocupado) return;
    this.ocupado = true;
    try {
      const boletin = await this.boletines(now);
      let run = this.run;
      if (now - this.run >= CORRIDA_MS) {
        run = Math.floor(now / CORRIDA_MS) * CORRIDA_MS;
        while (run > this.run && !(await existe(this.net, new Date(run), HASTA))) {
          run -= CORRIDA_MS;
          if (now - run > 3 * CORRIDA_MS) return;
        }
      }
      if (run < this.run || !run) run = this.run;
      // Falta algún mapa de esta corrida (la primera vez, o se cortó a la mitad): se completa.
      const incompleta = !!run && !!this.mapas && !this.mapas.tiene(run + HASTA * HORA_MS, run);
      if (!run || (run === this.run && !boletin && !incompleta)) return;
      // Recién arrancado (o estuvo apagado): lo que ya pasó sale de las corridas anteriores, de la más vieja a la última.
      if (run !== this.run || incompleta)
        for (const k of [2, 1]) {
          const r = run - k * CORRIDA_MS;
          if (r + 11 * HORA_MS < now - ATRAS_H * HORA_MS || (this.cartas.has(r + HORA_MS) && (!this.mapas || this.mapas.tiene(r + 9 * HORA_MS)))) continue;
          try {
            this.poner(this.run, await this.contar(r, 12), now);
          } catch (e) {
            this.log(`sinóptica: corrida anterior: ${motivo(e)}`);
          }
        }
      this.poner(run, await this.contar(run, HASTA), now);
      await this.mapas?.revisar(now - DESDE_MS);
      this.log(`sinóptica: corrida ${new Date(run).toISOString()}, ${this.cartas.size} horas`);
      await this.guardar();
    } finally {
      this.ocupado = false;
    }
  }

  /** Los frentes marcados que ya se venían moviendo siguen desde donde quedaron. */
  private contar(run: number, hasta: number) {
    const previos = (this.cartas.get(run)?.hora.frentes ?? []).filter((f) => f.de && f.en! < run);
    return this.cuenta(new Date(run), 0, hasta, { guias: this.guias, previos, carpeta: hasta === HASTA && this.archivo ? join(dirname(this.archivo), 'sinoptica-campos') : null, mapas: this.mapas?.dir });
  }

  private poner(run: number, cs: Carta[], now: number) {
    this.run = run;
    for (const c of cs) this.cartas.set(c.hora.t, c);
    for (const t of this.cartas.keys()) if (t < now - (ATRAS_H + 2) * HORA_MS) this.cartas.delete(t);
  }

  private async guardar() {
    if (!this.archivo) return;
    try {
      await mkdir(dirname(this.archivo), { recursive: true });
      await writeFile(`${this.archivo}.tmp`, JSON.stringify({ run: this.run, guias: this.guias, cartas: [...this.cartas.values()] }));
      await rename(`${this.archivo}.tmp`, this.archivo);
    } catch (e) {
      this.log(`sinóptica: no se pudo guardar (${motivo(e)})`);
    }
  }

  /**
   * Las horas que se pueden mirar. `frio`: temperatura de la nube (°C) en la última imagen del satélite, para saber si el
   * frente se ve en las nubes (null donde no hay imagen).
   */
  ver(now: number, frio: ((lon: number, lat: number) => number | null) | null): SinopticaResponse | null {
    const horas = [...this.cartas.values()].map((c) => c.hora).filter((h) => h.t >= now - ATRAS_H * HORA_MS - HORA_MS / 2 && h.t <= now + ADELANTE_H * HORA_MS + HORA_MS / 2).sort((a, b) => a.t - b.t);
    const ya = cartaDe(horas, now);
    // Sin la hora de ahora (el servidor estuvo días sin bajar nada) no hay carta que mostrar.
    if (!ya) return null;
    if (frio) horas[horas.indexOf(ya)] = { ...ya, frentes: ya.frentes.map((f) => ({ ...f, nubes: conNubes(f.p, frio) })) };
    const guia = (['SMN', 'Marina de Brasil'] as const).flatMap((de) => {
      const t = Math.max(...ya.frentes.filter((f) => f.de === de).map((f) => f.en!));
      return Number.isFinite(t) ? [{ de, t }] : [];
    });
    return { run: new Date(this.run).toISOString(), horas, guia };
  }

  get corrida() {
    return this.run;
  }
  frentes(t: number) {
    return this.cartas.get(t)?.hora.frentes ?? null;
  }

  lineas(t: number) {
    return this.cartas.get(t)?.lineas ?? null;
  }
}

/** Nube alta o media (°C) y a cuánto del frente se busca (grados, ~150 km). */
const NUBE_C = -20, CERCA = [-1.4, -0.7, 0, 0.7, 1.4];
/** Qué parte del frente tiene nubes frías cerca; undefined si el satélite no lo cubre casi todo. */
export function conNubes(p: [number, number][], frio: (lon: number, lat: number) => number | null): number | undefined {
  let ve = 0, si = 0;
  for (const [x, y] of p) {
    const ts = CERCA.flatMap((a) => CERCA.map((b) => frio(x + a, y + b))).filter((c) => c !== null);
    if (ts.length < 13) continue;
    ve++;
    if (ts.filter((c) => c <= NUBE_C).length >= ts.length / 5) si++;
  }
  return ve >= p.length * 0.6 ? Math.round((si / ve) * 100) / 100 : undefined;
}
