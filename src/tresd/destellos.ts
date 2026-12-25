/**
 * Qué rayos se ven en cada momento y cuánto prenden la nube. Sirve igual en vivo y en la animación: a medida que corre la hora nacen los
 * rayos de ese rato. No hay puntos: cada rayo ilumina la nube desde adentro, y los más cercanos además se dibujan.
 */
import type { LongFlashMark } from '../../shared/rayos.ts';
import { crece, kmTxt } from '../capas/megas-anim.ts';
import { desdeOjo, type Vista } from './gl.ts';
import { ALCANCE, abajo } from './vista.ts';
import { canal, mega, type Tramo } from './rayos.ts';

const KM = 111.32, RAD = Math.PI / 180;
/** Cada cuánto pueden nacer rayos (s): así ningún lugar se prende más de dos veces por segundo. */
export const PULSO = 0.5;
export const MAX_LUCES = 12;
/** En vivo se repiten los últimos cinco minutos a velocidad real: si la tormenta hace 2 rayos por minuto, se ven 2 por minuto. */
export const RATO = 300;
export const horaViva = (fin: number, s: number) => fin - RATO + (s % RATO);
/** Cada cuánto sale en vivo un megarrayo de la última media hora, con su hora (s). */
export const CADA_MEGA = 25;
const RAYO = 0.46, LUZ = 0.62, QUIETO = 0.5, APAGA = 0.7;

/** Un rayo: lon, lat, hora (s) y, si se sabe, los lugares por donde pasó (lon, lat, lon, lat…). */
export type Rayo = [lon: number, lat: number, t: number, p?: number[]];
interface Luz { lon: number; lat: number; z: number; w: number; nace: number; dura: number }
interface Vivo { lon: number; lat: number; tramos: Tramo[]; nace: number; crece: number; fin: number; cartel: string }
/** Cuánto llega al ojo de algo que está ahí, a `h` km de alto (0 a 1). */
export type Llega = (lon: number, lat: number, h: number) => number;
export interface Lugar { (lon: number, lat: number): { h: number; tope: number } }

/** Más lejos que esto no vale la pena prender nada (km). */
export const alcance = (v: Vista) => { const a = abajo(v.ojo[2] / v.ex); return a * ALCANCE + (1 - a) * Math.max(900, v.ojo[2] * 2.5); };

export class Destellos {
  private luces: Luz[] = [];
  private vivos: Vivo[] = [];
  private pulso = -9;
  private hasta = NaN;
  private lugar: Lugar;
  constructor(lugar: Lugar) { this.lugar = lugar; }

  borrar() {
    this.luces = [];
    this.vivos = [];
    this.hasta = NaN;
  }
  /** `s`: segundos de pantalla; `ahora`: la hora que se mira (s). `entre`: los rayos entre dos horas. `megas`: `t` en la misma cuenta. */
  avanzar(s: number, ahora: number, v: Vista, entre: (a: number, b: number) => Rayo[], megas: { t: number; f: LongFlashMark }[]) {
    this.luces = this.luces.filter((l) => s < l.nace + l.dura);
    this.vivos = this.vivos.filter((x) => s < x.fin);
    if (!(ahora >= this.hasta)) this.hasta = ahora;
    if (s - this.pulso < PULSO) return;
    this.pulso = s;
    const a = this.hasta;
    this.hasta = ahora;
    if (ahora <= a) return;
    for (const m of megas) if (m.t > a && m.t <= ahora && this.vivos.filter((x) => x.cartel).length < 3) this.nacerMega(m.f, s, v);
    this.nacer(entre(a, ahora), s, v);
  }
  /** Para una hora quieta: la nube prendida donde hubo rayos recién, sin moverse. */
  fijos(xs: Rayo[], v: Vista) {
    this.borrar();
    for (const g of this.grupos(xs, v).slice(0, MAX_LUCES)) this.luces.push({ ...g, w: g.w * 0.6, nace: -1, dura: Infinity });
  }
  /** Rayos por zona de ~40 km, de lo que más se nota a lo que menos, solo de lo que se mira. */
  private grupos(xs: Rayo[], v: Vista) {
    const m = new Map<string, { lon: number; lat: number; n: number }>(), s = Math.sin(v.az * RAD), c = Math.cos(v.az * RAD), lejos = alcance(v), arriba = v.alt < -50;
    for (const [lon, lat] of xs) {
      const k = `${Math.round(lon * 2.5)},${Math.round(lat * 2.5)}`, g = m.get(k);
      if (g) (g.lon += (lon - g.lon) / ++g.n), (g.lat += (lat - g.lat) / g.n);
      else m.set(k, { lon, lat, n: 1 });
    }
    return [...m.values()].map((g) => { const [x, y] = desdeOjo(v.ojo, g.lon, g.lat), d = Math.hypot(x, y); return { lon: g.lon, lat: g.lat, z: this.lugar(g.lon, g.lat).h, w: Math.min(1, 0.5 + g.n * 0.08), d, va: d < lejos && (arriba || d < 30 || x * s + y * c > d * 0.55), n: g.n }; })
      .filter((g) => g.va).sort((p, q) => q.n / (q.d + 120) - p.n / (p.d + 120));
  }
  private nacer(xs: Rayo[], s: number, v: Vista) {
    this.grupos(xs, v).slice(0, MAX_LUCES).forEach((g, k) => this.luces.push({ lon: g.lon, lat: g.lat, z: g.z, w: g.w, nace: s + ((k * 0.37) % 1) * (PULSO - 0.1), dura: LUZ }));
    const sn = Math.sin(v.az * RAD), c = Math.cos(v.az * RAD), cerca = xs.map((r) => { const [x, y] = desdeOjo(v.ojo, r[0], r[1]), d = Math.hypot(x, y); return { r, d: d - (r[3]?.length ?? 0) * 3, va: d < 420 && (d < 25 || v.alt < -50 || x * sn + y * c > d * 0.7) }; }).filter((x) => x.va);
    cerca.sort((p, q) => p.d - q.d).slice(0, 3).forEach(({ r: [lon, lat, t, q] }, k) => {
      const p: [number, number][] = [];
      if (q && q.length > 2) for (let i = 0; i + 1 < q.length; i += 2) p.push(desdeOjo([lon, lat, 0], q[i], q[i + 1]));
      const { h, tope } = this.lugar(lon, lat), nace = s + k * 0.13;
      this.vivos.push({ lon, lat, tramos: canal(p.length ? p : [[0, 0]], h, tope, Math.round(t * 7919 + lon * 100)), nace, crece: 0.07, fin: nace + RAYO, cartel: '' });
    });
  }
  /** Avanza por su recorrido en cámara lenta (como en el mapa) y va prendiendo la nube por donde pasa. */
  nacerMega(f: LongFlashMark, s: number, v: Vista | null) {
    if (!f.pts?.length || !f.edges?.length) return;
    if (v && Math.hypot(...desdeOjo(v.ojo, f.lon, f.lat)) > alcance(v)) return;
    const c = crece(f.s) * 1.25, dur = Math.max(0.001, ...f.pts.map((p) => p[2])), n = Math.min(9, f.pts.length);
    this.vivos.push({ lon: f.lon, lat: f.lat, tramos: mega(f, this.lugar), nace: s, crece: c, fin: s + c + QUIETO + APAGA, cartel: `Megarrayo de ${kmTxt(f)} · ${new Date(f.t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })}` });
    const ps = [...f.pts].sort((a, b) => a[2] - b[2]);
    for (let k = 0; k < n; k++) { const [lon, lat, t] = ps[Math.floor(((k + 0.5) / n) * ps.length)]; this.luces.unshift({ lon, lat, z: this.lugar(lon, lat).h, w: 1.3, nace: s + (t / dur) * c, dura: 1.4 }); }
  }

