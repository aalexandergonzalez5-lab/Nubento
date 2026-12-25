/**
 * El campo y el peligro de incendio, día por día: arrastra cuatro meses con lo que calculó el ECMWF cada mañana (así las tres humedades del índice de incendio llegan a hoy
 * con su historia) y sigue siete días con tres modelos. Se renueva una vez por día, de fondo. Ver docs/campo.md.
 */
import { fork } from 'node:child_process';
import { setPriority } from 'node:os';
import type { Humo, MapasCampo, PuntoCampo } from '../../../shared/campo.ts';
import { LLUVIA_UTIL } from '../../../shared/campo.ts';
import { FWI_INICIO, dia as fwiDia } from '../../../shared/fwi.ts';
import { REGION_LLUVIA, abre, empaca, valorEn, type Foco, type MapasClima } from '../../../shared/mapas-clima.ts';
import type { TextFile } from '../../github-file.ts';
import type { Net } from '../modelos/fuentes.ts';
import { N, NI, cellOf, latOf, lonOf } from '../modelos/region.ts';
import { LISTA, NOMBRE, bajarCorrida, bajarDia, ultimaCorrida, type DiaCrudo, type IdCampo, type Paso } from './bajar.ts';

const DAY = 86400_000, NONE = -32768;
/** Los días que se arrastran: el suelo profundo tarda unos dos meses en olvidarse de dónde arrancó. */
export const DIAS_ATRAS = 120;
const IDS: IdCampo[] = ['ecmwf', 'gfs', 'icon'];
const SERIES = ['tn', 'tx', 'mm', 'fwi'] as const, ESTADO = ['ffmc', 'dmc', 'dc'] as const;
type DiaHist = Record<(typeof SERIES)[number], Int16Array>;
export interface Estado { ultimo: string; dias: DiaHist[]; cod: Record<(typeof ESTADO)[number], Float32Array>; /** Lo que llovió después de las 15 h del último día (× 10). */ resto: Int16Array }
const iso = (t: number) => new Date(t).toISOString().slice(0, 10), mas = (d: string, n: number) => iso(Date.parse(d) + n * DAY);

export const estadoNuevo = (dia: string): Estado => ({ ultimo: mas(dia, -1), dias: [], cod: { ffmc: new Float32Array(N).fill(FWI_INICIO.ffmc), dmc: new Float32Array(N).fill(FWI_INICIO.dmc), dc: new Float32Array(N).fill(FWI_INICIO.dc) }, resto: new Int16Array(N) });
/** Suma un día. Si no se pudo bajar (`d` null), los códigos quedan como estaban y el día va sin dato. */
export function sumarDia(e: Estado, d: DiaCrudo | null) {
  const f = mas(e.ultimo, 1), mes = Number(f.slice(5, 7)), v = () => new Int16Array(N).fill(NONE), x: DiaHist = { tn: d?.tn ?? v(), tx: d?.tx ?? v(), mm: v(), fwi: v() };
  if (d)
    for (let i = 0; i < N; i++) {
      if (d.te[i] === NONE || d.hu[i] === NONE || d.vi[i] === NONE || d.mm[i] === NONE) continue;
      x.mm[i] = d.mm[i] + Math.max(0, e.resto[i]);
      const r = fwiDia({ ffmc: e.cod.ffmc[i], dmc: e.cod.dmc[i], dc: e.cod.dc[i] }, d.te[i] / 10, d.hu[i] / 10, d.vi[i] / 10, x.mm[i] / 10, mes, latOf(Math.floor(i / NI)));
      e.cod.ffmc[i] = r.ffmc; e.cod.dmc[i] = r.dmc; e.cod.dc[i] = r.dc;
      x.fwi[i] = Math.round(r.fwi * 10);
    }
  e.resto = d?.mmTarde ?? new Int16Array(N);
  e.dias.push(x);
  if (e.dias.length > DIAS_ATRAS) e.dias.shift();
  e.ultimo = f;
}
export function guardar(e: Estado): Buffer {
  const h = Buffer.from(JSON.stringify({ v: 1, n: N, ultimo: e.ultimo, dias: e.dias.length }).padEnd(100)), de = (x: Int16Array | Float32Array) => Buffer.from(x.buffer, x.byteOffset, x.byteLength);
  return Buffer.concat([h, ...ESTADO.map((k) => de(e.cod[k])), ...e.dias.flatMap((d) => SERIES.map((k) => de(d[k]))), de(e.resto)]);
}
export function abrirEstado(b: Buffer): Estado | null {
  try {
    const h = JSON.parse(b.subarray(0, 100).toString()) as { v: number; n: number; ultimo: string; dias: number };
    if (h.v !== 1 || h.n !== N || b.length !== 100 + N * (12 + h.dias * 8 + 2)) return null;
    const u = Uint8Array.from(b.subarray(100)).buffer;
    let o = 0;
    const f = () => { o += N * 4; return new Float32Array(u, o - N * 4, N); }, s = () => { o += N * 2; return new Int16Array(u, o - N * 2, N); };
    const cod = { ffmc: f(), dmc: f(), dc: f() };
    return { ultimo: h.ultimo, cod, dias: Array.from({ length: h.dias }, () => ({ tn: s(), tx: s(), mm: s(), fwi: s() })), resto: s() };
  } catch {
    return null;
  }
}

