/** Mide la máquina una vez por minuto: procesador, memoria, disco y red. Lo de las últimas 24 h va en memoria; un resumen por día, al disco. */
import { execFile } from 'node:child_process';
import { access, readFile, readdir, stat, statfs } from 'node:fs/promises';
import { cpus, freemem, totalmem } from 'node:os';
import { join } from 'node:path';
import { getHeapStatistics } from 'node:v8';
import { diaAr } from '../shared/estadisticas.ts';
import type { DiaServidor, Punto, Servidor } from '../shared/servidor.ts';
import { motivo, type TextFile } from './github-file.ts';

/** Contadores que solo crecen (procesador en ms, red en bytes) y el estado de ahora. */
export interface Lectura { ocupado: number; total: number; tx: number; memUsada: number; memTotal: number; disco: { usado: number; total: number } | null }

/** Bytes mandados por las placas de red, sin contar la máquina hablando consigo misma ni las redes internas. */
export const txDe = (dev: string) => dev.split('\n').reduce((s, l) => {
  const m = /^\s*([^:\s]+):\s*(.+)$/.exec(l);
  return m && /^(eth|en|wl)/.test(m[1]) ? s + (Number(m[2].trim().split(/\s+/)[8]) || 0) : s;
}, 0);

async function leerMaquina(dir: string): Promise<Lectura> {
  let ocupado = 0, total = 0;
  for (const { times: x } of cpus()) (total += x.user + x.nice + x.sys + x.idle + x.irq), (ocupado += x.user + x.nice + x.sys + x.irq);
  const [d, red] = await Promise.all([statfs(dir).catch(() => null), readFile('/proc/net/dev', 'utf8').catch(() => '')]);
  return { ocupado, total, tx: txDe(red), memUsada: totalmem() - freemem(), memTotal: totalmem(), disco: d && { usado: (d.blocks - d.bfree) * d.bsize, total: (d.blocks - d.bfree + d.bavail) * d.bsize } };
}
async function peso(p: string): Promise<number> {
  const s = await stat(p).catch(() => null);
  if (!s?.isDirectory()) return s?.size ?? 0;
  let n = 0;
  for (const f of await readdir(p).catch(() => [])) n += await peso(join(p, f));
  return n;
}
const version = () => new Promise<Servidor['version']>((ok) => {
  const raiz = join(import.meta.dirname, '..');
  execFile('git', ['-c', `safe.directory=${raiz}`, 'log', '-1', '--format=%cI%n%s'], { cwd: raiz, timeout: 5000 }, (e, out) => {
    const [cuando, que] = out.split('\n');
    ok(e || !que ? null : { cuando, que });
  });
});

const MIN = 60_000, CARPETAS_MS = 30 * MIN, GUARDAR_CADA = 5, PUNTOS = 24 * 60;

export interface Medidor {
  /** Un pedido contestado: cuánto tardó y con qué código. */
  anotar(ms: number, status: number): void;
  ver(): Promise<Servidor>;
}

