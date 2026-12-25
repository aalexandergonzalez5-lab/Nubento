/**
 * De las lecturas del celular a hacia dónde mira la cámara. Solo cuentas, sin nada del navegador.
 * El giróscopo es suave pero no sabe dónde está el norte; la brújula lo sabe pero tiembla. Se usa el giróscopo, y la brújula de a poco le
 * dice cuánto hay que girarlo. Si falta alguno, se usa lo que haya: sin norte, o solo la inclinación.
 */
import { aCamara, ejesCelu, type V3 } from '../../shared/cielo-nubes.ts';

const RAD = Math.PI / 180;
export interface Ejes { adelante: V3; arriba: V3 }
export interface Angulos { alpha: number; beta: number; gamma: number }
/** bien: con norte. sinNorte: gira bien, pero hay que acomodarlo. inclinacion: solo cuánto sube o baja. */
export type Estado = 'nada' | 'bien' | 'sinNorte' | 'inclinacion';

/** Gira alrededor de la vertical: `g` grados más de rumbo. */
const girado = ([x, y, z]: V3, g: number): V3 => { const c = Math.cos(g * RAD), s = Math.sin(g * RAD); return [x * c + y * s, y * c - x * s, z]; };
/** Cuánto hay que girar `a` para que quede como `b` (grados). Con los dos ejes anda en cualquier posición, también mirando para arriba. */
export function giroEntre(a: Ejes, b: Ejes): number {
  let c = 0, s = 0;
  for (const k of ['adelante', 'arriba'] as const) { const p = a[k], q = b[k]; c += p[0] * q[0] + p[1] * q[1]; s += p[1] * q[0] - p[0] * q[1]; }
  return Math.atan2(s, c) / RAD;
}
/** Los ejes a partir del cuaternión del sensor de orientación (del celular a este, norte, arriba). */
export function ejesQ([x, y, z, w]: number[], pantalla = 0): Ejes {
  const X: V3 = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)], Y: V3 = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)], Z: V3 = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)], c = Math.cos(pantalla * RAD), s = Math.sin(pantalla * RAD);
  return { adelante: [-Z[0], -Z[1], -Z[2]], arriba: [0, 1, 2].map((k) => Y[k] * c + X[k] * s) as V3 };
}

export class Brujula {
  /** Lo que la persona corrigió, arrastrando o apuntando al Sol (grados). */
  ajuste = 0;
  private suave: Ejes | null = null;
  /** Lo último de cada uno, con su hora (ms). */
  private rel: { e: Ejes; t: number } | null = null;
  private abs: { e: Ejes; t: number } | null = null;
  private inc: { alt: number; giro: number; t: number } | null = null;
  /** Cuánto girar el giróscopo para que apunte al norte, como vector, y cuántas lecturas lo afirman. */
  private norte: [number, number] | null = null;
  private n = 0;
  private decl: number;
  constructor(decl: number) { this.decl = decl; }

  estado(t: number): Estado {
    const hay = (x: { t: number } | null) => !!x && t - x.t < 1500;
    return hay(this.abs) || (hay(this.rel) && this.norte) ? 'bien' : hay(this.rel) ? 'sinNorte' : hay(this.inc) ? 'inclinacion' : 'nada';
  }
  private acercar(g: number) {
    // Las primeras lecturas mandan; después corrige muy de a poco, así no tiembla.
    const k = Math.max(0.02, 1 / ++this.n), p: [number, number] = [Math.cos(g * RAD), Math.sin(g * RAD)];
    this.norte = this.norte ? [this.norte[0] + (p[0] - this.norte[0]) * k, this.norte[1] + (p[1] - this.norte[1]) * k] : p;
  }
  /** Giróscopo. `ios`: el rumbo de la brújula del iPhone, si vino. */
  relativo(a: Angulos, pantalla: number, t: number, ios?: number, error?: number) {
    this.rel = { e: ejesCelu(a.alpha, a.beta, a.gamma, pantalla), t };
    if (ios !== undefined && ios >= 0 && !(error !== undefined && error < 0)) {
      // La brújula del iPhone dice hacia dónde apunta el borde de arriba: con el celular parado o para atrás ya no sirve.
      const y = ejesCelu(a.alpha, a.beta, a.gamma).arriba;
      if (Math.hypot(y[0], y[1]) > 0.5 && a.beta < 60) this.acercar(ios - Math.atan2(y[0], y[1]) / RAD);
      else if (!this.norte) this.norte = [Math.cos((ios + a.alpha) * RAD), Math.sin((ios + a.alpha) * RAD)];
    } else if (this.abs && t - this.abs.t < 120) this.acercar(giroEntre(this.rel.e, this.abs.e));
    this.poner(this.norte ? { adelante: girado(this.rel.e.adelante, this.gira), arriba: girado(this.rel.e.arriba, this.gira) } : this.rel.e, 0.45);
  }
  private get gira() { return this.norte ? Math.atan2(this.norte[1], this.norte[0]) / RAD : 0; }
  /** Con norte (Android). Si además hay giróscopo, solo lo corrige. */
  absoluto(e: Ejes, t: number) {
    this.abs = { e, t };
    if (!this.rel || t - this.rel.t > 500) this.poner(e, 0.08);
  }
  /** Sin giróscopo ni brújula queda para qué lado está el suelo. `g`: lo que mide el acelerómetro. */
  gravedad([x, y, z]: V3, pantalla: number, t: number) {
    const l = Math.hypot(x, y, z);
    if (l < 5 || this.estado(t) === 'bien' || this.estado(t) === 'sinNorte') return;
    const s = pantalla * RAD, a = { alt: Math.asin(Math.max(-1, Math.min(1, -z / l))) / RAD, giro: Math.hypot(x, y) < l * 0.15 ? 0 : Math.atan2(Math.sin(s) * y - Math.cos(s) * x, Math.sin(s) * x + Math.cos(s) * y) / RAD, t }, p = this.inc;
    this.inc = p ? { t, alt: p.alt + (a.alt - p.alt) * 0.15, giro: p.giro + (((a.giro - p.giro + 540) % 360) - 180) * 0.15 } : a;
  }
  private poner(e: Ejes, base: number) {
    const s = this.suave;
    if (!s) { this.suave = e; return; }
    // Quieto se suaviza; al girar rápido, sigue la mano.
    const dif = Math.hypot(...e.adelante.map((x, k) => x - s.adelante[k])), k = Math.min(1, base + dif * 2.5), mez = (p: V3, q: V3) => { const v = p.map((x, i) => x + (q[i] - x) * k), l = Math.hypot(...v) || 1; return v.map((x) => x / l) as V3; };
    this.suave = { adelante: mez(s.adelante, e.adelante), arriba: mez(s.arriba, e.arriba) };
  }
  mira(t: number): { az: number; alt: number; giro: number } | null {
    const e = this.estado(t), az = (a: number) => (((a + this.ajuste) % 360) + 360) % 360;
    if (e === 'nada') return null;
    if (e === 'inclinacion') return { az: az(0), alt: this.inc!.alt, giro: this.inc!.giro };
    const c = aCamara(this.suave!.adelante, this.suave!.arriba);
    return { ...c, az: az(c.az + (e === 'bien' ? this.decl : 0)) };
  }
}