interface Corrida { run: Date; pasos: Paso[] }
/** El peligro de cada día que viene en una casilla, siguiendo los códigos desde el último día medido. `desde`: primer día a calcular. */
export function fwiQueViene(e: Estado, c: Corrida, i: number): [string, number][] {
  const out: [string, number][] = [], base = c.run.getTime(), lat = latOf(Math.floor(i / NI));
  let cod = { ffmc: e.cod.ffmc[i], dmc: e.cod.dmc[i], dc: e.cod.dc[i] }, mm = Math.max(0, e.resto[i]) / 10, antes: Paso | null = null;
  // Lo que falta entre el último día arrastrado y la corrida, si la hay: sin esos días no se puede seguir.
  if (Date.parse(e.ultimo) < base - DAY) return [];
  for (const p of c.pasos) {
    const t = base + p.h * 3600_000, hoy = iso(t);
    if (hoy <= e.ultimo) { antes = p; continue; }
    if (p.c.mm[i] !== NONE) mm += p.c.mm[i] / 10;
    if (new Date(t).getUTCHours() === 18) {
      if (p.c.te[i] === NONE || p.c.hu[i] === NONE) return out;
      // Mediodía solar: el promedio de las 12 y las 15, si el modelo da las dos.
      const q = antes && p.dt === 3 && antes.c.te[i] !== NONE ? antes : p, m = (k: 'te' | 'hu') => (p.c[k][i] + q.c[k][i]) / 20, vi = (x: Paso) => Math.hypot(x.c.u[i], x.c.v[i]) * 0.36;
      const r = fwiDia(cod, m('te'), m('hu'), (vi(p) + vi(q)) / 2, mm, Number(hoy.slice(5, 7)), lat);
      cod = r;
      out.push([hoy, Math.round(r.fwi * 10) / 10]);
      mm = 0;
    }
    antes = p;
  }
  return out;
}
const mediana = (x: number[]) => { const s = x.sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Hacia dónde lleva el viento cerca del suelo lo que sale de un foco: 12 h, hora por hora. */
export function humoDe(c: Corrida, f: Foco, now: number): Humo | null {
  const x: [number, number][] = [[f[0], f[1]]];
  let [lon, lat] = f;
  for (let h = 0; h < 12; h++) {
    const t = now + h * 3600_000, p = c.pasos.find((q) => c.run.getTime() + q.h * 3600_000 >= t), i = cellOf(lon, lat);
    if (!p || i < 0 || p.c.u[i] === NONE) return null;
    lon += (p.c.u[i] / 10) * 3.6 / (111.2 * Math.cos((lat * Math.PI) / 180));
    lat += (p.c.v[i] / 10) * 3.6 / 111.2;
    if (h % 3 === 2) x.push([Math.round(lon * 100) / 100, Math.round(lat * 100) / 100]);
  }
  return { lon: f[0], lat: f[1], n: f[2], x };
}

export interface Trabajo {
  corrida(id: IdCampo, run: Date): Promise<Paso[]>;
  dias(ds: string[], cada: (d: DiaCrudo | null) => void): Promise<void>;
}
/** Acá mismo (para las pruebas). */
export const trabajoAca = (net: Net): Trabajo => ({ corrida: (id, run) => bajarCorrida(id, net, run), dias: async (ds, cada) => { for (const d of ds) cada(await bajarDia(net, d).catch(() => null)); } });
type Aviso = { pasos?: Paso[]; dia?: DiaCrudo | null; fin?: boolean; error?: string };
const hijo = (pide: object, cada: (m: Aviso) => void) =>
  new Promise<void>((ok, mal) => {
    const c = fork(new URL('./proc.ts', import.meta.url), [], { serialization: 'advanced', stdio: ['ignore', 'inherit', 'inherit', 'ipc'], execArgv: [...process.execArgv.filter((a) => !a.startsWith('--cpu-prof')), '--max-old-space-size=160'] });
    try { setPriority(c.pid!, 19); } catch { /* sin permiso: igual anda */ }
    const t = setTimeout(() => c.kill(), 90 * 60_000);
    let bien = false;
    c.on('message', (m: Aviso) => { if (m.error) mal(new Error(m.error)); else { if (m.pasos || m.fin) bien = true; cada(m); } });
    c.on('exit', (code) => { clearTimeout(t); if (bien) ok(); else mal(new Error(`el proceso del campo terminó (${code})`)); });
    c.on('error', mal);
    c.send(pide);
  });
export const trabajoAparte: Trabajo = {
  corrida: async (id, run) => { let r: Paso[] = []; await hijo({ id, run: run.toISOString() }, (m) => { if (m.pasos) r = m.pasos; }); return r; },
  dias: (ds, cada) => hijo({ dias: ds }, (m) => { if (!m.fin) cada(m.dia ?? null); }),
};

export class Campo {
  private net: Net;
  private file: TextFile | null;
  private trabajo: Trabajo;
  private clima: () => Promise<MapasClima | null>;
  private e: Estado | null = null;
  private corridas = new Map<IdCampo, Corrida>();
  private mapas: { de: string; v: Omit<MapasCampo, 'humo'> } | null = null;
  private pide: Promise<void> | null = null;
  private leido = false;
  private intento = 0;

  private anual: () => Float32Array | null;
  constructor(net: Net, file: TextFile | null, trabajo: Trabajo, clima: () => Promise<MapasClima | null>, anual: () => Float32Array | null = () => null) {
    this.anual = anual;
    this.net = net;
    this.file = file;
    this.trabajo = trabajo;
    this.clima = clima;
  }
  start() {
    const va = () => void this.renovar().catch(() => undefined);
    setTimeout(va, 420_000).unref();
    setInterval(va, 40 * 60_000).unref();
  }
  renovar(now = Date.now()): Promise<void> {
    this.intento = now;
    this.pide ??= this.trae(now).finally(() => { this.pide = null; });
    return this.pide;
  }
  private async trae(now: number) {
    const avisa = (e: Error) => { console.warn(`[campo] ${e.message}`); return null; };
    if (!this.leido) {
      this.leido = true;
      const b = await this.file?.readBytes().catch(() => null);
      this.e = b ? abrirEstado(b) : null;
    }
    const run = await ultimaCorrida('ecmwf', this.net, now);
    if (run) {
      const hoy = iso(run.getTime());
      // Los días hasta ayer; hoy todavía es pronóstico.
      if (!this.e || Date.parse(this.e.ultimo) < run.getTime() - 40 * DAY) this.e = null;
      const e = this.e ?? estadoNuevo(mas(hoy, -DIAS_ATRAS)), faltan: string[] = [];
      for (let d = mas(e.ultimo, 1); d < hoy; d = mas(d, 1)) faltan.push(d);
      if (faltan.length) {
        // Sobre una copia: mientras tanto se sigue mostrando lo de antes.
        const c: Estado = { ultimo: e.ultimo, dias: [...e.dias], cod: { ffmc: e.cod.ffmc.slice(), dmc: e.cod.dmc.slice(), dc: e.cod.dc.slice() }, resto: e.resto };
        let mal = 0;
        await this.trabajo.dias(faltan, (d) => { if (!d) mal++; sumarDia(c, d); });
        // Si no bajó casi nada, es un corte: se prueba de nuevo en vez de guardar días vacíos.
        if (mal > faltan.length * 0.2) throw new Error(`faltaron ${mal} de ${faltan.length} días`);
        this.e = c;
        await this.file?.writeBytes(guardar(c), `Campo ${c.ultimo}`).catch(avisa);
      }
    }
    for (const id of IDS) {
      const r = id === 'ecmwf' ? run : await ultimaCorrida(id, this.net, now).catch(() => null);
      if (!r || this.corridas.get(id)?.run.getTime() === r.getTime()) continue;
      const pasos = await this.trabajo.corrida(id, r).catch(avisa);
      if (pasos?.length) this.corridas.set(id, { run: r, pasos });
    }
    for (const [id, c] of this.corridas) if (now - c.run.getTime() > 3 * DAY) this.corridas.delete(id);
  }
  /** Alguien entró y todavía no hay nada: se empieza ya, sin esperar el turno. */
  private apura(now: number) { if (!this.pide && now - this.intento > 10 * 60_000) void this.renovar(now).catch(() => undefined); }
  private armar(): Omit<MapasCampo, 'humo'> | null {
    const e = this.e, cs = [...this.corridas.values()];
    if (!e || !cs.length) return null;
    const de = `${e.ultimo}|${cs.map((c) => c.run.toISOString()).join()}|${!!this.anual()}`;
    if (this.mapas?.de !== de) {
      const por = new Map<string, Int16Array[]>(), an = this.anual(), G = REGION_LLUVIA;
      // En el desierto casi no hay plantas que quemar: ahí el índice no dice nada. Se deja sin pintar donde llueven menos de 100 mm por año.
      const pelado = (i: number) => {
        if (!an) return false;
        const x = Math.floor((lonOf(i % NI) - G.oeste) / G.paso), y = Math.floor((G.norte - latOf(Math.floor(i / NI))) / G.paso);
        return x >= 0 && y >= 0 && x < G.ni && y < G.nj && an[y * G.ni + x] > 0 && an[y * G.ni + x] < 100;
      };
      for (const c of cs)
        for (let i = 0; i < N; i++) if (!pelado(i)) for (const [d, v] of fwiQueViene(e, c, i)) {
          let xs = por.get(d);
          if (!xs) por.set(d, (xs = []));
          const k = cs.indexOf(c);
          (xs[k] ??= new Int16Array(N).fill(NONE))[i] = Math.round(v * 10);
        }
      const fwi = [...por].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([dia, xs]) => {
        const ys = xs.filter(Boolean);
        return { dia, de: ys.length, b: empaca(Int16Array.from({ length: N }, (_, i) => { const v = ys.map((y) => y[i]).filter((q) => q !== NONE); return v.length ? mediana(v) : NONE; })) };
      });
      const seco = new Int16Array(N);
      for (let i = 0; i < N; i++) { let k = e.dias.length - 1; while (k >= 0 && !(e.dias[k].mm[i] >= LLUVIA_UTIL * 10)) k--; seco[i] = e.dias.length - 1 - k; }
      this.mapas = { de, v: { fwi, seco: { dia: e.ultimo, b: empaca(seco) } } };
    }
    return this.mapas.v;
  }
  /** null: todavía se está armando. */
  async mapa(now = Date.now()): Promise<MapasCampo | null> {
    const m = this.armar(), c = this.corridas.get('ecmwf') ?? this.corridas.get('gfs');
    if (!m) { this.apura(now); return null; }
    const hoy = iso(now - 3 * 3600_000), fs = c ? ((await this.clima().catch(() => null))?.fuegos?.x ?? []) : [];
    // Los más grandes: con todos, el mapa sería una maraña.
    const humo = [...fs].filter((f) => f[2] >= 3 || f[3] >= 40).sort((a, b) => b[2] * b[3] - a[2] * a[3]).slice(0, 90).flatMap((f) => humoDe(c!, f, now) ?? []);
    return { ...m, fwi: m.fwi.filter((d) => d.dia >= hoy).slice(0, 7), humo };
  }
  /** Hacia dónde llevaría el viento el humo de un fuego, cada 3 h. */
  humoDesde(lon: number, lat: number, now = Date.now()): [number, number][] | null {
    const c = this.corridas.get('ecmwf') ?? this.corridas.get('gfs');
    return (c && humoDe(c, [lon, lat, 1, 1], now)?.x) ?? null;
  }
  async punto(lon: number, lat: number): Promise<PuntoCampo | null> {
    const i = cellOf(lon, lat), e = this.e;
    if (i < 0 || !e || !this.corridas.size) { this.apura(Date.now()); return null; }
    const d1 = (v: number) => (v === NONE ? null : v / 10), serie = (k: keyof DiaHist) => e.dias.map((d) => d1(d[k][i]));
    const l = (await this.clima().catch(() => null))?.lluvia, en = (b?: string) => (b ? valorEn(abre(b), REGION_LLUVIA, lon, lat) : null), mm = en(l?.mm[90]), pct = en(l?.pct[90]);
    return {
      hist: { desde: mas(e.ultimo, 1 - e.dias.length), tn: serie('tn'), tx: serie('tx'), mm: serie('mm'), fwi: serie('fwi') },
      modelos: IDS.flatMap((id) => {
        const c = this.corridas.get(id);
        if (!c) return [];
        const pasos = c.pasos.filter((p) => LISTA.every((k) => p.c[k][i] !== NONE)).map((p) => ({ t: c.run.getTime() + p.h * 3600_000, dt: p.dt, te: p.c.te[i] / 10, hu: Math.min(100, p.c.hu[i] / 10), u: p.c.u[i] / 10, v: p.c.v[i] / 10, mm: p.c.mm[i] / 10 }));
        return [{ nombre: NOMBRE[id], run: c.run.toISOString(), pasos, fwi: fwiQueViene(e, c, i) }];
      }),
      medida: mm === null || pct === null ? null : { mm: Math.round(mm), pct: Math.round(pct) },
    };
  }
}
