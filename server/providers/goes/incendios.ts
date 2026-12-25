/**
 * Seguimiento de incendios con el GOES-19, cada 10 minutos (fuegos.ts). Junta los píxeles con calor que están pegados, los reconoce de una imagen a la otra y anota
 * cuándo empezó, cuánto pesa, qué lugares se fueron sumando y si una nube lo tapa. Ver docs/incendios.md.
 */
import type { EstadoFuego, Incendio, IncendiosResponse } from '../../../shared/incendios.ts';
import { SAT_REGION } from '../../../shared/satelite.ts';
import type { TextFile } from '../../github-file.ts';
import { fileTimes, listKeys, type GlmUpstream } from '../glm/index.ts';
import { VISTA, deBytes, type Imagen, type Pixel } from './fuegos.ts';
import { ABI_BUCKET, horaDe, type AbiReader } from './index.ts';

const MIN = 60_000, HORA = 60 * MIN, DIA = 24 * HORA;
/** Los píxeles acá miden de 2 a 4 km: hasta esta distancia son el mismo fuego. */
const PEGADOS = 7;
/** Una celda: lugar, primera y última vez con calor. */
interface Celda { lon: number; lat: number; a: number; z: number }
interface Fuego { id: number; ini: number; ult: number; veces: number; seguro: boolean; max: number; c: Record<string, Celda>; /** [hora, MW o null si estaba tapado]. */ h: [number, number | null][] }
export interface EstadoSeg { /** La primera imagen mirada. */ desde: number; hora: number; sig: number; f: Fuego[] }
const km = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => Math.hypot((a.lon - b.lon) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180), a.lat - b.lat) * 111.2;
const RUMBO = ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'];
const centro = (x: { lon: number; lat: number }[]) => ({ lon: x.reduce((s, p) => s + p.lon, 0) / x.length, lat: x.reduce((s, p) => s + p.lat, 0) / x.length });

/**
 * Lugares que el satélite marca casi siempre y no son incendios. Salen de mirar 120 días de 2026 a cinco horas distintas: el primero brilla todos los días a la misma hora
 * (reflejo del sol) y el segundo, la mitad de las semanas en el mismo punto.
 */
const FIJOS = [{ lon: -70.895, lat: -29.12, km: 10 }, { lon: -71.598, lat: -35.839, km: 6 }];
/** Grupos de píxeles pegados. */
export function grupos(px: Pixel[]): Pixel[][] {
  const libre = new Set(px), out: Pixel[][] = [];
  for (const p of px) {
    if (!libre.delete(p)) continue;
    const g = [p];
    for (let i = 0; i < g.length; i++) for (const q of libre) if (Math.abs(q.lat - g[i].lat) < 0.07 && km(q, g[i]) <= PEGADOS) { libre.delete(q); g.push(q); }
    out.push(g);
  }
  return out;
}
const tapado = (v: Uint8Array, p: { lon: number; lat: number }) => v[Math.floor((SAT_REGION.n - p.lat) / VISTA.paso) * VISTA.W + Math.floor((p.lon - SAT_REGION.w) / VISTA.paso)] === 2;

/** Suma una imagen. Tienen que venir en orden. */
export function sumar(e: EstadoSeg, im: Imagen, t: number) {
  if (t <= e.hora) return;
  e.hora = t;
  e.desde ||= t;
  const vivos = new Map<Fuego, number>();
  for (const g of grupos(im.px.filter((p) => !FIJOS.some((q) => km(p, q) <= q.km)))) {
    // Los que tocan una celda con calor de las últimas 24 h. Si une dos fuegos, queda el más viejo.
    const cerca = e.f.filter((f) => Object.values(f.c).some((c) => t - c.z <= DIA && g.some((p) => Math.abs(p.lat - c.lat) < 0.07 && km(p, c) <= PEGADOS))).sort((a, b) => a.ini - b.ini);
    // Un punto dudoso solo no arranca un incendio.
    if (!cerca.length && !g.some((p) => p.duda < 2)) continue;
    let f = cerca[0];
    if (!f) e.f.push((f = { id: e.sig++, ini: t, ult: t, veces: 0, seguro: false, max: 0, c: {}, h: [] }));
    for (const o of cerca.slice(1)) {
      for (const [k, c] of Object.entries(o.c)) f.c[k] = f.c[k] ? { ...c, a: Math.min(c.a, f.c[k].a), z: Math.max(c.z, f.c[k].z) } : c;
      const m = new Map(f.h);
      for (const [q, v] of o.h) m.set(q, v === null ? (m.get(q) ?? null) : v + (m.get(q) ?? 0));
      f.h = [...m].sort((a, b) => a[0] - b[0]);
      f.max = Math.max(f.max, ...f.h.map((q) => q[1] ?? 0));
      f.veces = Math.max(f.veces, o.veces);
      if (vivos.has(o)) vivos.set(f, (vivos.get(f) ?? 0) + vivos.get(o)!);
      vivos.delete(o);
      e.f.splice(e.f.indexOf(o), 1);
    }
    for (const p of g) { const c = f.c[p.k]; if (c) c.z = t; else f.c[p.k] = { lon: p.lon, lat: p.lat, a: t, z: t }; }
    f.seguro ||= g.some((p) => p.duda === 0);
    vivos.set(f, (vivos.get(f) ?? 0) + g.reduce((s, p) => s + p.mw, 0));
  }
  for (const f of e.f) {
    const mw = vivos.get(f);
    if (mw !== undefined) { f.ult = t; f.veces++; f.h.push([t, mw]); f.max = Math.max(f.max, mw); }
    else { const u = Object.values(f.c).filter((c) => c.z >= f.ult - HORA); f.h.push([t, u.filter((c) => tapado(im.vista, c)).length * 2 > u.length ? null : 0]); }
    f.h = f.h.filter((q) => q[0] > t - DIA);
    for (const [k, c] of Object.entries(f.c)) if (t - c.z > DIA) delete f.c[k];
  }
  // Se olvida a las 24 h del último calor; si fue un solo destello, a las 3.
  e.f = e.f.filter((f) => t - f.ult <= (f.veces < 3 ? 3 * HORA : DIA));
}

