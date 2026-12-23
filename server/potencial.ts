/** Potencial de toda la región por parte del día (shared/potencial.ts), con los mapas y los frentes de la sinóptica. */
import { setImmediate as ceder } from 'node:timers/promises';
import type { Parte } from '../shared/campos.ts';
import { AYUDAS, FRENTE_KM, potencialDe, type Potencial } from '../shared/potencial.ts';
import { perfilSur } from './providers/modelos/calc.ts';
import type { Chance, Grado } from '../shared/modelos.ts';
import { distanciaA, HORA_MS, type Frente } from '../shared/sinoptica.ts';
import { latDe, lonDe, N, NI, NJ, NO, O, PASO } from '../shared/grilla.ts';

/** Lo que hace falta de la sinóptica. */
export interface FuentePot {
  corrida: number;
  frentes(t: number): Frente[] | null;
  mapas: { valores(t: number, partes: Parte[]): Promise<Record<string, Float32Array> | null> } | null;
}
const CAMPOS: Parte[] = ['cape', 'u10', 'v10', 'u500', 'v500', 'u925', 'v925', 'u850', 'v850', 'u700', 'v700', 'u250', 'v250', 't850', 't500', 'rocio', 'giro'];
/** Altura típica de 925, 850, 700, 500 y 250 hPa (m): la helicidad casi no depende de estos valores. */
const ALTURAS = [770, 1480, 3050, 5750, 10_600];
/** Por casilla: potencial, energía, viento en altura y ayudas (un bit cada una). SIN: no se sabe. */
type Capa = { c: Uint8Array; r: Uint8Array; e: Uint8Array; v: Uint8Array; a: Uint8Array };
const SIN = 255;
/** De la región que se muestra: lo demás de la carta es océano. */
const REGION = { oeste: -77, este: -44, norte: -18, sur: -58 };

/** Km al frente más cercano; Infinity si está lejos. NaN en todos lados si no hay carta de esa hora. */
function aFrentes(fs: Frente[] | null): Float32Array {
  const d = new Float32Array(N).fill(fs ? Infinity : NaN);
  for (const { p } of fs ?? []) {
    const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), m = FRENTE_KM / 100, mx = m * 2;
    for (let j = 0; j < NJ; j++) {
      const lat = latDe(j);
      if (lat > Math.max(...ys) + m || lat < Math.min(...ys) - m) continue;
      for (let i = 0; i < NI; i++) {
        const lon = lonDe(i);
        if (lon < Math.min(...xs) - mx || lon > Math.max(...xs) + mx) continue;
        d[j * NI + i] = Math.min(d[j * NI + i], distanciaA(p, lon, lat).km);
      }
    }
  }
  return d;
}

export class Potenciales {
  private fuente: () => FuentePot | null;
  private listas = new Map<string, Promise<(Capa | null)[]>>();
  constructor(fuente: () => FuentePot | null) {
    this.fuente = fuente;
  }
  /** Cambia con cada corrida: lo que se armó con esto hay que rehacerlo. */
  version = () => this.fuente()?.corrida ?? 0;

  /** Las cuatro partes de un día argentino. null: esa parte no la cubre la carta. */
  dia(fecha: string): Promise<(Capa | null)[]> {
    const f = this.fuente(), k = `${fecha}|${f?.corrida ?? 0}`;
    if (!f?.mapas || !f.corrida) return Promise.resolve([null, null, null, null]);
    const ya = this.listas.get(k);
    if (ya) return ya;
    const r = (async () => {
      const t0 = Date.parse(`${fecha}T03:00:00Z`), out: (Capa | null)[] = [];
      for (let q = 0; q < 4; q++) out.push(await this.parte(f, t0 + q * 6 * HORA_MS));
      return out;
    })();
    this.listas.set(k, r);
    r.catch(() => this.listas.delete(k));
    while (this.listas.size > 6) this.listas.delete(this.listas.keys().next().value!);
    return r;
  }

  /** De las 6 h que empiezan en `t`, la hora con más potencial de cada casilla. */
  private async parte(f: FuentePot, t: number): Promise<Capa | null> {
    const de = (x = SIN) => new Uint8Array(N).fill(x), o: Capa = { c: de(), r: de(0), e: de(0), v: de(0), a: de(0) }, mejor = new Float32Array(N).fill(-1);
    let hay = false;
    for (const h of [0, 3]) {
      const m = await f.mapas!.valores(t + h * HORA_MS, CAMPOS);
      if (!m) continue;
      hay = true;
      const fr = aFrentes(f.frentes(t + h * HORA_MS));
      for (let j = 0; j < NJ; j++) {
        if (latDe(j) > REGION.norte || latDe(j) < REGION.sur) continue;
        for (let i = 0; i < NI; i++) {
          if (lonDe(i) < REGION.oeste || lonDe(i) > REGION.este) continue;
          const k = j * NI + i, corte = Math.hypot(m.u500[k] - m.u10[k], m.v500[k] - m.v10[k]);
          const rota = perfilSur(m.u10[k], m.v10[k], 0, ALTURAS, [m.u925[k], m.u850[k], m.u700[k], m.u500[k], m.u250[k]], [m.v925[k], m.v850[k], m.v700[k], m.v500[k], m.v250[k]], 3000)?.srh ?? NaN;
          const p = potencialDe({ cape: m.cape[k], corte, rocio: m.rocio[k], norte: Number.isNaN(m.v925[k]) ? -m.v850[k] : Math.max(-m.v925[k], -m.v850[k]), dT: m.t850[k] - m.t500[k], giro: m.giro[k], frente: fr[k], rota });
          const orden = p ? p.r * 1e7 + m.cape[k] * corte : -1;
          if (!p || orden <= mejor[k]) continue;
          mejor[k] = orden;
          o.c[k] = p.c, o.r[k] = p.r, o.e[k] = p.e, o.v[k] = p.v, o.a[k] = p.a.reduce((s, x) => s | (1 << AYUDAS.indexOf(x)), 0);
        }
      }
      await ceder();
    }
    return hay ? o : null;
  }
}
/** Lo de una casilla: el punto de la carta más cercano (cada 0,5°). */
export function potencialEn(c: Capa | null, lon: number, lat: number): Potencial | null {
  const i = Math.round((lon - O) / PASO), j = Math.round((NO - lat) / PASO), k = j * NI + i;
  if (!c || i < 0 || j < 0 || i >= NI || j >= NJ || c.c[k] === SIN) return null;
  return { c: c.c[k] as Chance, r: c.r[k] as Grado, e: c.e[k] as Chance, v: c.v[k] as Chance, a: AYUDAS.filter((_, b) => c.a[k] & (1 << b)) };
}