export function createMedidor(opts: { file: TextFile; datos: string; leer?: () => Promise<Lectura>; now?: () => number; reloj?: boolean }): Medidor & { medir(): Promise<void> } {
  const now = opts.now ?? Date.now, leer = opts.leer ?? (() => leerMaquina(opts.datos));
  let dias: DiaServidor[] = [], puntos: Punto[] = [], antes: Lectura | null = null, leido = false, vueltas = 0, arranco = false;
  /** Pedidos por minuto, en las últimas 24 h. */
  const minutos = new Map<number, { n: number; ms: number; mal: number }>();
  let carpetas: Servidor['carpetas'] = [], carpetasAt = 0;
  const ver = version();
  const ready = opts.file.read().then((t) => {
    if (t) dias = (JSON.parse(t) as { dias: DiaServidor[] }).dias ?? [];
    leido = true;
  }).catch((e) => console.log(`medidor: no se pudo leer lo guardado, no se guarda para no pisarlo (${motivo(e)})`));

  const hoy = () => {
    const d = diaAr(now());
    let x = dias.at(-1);
    if (x?.d !== d) {
      x = { d, cpuMax: 0, memMax: 0, disco: x?.disco ?? 0, tx: 0, pedidos: 0, fallas: 0, arranques: 0 };
      dias = [...dias, x].slice(-90);
    }
    return x;
  };
  async function medir() {
    await ready;
    const l = await leer(), t = now(), x = hoy();
    if (!arranco) (arranco = true), x.arranques++;
    const mem = (l.memUsada / l.memTotal) * 100;
    if (antes && l.total > antes.total) {
      const cpu = ((l.ocupado - antes.ocupado) / (l.total - antes.total)) * 100;
      puntos = [...puntos, { t, cpu, mem }].slice(-PUNTOS);
      x.cpuMax = Math.max(x.cpuMax, cpu);
      // Si la máquina se reinició, el contador de red empezó de cero.
      x.tx += l.tx >= antes.tx ? l.tx - antes.tx : l.tx;
    }
    x.memMax = Math.max(x.memMax, mem);
    if (l.disco) x.disco = l.disco.usado;
    antes = l;
    for (const k of minutos.keys()) if (k < t / MIN - PUNTOS) minutos.delete(k);
    if (leido && vueltas++ % GUARDAR_CADA === 0) await opts.file.write(JSON.stringify({ dias }), 'servidor').catch((e) => console.log(`medidor: no se pudo guardar (${motivo(e)})`));
  }
  if (opts.reloj !== false) {
    void medir().catch(() => {});
    setInterval(() => void medir().catch(() => {}), MIN).unref();
  }

  return {
    medir,
    anotar(ms, status) {
      const k = Math.floor(now() / MIN), m = minutos.get(k) ?? { n: 0, ms: 0, mal: 0 }, mal = status >= 500 ? 1 : 0;
      minutos.set(k, { n: m.n + 1, ms: m.ms + ms, mal: m.mal + mal });
      if (!leido) return;
      const x = hoy();
      x.pedidos++;
      x.fallas += mal;
    },
    async ver() {
      await ready;
      const t = now(), l = await leer(), heap = getHeapStatistics();
      if (t - carpetasAt > CARPETAS_MS) {
        carpetasAt = t;
        const fs = await readdir(opts.datos).catch(() => []);
        carpetas = (await Promise.all(fs.map(async (f) => ({ nombre: f, bytes: await peso(join(opts.datos, f)) })))).filter((c) => c.bytes > 1e5).sort((a, b) => b.bytes - a.bytes).slice(0, 8);
      }
      const de = [...minutos].filter(([k]) => k > t / MIN - PUNTOS), ult = de.filter(([k]) => k >= Math.floor(t / MIN) - 5 && k < Math.floor(t / MIN)), n = ult.reduce((s, [, m]) => s + m.n, 0);
      const cinco = puntos.slice(-5);
      // Uno cada media hora, promediado: para el gráfico alcanza.
      const tramos = new Map<number, Punto[]>();
      for (const p of puntos) { const k = Math.floor(p.t / (30 * MIN)); tramos.set(k, [...(tramos.get(k) ?? []), p]); }
      return {
        nucleos: cpus().length, cpu: cinco.length ? cinco.reduce((s, p) => s + p.cpu, 0) / cinco.length : null,
        mem: { usada: l.memUsada, total: l.memTotal },
        programa: { usada: heap.used_heap_size, total: heap.heap_size_limit, todo: process.memoryUsage().rss },
        disco: l.disco, carpetas,
        porMinuto: n / 5, tarda: n ? ult.reduce((s, [, m]) => s + m.ms, 0) / n : null,
        pedidos24: de.reduce((s, [, m]) => s + m.n, 0), fallas24: de.reduce((s, [, m]) => s + m.mal, 0),
        version: await ver, reiniciar: await access('/var/run/reboot-required').then(() => true, () => false),
        puntos: [...tramos].map(([k, ps]) => ({ t: k * 30 * MIN, cpu: ps.reduce((s, p) => s + p.cpu, 0) / ps.length, mem: ps.reduce((s, p) => s + p.mem, 0) / ps.length })),
        dias,
      };
    },
  };
}