const media = (x: number[]) => (x.length ? x.reduce((s, v) => s + v, 0) / x.length : 0);
const entre = (f: Fuego, a: number, z: number) => f.h.filter((q) => q[0] > a && q[0] <= z && q[1] !== null).map((q) => q[1]!);
/** Crece o baja: la última hora contra las dos anteriores. La potencia salta mucho de una imagen a otra, por eso el margen es ancho. */
export function estadoDe(f: Fuego, t: number): EstadoFuego {
  const hora = f.h.filter((q) => q[0] > t - HORA), ya = media(entre(f, t - HORA, t)), antes = media(entre(f, t - 3 * HORA, t - HORA));
  if (hora.length && hora.filter((q) => q[1] === null).length * 2 > hora.length) return 'nubes';
  if (t - f.ult > HORA) return 'sin';
  const nuevas = Object.values(f.c).filter((c) => c.a > t - HORA).length;
  if (ya > antes * 1.5 && ya - antes > 20 && (nuevas > 0 || ya > antes * 2)) return 'crece';
  return ya < antes * 0.6 ? 'baja' : 'sigue';
}
/** Hacia dónde se corrió: el centro de lo que arde ahora contra el de lo que ardía de 3 a 9 h antes. Menos de un píxel y medio no se puede asegurar. */
export function avance(f: Fuego, t: number): Incendio['avanza'] {
  const cs = Object.values(f.c), ya = cs.filter((c) => c.z > f.ult - HORA), antes = cs.filter((c) => c.a <= f.ult - 3 * HORA), nuevas = ya.filter((c) => c.a > f.ult - 6 * HORA);
  if (!antes.length || !nuevas.length || t - f.ult > 6 * HORA) return null;
  const a = centro(antes), b = centro(nuevas), d = km(a, b);
  return d < 5 ? null : { rumbo: RUMBO[Math.round(((Math.atan2((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180) / Math.PI + 360) / 45) % 8], km: Math.round(d) };
}
function curva(f: Fuego): Incendio['curva'] {
  const m = new Map<number, (number | null)[]>();
  for (const [t, v] of f.h) { const k = Math.floor(t / (30 * MIN)) * 30 * MIN; m.set(k, [...(m.get(k) ?? []), v]); }
  return [...m].map(([k, v]) => { const x = v.filter((q) => q !== null); return [k, x.length ? Math.round(media(x)) : null]; });
}
/** Cuántos se muestran: con todos, en agosto serían cientos. */
const MOSTRAR = 60;
/** Vale la pena seguirlo: lo vio tres veces o más y al menos una sin dudas. */
/** Un brillo de menos de una hora que ya no está suele ser el reflejo del sol en paneles solares o en un techo. */
const sirve = (f: Fuego, t: number) => f.veces >= 3 && f.seguro && (f.ult - f.ini >= HORA || t - f.ult <= HORA / 2);
export function lista(e: EstadoSeg, lugar: (lon: number, lat: number) => string | null, humo: (lon: number, lat: number) => [number, number][] | null): IncendiosResponse {
  const t = e.hora, sitio = new Map<Fuego, string>(), fs = e.f.filter((f) => { const c = centro(Object.values(f.c)), l = sirve(f, t) && lugar(c.lon, c.lat); if (l) sitio.set(f, l); return !!l; }), peso = (f: Fuego) => media(entre(f, t - 3 * HORA, t)) + f.max * 0.2;
  const xs = fs.sort((a, b) => peso(b) - peso(a)).slice(0, MOSTRAR).map((f): Incendio => {
    const cs = Object.values(f.c), ya = cs.filter((c) => c.z > f.ult - HORA), c = centro(ya), u = entre(f, t - HORA, t);
    let largo = 0;
    for (const a of cs) for (const b of cs) largo = Math.max(largo, km(a, b));
    const r = (v: number) => Math.round(v * 1000) / 1000, est = estadoDe(f, t);
    return { id: f.id, lon: r(c.lon), lat: r(c.lat), lugar: sitio.get(f)!, ini: f.ini, ult: f.ult, antes: f.ini <= e.desde + HORA, estado: est, mw: Math.round(media(u)), max: Math.round(f.max), largo: Math.round(largo + 3), avanza: avance(f, t), curva: curva(f), px: cs.map((q) => [q.lon, q.lat, q.a, q.z]), humo: est === 'sin' ? null : humo(c.lon, c.lat) };
  });
  return { hora: t, x: xs, otros: fs.length - xs.length };
}

export class Incendios {
  private up: GlmUpstream;
  private lee: AbiReader;
  private file: TextFile | null;
  private lugar: (lon: number, lat: number) => string | null;
  private humo: (lon: number, lat: number) => [number, number][] | null;
  private e: EstadoSeg | null = null;
  private pide: Promise<void> | null = null;
  private at = 0;

  constructor(up: GlmUpstream, lee: AbiReader, file: TextFile | null, lugar: Incendios['lugar'], humo: Incendios['humo']) {
    this.up = up;
    this.lee = lee;
    this.file = file;
    this.lugar = lugar;
    this.humo = humo;
  }
  start() {
    const va = () => void this.renovar();
    setTimeout(va, 90_000).unref();
    setInterval(va, 3 * MIN).unref();
  }
  renovar(now = Date.now()): Promise<void> {
    if (now - this.at < MIN) return this.pide ?? Promise.resolve();
    this.at = now;
    return (this.pide ??= this.trae(now).catch((e: Error) => console.warn(`[incendios] ${e.message}`)).finally(() => { this.pide = null; }));
  }
  private async trae(now: number) {
    if (!this.e) {
      const g = await Promise.resolve(this.file?.read()).then((t) => (t ? (JSON.parse(t) as EstadoSeg) : null), () => null);
      this.e = g && Array.isArray(g.f) && now - g.hora < DIA ? g : { desde: 0, hora: 0, sig: 1, f: [] };
    }
    const e = this.e, desde = Math.max(e.hora, now - DIA), ks: string[] = [];
    for (let h = Math.floor(desde / HORA); h <= Math.floor(now / HORA); h++) {
      const d = new Date(h * HORA), doy = Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / DIA) + 1, p = (v: number, w: number) => String(v).padStart(w, '0');
      const xml = await this.up.text(`${ABI_BUCKET}/?list-type=2&prefix=ABI-L2-FDCF/${d.getUTCFullYear()}/${p(doy, 3)}/${p(d.getUTCHours(), 2)}/`).catch(() => '');
      ks.push(...listKeys(xml).filter((k) => fileTimes(k)));
    }
    let faltan = ks.map((k) => ({ k, t: horaDe(k) })).filter((x) => x.t > desde).sort((a, b) => a.t - b.t);
    // Si hay mucho atrasado, alcanza con una imagen cada media hora hasta la última hora.
    if (faltan.length > 12) faltan = faltan.filter((x, i) => i % 3 === 0 || x.t > now - HORA);
    // Se arma aparte y se cambia de una: mientras tanto se ve lo anterior.
    const c = structuredClone(e);
    for (const x of faltan) {
      const b = await this.lee(`${ABI_BUCKET}/${x.k}`, x.t).catch(() => null);
      if (b) sumar(c, deBytes(b), x.t);
    }
    if (c.hora === e.hora) return;
    this.e = c;
    await this.file?.write(JSON.stringify(c), 'Incendios');
  }
  private hecho: { hora: number; at: number; v: IncendiosResponse } | null = null;
  /** null: todavía está mirando las últimas 24 h. */
  response(): IncendiosResponse | null {
    if (!this.e?.hora) return null;
    // Cada tanto se rehace aunque no haya imagen nueva: el viento para el humo puede haber llegado después.
    if (this.hecho?.hora !== this.e.hora || Date.now() - this.hecho.at > (this.hecho.v.x.some((f) => f.humo) ? 5 * MIN : MIN / 2)) this.hecho = { hora: this.e.hora, at: Date.now(), v: lista(this.e, this.lugar, this.humo) };
    return this.hecho.v;
  }
}