  /** Luces de ahora, para la placa: km desde el ojo (x, y, z) y fuerza. */
  luz(s: number, ojo: Vista['ojo'], llega: Llega = () => 1): number[] {
    const out: number[] = [];
    for (const l of this.luces) {
      const e = (s - l.nace) / l.dura;
      if (e < 0 || out.length >= MAX_LUCES * 4) continue;
      // Se prende rápido y se apaga de a poco, sin parpadear.
      const w = l.w * (l.dura === Infinity ? 1 : e < 0.18 ? e / 0.18 : (1 - (e - 0.18) / 0.82) ** 1.4);
      if (w <= 0.01) continue;
      // El resplandor atraviesa bastante la nube y la lluvia; la Tierra, no.
      const w2 = w * llega(l.lon, l.lat, l.z) ** 0.4;
      if (w2 > 0.01) out.push(...desdeOjo(ojo, l.lon, l.lat), l.z, w2);
    }
    return out;
  }
  /** Los trazos de ahora, de a nueve: desde, hasta, brillo, grosor y tono. */
  trazos(s: number, ojo: Vista['ojo'], llega: Llega = () => 1): Float32Array {
    const out: number[] = [];
    for (const v of this.vivos) {
      const e = s - v.nace;
      if (e < 0) continue;
      const va = e / v.crece, brillo = v.cartel ? 1 - Math.max(0, (e - v.crece - QUIETO) / APAGA) : (1 - Math.min(1, e / RAYO)) ** 0.8;
      if (brillo < 0.02) continue;
      const [x, y] = desdeOjo(ojo, v.lon, v.lat), kx = KM * Math.cos(v.lat * RAD), visto = new Map<string, number>();
      // Un megarrayo puede tener una punta a la vista y la otra tapada: se mira cada ~8 km.
      const ve = (p: Tramo['a']) => { const c = `${Math.round(p[0] / 8)},${Math.round(p[1] / 8)}`; let k = visto.get(c); if (k === undefined) visto.set(c, (k = llega(v.lon + p[0] / kx, v.lat + p[1] / KM, Math.max(1.2, p[2])))); return k; };
      for (const { a, b, g, k, tono } of v.tramos) {
        if (k > va) continue;
        const q = ve(a);
        if (q > 0.04) out.push(a[0] + x, a[1] + y, a[2], b[0] + x, b[1] + y, b[2], brillo * q * Math.min(1, 0.45 + 0.55 * g), g, tono);
      }
    }
    return Float32Array.from(out);
  }
  /** Los carteles de los megarrayos que se están viendo. */
  carteles(s: number): { t: string; lon: number; lat: number; z: number }[] {
    return this.vivos.filter((v) => v.cartel && s >= v.nace).map((v) => ({ t: v.cartel, lon: v.lon, lat: v.lat, z: this.lugar(v.lon, v.lat).tope + 1 }));
  }
  get activo() { return this.vivos.length > 0 || this.luces.some((l) => l.dura !== Infinity); }
}
