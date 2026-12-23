/**
 * Carta sinóptica (shared/sinoptica.ts). Con cada corrida nueva del ECMWF (00 y 12 UTC) se calculan las horas que siguen;
 * las que ya pasaron quedan de la corrida anterior, así se ve cómo vino avanzando. Se guarda en el disco del servidor.
 */
import { fork } from 'node:child_process';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { setPriority } from 'node:os';
import { dirname } from 'node:path';
import { ADELANTE_H, ATRAS_H, cartaDe, HORA_MS, type SinopticaResponse } from '../../../shared/sinoptica.ts';
import { motivo } from '../../github-file.ts';
import { httpNet, type Net } from '../modelos/fuentes.ts';
import { existe, type Carta } from './datos.ts';

const CADA_MS = 10 * 60_000, CORRIDA_MS = 12 * HORA_MS, TIMEOUT_MS = 20 * 60_000;
/** Hasta qué hora de la corrida: la nueva sale ~8 h después, así que siempre quedan 48 h para adelante. */
const HASTA = 72;
type Cuenta = (run: Date, desde: number, hasta: number) => Promise<Carta[]>;

const enProceso: Cuenta = (run, desde, hasta) =>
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
    c.send({ run: run.toISOString(), desde, hasta });
  });

export class Sinoptica {
  private run = 0;
  private cartas = new Map<number, Carta>();
  private ocupado = false;
  private archivo: string | null;
  private log: (m: string) => void;
  private cuenta: Cuenta;
  private net: Net;

  constructor(archivo: string | null, log: (m: string) => void = () => {}, cuenta: Cuenta = enProceso, net: Net = httpNet()) {
    this.archivo = archivo;
    this.log = log;
    this.cuenta = cuenta;
    this.net = net;
  }

  async start(esperaMs = 20_000) {
    if (this.archivo)
      try {
        const g = JSON.parse(await readFile(this.archivo, 'utf8')) as { run: number; cartas: Carta[] };
        for (const c of g.cartas) this.cartas.set(c.hora.t, c);
        this.run = g.run;
      } catch {
        /* la primera vez no hay nada */
      }
    const tic = () => void this.refresh().catch((e) => this.log(`sinóptica: ${motivo(e)}`));
    setTimeout(() => {
      tic();
      setInterval(tic, CADA_MS).unref();
    }, esperaMs).unref();
  }

  /** Busca una corrida más nueva y calcula lo que falta. */
  async refresh(now = Date.now()) {
    if (this.ocupado || now - this.run < CORRIDA_MS) return;
    this.ocupado = true;
    try {
      let run = Math.floor(now / CORRIDA_MS) * CORRIDA_MS;
      while (run > this.run && !(await existe(this.net, new Date(run), HASTA))) {
        run -= CORRIDA_MS;
        if (now - run > 3 * CORRIDA_MS) return;
      }
      if (run <= this.run) return;
      const nuevas = await this.cuenta(new Date(run), 0, HASTA);
      this.poner(run, nuevas, now);
      // Recién arrancado (o estuvo apagado): lo que ya pasó sale de las corridas anteriores.
      for (let k = 1; k <= 2; k++) {
        const r = run - k * CORRIDA_MS;
        if (r + 11 * HORA_MS < now - ATRAS_H * HORA_MS || this.cartas.has(r + HORA_MS)) continue;
        this.poner(run, await this.cuenta(new Date(r), 0, 12).then((x) => x.filter((c) => c.hora.t < run)), now);
      }
      this.log(`sinóptica: corrida ${new Date(run).toISOString()}, ${this.cartas.size} horas`);
      await this.guardar();
    } finally {
      this.ocupado = false;
    }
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
      await writeFile(`${this.archivo}.tmp`, JSON.stringify({ run: this.run, cartas: [...this.cartas.values()] }));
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
    return { run: new Date(this.run).toISOString(), horas };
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
