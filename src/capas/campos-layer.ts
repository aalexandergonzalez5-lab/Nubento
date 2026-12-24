/**
 * Mapas por nivel arriba del mapa (shared/campos.ts): el color es el valor del modelo a la hora que se mira y las flechas, el
 * viento. Las amarillas son las que midió el satélite; donde no midió, van las del modelo, en gris.
 */
import type { CanvasSource, ExpressionSpecification, GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import { CAMPOS, colorCampo, esViento, KMH, PARTES, PASO_H, SIN, type CampoId, type Parte, type VientoMedido, type VientosResponse } from '../../shared/campos.ts';
import { E, en, latDe, lineas, lonDe, N, NI, NJ, NO, O, PASO, S } from '../../shared/grilla.ts';
import { HORA_MS } from '../../shared/sinoptica.ts';
import { corriente, separacionLineas } from './corriente.ts';

const PASO_MS = PASO_H * HORA_MS;
/** Con el celu alcanza: el modelo tiene un dato cada 55 km y acá cada píxel son ~13. */
const W = 600, merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const H = Math.round((W * (merc(NO) - merc(S))) / (((E - O) * Math.PI) / 180));
const COLORES = 256;
type Mapa = Partial<Record<Parte, Float32Array>>;
export interface Lectura {
  texto: string;
  /** Lo que midió el satélite cerca, si hay. */
  medido?: { kmh: number; dir: number; km: number };
}
const RUMBO = ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'];
export const rumbo = (g: number) => RUMBO[Math.round((((g % 360) + 360) % 360) / 45) % 8];
/** De dónde viene (°) un viento hacia el este `u` y hacia el norte `v`. */
export const desde = (u: number, v: number) => ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360;

/** Cada cuántas celdas de la grilla va una flecha: entre 40 y 75 píxeles. */
export const cadaCuanto = (zoom: number) => [12, 8, 6, 4, 3, 2, 1].find((n) => (n * PASO * 512 * 2 ** zoom) / 360 < 76) ?? 1;

export function decodificar(b: ArrayBuffer, partes: Parte[]): Mapa {
  const x = new Int16Array(b);
  if (x.length !== N * partes.length) throw new Error('mapa con otro tamaño');
  return Object.fromEntries(partes.map((p, k) => [p, Float32Array.from(x.subarray(k * N, (k + 1) * N), (v) => (v === SIN ? NaN : v / PARTES[p]))]));
}

/** El valor que se pinta y, si hay, la dirección de las flechas. */
export function valores(c: CampoId, m: Mapa): { v: Float32Array; u?: Float32Array; w?: Float32Array } {
  const p = CAMPOS[c].partes;
  if (c === 'cizalla') {
    const u = m.u500!.map((x, i) => x - m.u10![i]), w = m.v500!.map((x, i) => x - m.v10![i]);
    return { v: u.map((x, i) => Math.hypot(x, w[i]) * KMH), u, w };
  }
  const a = m[p[0]]!;
  return esViento(c) ? { v: a.map((x, i) => Math.hypot(x, m[p[1]]![i]) * KMH), u: a, w: m[p[1]] } : { v: a };
}

function flecha(relleno: string, borde: string): ImageData {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 56;
  const g = c.getContext('2d')!;
  g.lineJoin = g.lineCap = 'round';
  g.beginPath();
  g.moveTo(16, 5); g.lineTo(26, 21); g.lineTo(18.5, 18.5); g.lineTo(18.5, 50); g.lineTo(13.5, 50); g.lineTo(13.5, 18.5); g.lineTo(6, 21);
  g.closePath();
  g.strokeStyle = borde;
  g.lineWidth = 5;
  g.stroke();
  g.fillStyle = relleno;
  g.fill();
  return g.getImageData(0, 0, 32, 56);
}

/** Punta de flecha de las líneas del chorro, mirando al norte. */
function punta(relleno: string, borde: string): ImageData {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(16, 4); g.lineTo(27, 26); g.lineTo(16, 20.5); g.lineTo(5, 26);
  g.closePath();
  g.strokeStyle = borde;
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = relleno;
  g.fill();
  return g.getImageData(0, 0, 32, 32);
}

export class CamposLayer {
  private map: MlMap;
  /** Nombre de sus capas: el mapa por nivel y el chorro pueden ir juntos. */
  private src: string;
  private run: () => string | null;
  private onUpdate: () => void;
  private campo: CampoId | null = null;
  private t: number | null = null;
  private lienzo = document.createElement('canvas');
  private mapas = new Map<string, Mapa | null>();
  private vientos = new Map<number, VientosResponse & { pedido: number }>();
  private pidiendo = new Set<string>();
  private antes: string | undefined;
  /** Lo dibujado: para no repetir, y para leer un valor. */
  private hecho = '';
  private ahora: { v: Float32Array; u?: Float32Array; w?: Float32Array; m: Mapa } | null = null;
  private punto: [number, number] | null = null;
  private fondo = 0.8;
  error = false;

  constructor(map: MlMap, run: () => string | null, onUpdate: () => void, src = 'nb-campo') {
    this.map = map;
    this.src = src;
    this.run = run;
    this.onUpdate = onUpdate;
    this.lienzo.width = W;
    this.lienzo.height = H;
    map.on('moveend', (e) => !(e as { sigue?: boolean }).sigue && this.campo && this.flechas());
  }

  attach(beforeId: string | undefined) {
    this.antes = beforeId;
    this.hecho = '';
    this.pintar();
  }

  /** Las capas se crean la primera vez que hacen falta. */
  private poner() {
    const m = this.map, FL = `${this.src}-f`;
    if (m.getSource(this.src)) return;
    const osc = document.documentElement.dataset.theme !== 'claro', tinta = osc ? '#f1f5f9' : '#0f172a', halo = osc ? '#0f172a' : '#ffffff';
    for (const [k, im] of [['modelo', flecha(osc ? '#e2e8f0' : '#334155', osc ? 'rgba(15,23,42,.8)' : 'rgba(255,255,255,.85)')], ['sat', flecha('#facc15', '#1c1917')]] as const) if (!m.hasImage(`nb-fl-${k}`)) m.addImage(`nb-fl-${k}`, im, { pixelRatio: 2 });
    m.addSource(this.src, { type: 'canvas', canvas: this.lienzo, animate: false, coordinates: [[O, NO], [E, NO], [E, S], [O, S]] });
    m.addSource(FL, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: 'Mapas por nivel: ECMWF (CC BY 4.0) · Viento medido: NOAA GOES-19' });
    const de = (k: string): ExpressionSpecification => ['==', ['get', 'q'], k], abajo = ['nb-jet', 'nb-sin-iso0'].find((l) => l !== this.src && m.getLayer(l)) ?? this.antes;
    m.addLayer({ id: this.src, type: 'raster', source: this.src, paint: { 'raster-opacity': this.fondo, 'raster-fade-duration': 0 } }, abajo);
    m.addLayer({ id: `${this.src}-l0`, type: 'line', source: FL, filter: de('l'), paint: { 'line-color': halo, 'line-width': 3, 'line-opacity': 0.4 } }, abajo);
    m.addLayer({ id: `${this.src}-l`, type: 'line', source: FL, filter: de('l'), paint: { 'line-color': tinta, 'line-width': 1.5, 'line-opacity': 0.85 } }, abajo);
    m.addLayer({ id: `${this.src}-lt`, type: 'symbol', source: FL, filter: de('l'), layout: { 'symbol-placement': 'line', 'symbol-spacing': 300, 'text-field': ['to-string', ['get', 'h']], 'text-font': ['Noto Sans Bold'], 'text-size': 11 }, paint: { 'text-color': tinta, 'text-halo-color': halo, 'text-halo-width': 1.6 } });
    m.addLayer({ id: `${this.src}-fl`, type: 'symbol', source: FL, filter: de('f'), layout: { 'icon-image': ['concat', 'nb-fl-', ['get', 'k']], 'icon-rotate': ['get', 'r'], 'icon-rotation-alignment': 'map', 'icon-size': ['get', 's'], 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-opacity': ['case', ['==', ['get', 'k'], 'sat'], 1, 0.75] } });
    if (this.src === 'nb-jet') {
      const linea = osc ? '#ffffff' : '#4c1d95'; // en claro, distinto de las isobaras
      if (!m.hasImage('nb-jet-p')) m.addImage('nb-jet-p', punta(linea, halo), { pixelRatio: 2 });
      const grosor = (mas: number): ExpressionSpecification => ['interpolate', ['linear'], ['get', 's'], 120, 0.9 + mas, 180, 1.9 + mas, 260, 3.4 + mas], sin = { 'line-join': 'round', 'line-cap': 'round' } as const;
      m.addLayer({ id: 'nb-jet-c0', type: 'line', source: FL, filter: de('c'), layout: sin, paint: { 'line-color': halo, 'line-width': grosor(2.2), 'line-opacity': 0.3 } }, abajo);
      m.addLayer({ id: 'nb-jet-c', type: 'line', source: FL, filter: de('c'), layout: sin, paint: { 'line-color': linea, 'line-width': grosor(0) } }, abajo);
      m.addLayer({ id: 'nb-jet-cp', type: 'symbol', source: FL, filter: de('cp'), layout: { 'icon-image': 'nb-jet-p', 'icon-rotate': ['get', 'r'], 'icon-rotation-alignment': 'map', 'icon-size': ['interpolate', ['linear'], ['get', 's'], 120, 0.6, 260, 1.05], 'icon-allow-overlap': true, 'icon-ignore-placement': true } }, abajo);
      m.addLayer({ id: 'nb-jet-n', type: 'symbol', source: FL, filter: de('n'), layout: { 'text-field': ['concat', ['to-string', ['get', 'v']], ' km/h'], 'text-font': ['Noto Sans Bold'], 'text-size': 15, 'text-padding': 4 }, paint: { 'text-color': tinta, 'text-halo-color': halo, 'text-halo-width': 2.4 } });
    }
    m.addLayer({ id: `${this.src}-p`, type: 'symbol', source: FL, filter: de('p'), layout: { 'text-field': ['concat', '•\n', ['get', 't']], 'text-font': ['Noto Sans Bold'], 'text-size': 14, 'text-max-width': 24, 'text-anchor': 'top', 'text-offset': [0, -0.75], 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': tinta, 'text-halo-color': halo, 'text-halo-width': 2.4 } });
  }

  /** `nubes`: hay nubes debajo, y el color las deja ver. */
  show(campo: CampoId | null, t: number | null, nubes: boolean, soloLineas = false) {
    if (campo !== this.campo) this.punto = null;
    this.campo = campo;
    this.t = t;
    if (this.map.getLayer(this.src)) this.map.setPaintProperty(this.src, 'raster-opacity', (this.fondo = soloLineas ? 0 : nubes ? 0.6 : 0.8));
    else this.fondo = soloLineas ? 0 : nubes ? 0.6 : 0.8;
    this.pintar();
  }

  private pasos(t: number): [number, number, number] {
    const a = Math.floor(t / PASO_MS) * PASO_MS;
    return [a, a + PASO_MS, (t - a) / PASO_MS];
  }
  private clave = (t: number) => `${this.run()}|${this.campo}|${t}`;
  private async pedir(t: number) {
    const k = this.clave(t), c = this.campo;
    if (!c || !this.run() || this.mapas.has(k) || this.pidiendo.has(k)) return;
    this.pidiendo.add(k);
    try {
      const r = await fetch(`/api/sinoptica/mapa?q=${c}&t=${t}&r=${encodeURIComponent(this.run()!)}`);
      if (!r.ok && r.status !== 404) throw new Error(String(r.status));
      this.mapas.set(k, r.ok ? decodificar(await r.arrayBuffer(), CAMPOS[c].partes) : null);
      while (this.mapas.size > 60) this.mapas.delete(this.mapas.keys().next().value!);
      this.error = false;
      this.pintar();
      this.onUpdate();
    } catch {
      this.error = true;
      this.onUpdate();
    } finally {
      this.pidiendo.delete(k);
    }
  }
  /** Los vientos medidos de esa hora. Los recientes se vuelven a pedir: van saliendo de a poco. */
  private async pedirVientos(h: number) {
    const ya = this.vientos.get(h), k = `v${h}`;
    if (h > Date.now() + HORA_MS || this.pidiendo.has(k) || (ya && (h < Date.now() - 3 * HORA_MS || Date.now() - ya.pedido < 5 * 60_000))) return;
    this.pidiendo.add(k);
    try {
      const r = await fetch(`/api/sinoptica/vientos?t=${h}`);
      if (!r.ok) return;
      this.vientos.set(h, { ...((await r.json()) as VientosResponse), pedido: Date.now() });
      this.flechas();
      this.onUpdate();
    } catch {
      /* mala señal: quedan las del modelo */
    } finally {
      this.pidiendo.delete(k);
    }
  }

  precargar(ts: number[]) {
    if (!this.campo) return;
    for (const t of ts) {
      for (const p of this.pasos(t).slice(0, 2)) void this.pedir(p);
      if (CAMPOS[this.campo].hPa) void this.pedirVientos(this.hora(t));
    }
  }
  listo(t: number | null): boolean {
    if (!this.campo || !this.run()) return true;
    const [a, b, f] = this.pasos(t ?? Date.now());
    return this.mapas.has(this.clave(a)) && (!f || this.mapas.has(this.clave(b)));
  }
  private hora = (t: number) => Math.round(t / HORA_MS) * HORA_MS;

  /** El viento medido que corresponde a lo que se ve (null: ese mapa no lleva, o no hay de esa hora). */
  get medidos(): { t: number; v: VientoMedido[] } | null {
    const n = this.campo && CAMPOS[this.campo].hPa, h = this.hora(this.t ?? Date.now()), x = this.vientos.get(h);
    return n && x?.t ? { t: x.t, v: x.v.filter((v) => v[4] > n[1] && v[4] <= n[2]) } : null;
  }

  private pintar() {
    const c = this.campo, m = this.map;
    if (!c) {
      if (this.hecho && m.getLayer(this.src)) {
        this.lienzo.getContext('2d')!.clearRect(0, 0, W, H);
        this.subir();
        (m.getSource(this.src + '-f') as GeoJSONSource).setData({ type: 'FeatureCollection', features: [] });
      }
      this.hecho = '';
      this.ahora = null;
      return;
    }
    const t = this.t ?? Date.now(), [a, b, f] = this.pasos(t);
    void this.pedir(a);
    if (f) void this.pedir(b);
    if (CAMPOS[c].hPa) void this.pedirVientos(this.hora(t));
    const x = this.mapas.get(this.clave(a)), y = this.mapas.get(this.clave(b));
    // Mientras llega queda lo de antes, salvo que sea de otro mapa.
    if (!x && !y) return;
    const id = `${this.clave(a)}|${Math.round(f * 18)}|${!!x}${!!y}`;
    if (id === this.hecho) return;
    this.hecho = id;
    // Entre dos pasos del modelo se pasa de a poco de uno al otro.
    const mapa: Mapa = !y || !x ? (x ?? y)! : Object.fromEntries(CAMPOS[c].partes.map((p) => [p, x[p]!.map((v, i) => v + (y[p]![i] - v) * f)]));
    this.ahora = { ...valores(c, mapa), m: mapa };
    this.poner();
    this.colorear(c, this.ahora.v);
    this.subir();
    this.flechas();
  }

  private subir() {
    const s = this.map.getSource(this.src) as CanvasSource | undefined;
    s?.play();
    s?.pause();
  }

  private colorear(c: CampoId, v: Float32Array) {
    const e = CAMPOS[c].escala, lo = e[0][0], hi = e[e.length - 1][0], pal = new Uint8ClampedArray(COLORES * 4);
    for (let i = 0; i < COLORES; i++) pal.set(colorCampo(e, lo + ((hi - lo) * i) / (COLORES - 1)), i * 4);
    const px = new Uint32Array(pal.buffer), g = this.lienzo.getContext('2d')!, im = g.createImageData(W, H), out = new Uint32Array(im.data.buffer);
    const k = (COLORES - 1) / (hi - lo), arriba = merc(NO), alto = arriba - merc(S);
    for (let y = 0; y < H; y++) {
      const lat = (Math.atan(Math.sinh(arriba - ((y + 0.5) / H) * alto)) * 180) / Math.PI, fj = (NO - lat) / PASO, j = Math.min(NJ - 2, Math.floor(fj)), dy = fj - j;
      for (let x = 0; x < W; x++) {
        const fi = ((x + 0.5) / W) * (NI - 1), i = Math.min(NI - 2, Math.floor(fi)), dx = fi - i, q = j * NI + i;
        const z = (v[q] * (1 - dx) + v[q + 1] * dx) * (1 - dy) + (v[q + NI] * (1 - dx) + v[q + NI + 1] * dx) * dy;
        // NaN (el nivel queda bajo tierra): sin pintar.
        if (z === z) out[y * W + x] = px[Math.max(0, Math.min(COLORES - 1, Math.round((z - lo) * k)))];
      }
    }
    g.putImageData(im, 0, 0);
  }

  /** Flechas, líneas y el punto tocado, solo de lo que está en pantalla. */
  private flechas() {
    const s = this.map.getSource(this.src + '-f') as GeoJSONSource | undefined, a = this.ahora, c = this.campo;
    if (!s || !a || !c) return;
    const fs: unknown[] = [], f = (type: string, coordinates: unknown, properties: object) => fs.push({ type: 'Feature', properties, geometry: { type, coordinates } });
    if (c === 'chorro') {
      const x = corriente(a.v, a.u!, a.w!, separacionLineas(this.map.getZoom()), 120);
      for (const l of x.tramos) f('LineString', l.p, { q: 'c', s: l.s });
      for (const l of x.puntas) f('Point', l.p, { q: 'cp', r: l.r, s: l.s });
      for (const l of x.nucleos) f('Point', l.p, { q: 'n', v: l.kmh });
    } else if (a.u) {
      const n = cadaCuanto(this.map.getZoom()), lado = n * PASO, b = this.map.getBounds(), con = new Set<string>();
      const ve = (lon: number, lat: number) => lon > b.getWest() - 1 && lon < b.getEast() + 1 && lat > b.getSouth() - 1 && lat < b.getNorth() + 1;
      const tam = (kmh: number) => 0.62 + 0.38 * Math.min(1, kmh / CAMPOS[c].escala.at(-1)![0]);
      const mejor = new Map<string, VientoMedido>(), centro = CAMPOS[c].hPa?.[0] ?? 0;
      for (const v of this.medidos?.v ?? []) {
        if (!ve(v[0], v[1])) continue;
        const k = `${Math.round((v[0] - O) / lado)},${Math.round((NO - v[1]) / lado)}`, y = mejor.get(k);
        if (!y || Math.abs(v[4] - centro) < Math.abs(y[4] - centro)) mejor.set(k, v);
      }
      for (const [k, v] of mejor) {
        con.add(k);
        f('Point', [v[0], v[1]], { q: 'f', k: 'sat', r: (v[3] + 180) % 360, s: tam(v[2] * KMH) + 0.08 });
      }
      for (let j = 0; j < NJ; j += n) for (let i = 0; i < NI; i += n) {
        const q = j * NI + i, lon = lonDe(i), lat = latDe(j);
        if (con.has(`${i / n},${j / n}`) || !ve(lon, lat) || !Number.isFinite(a.v[q])) continue;
        f('Point', [lon, lat], { q: 'f', k: 'modelo', r: (desde(a.u[q], a.w![q]) + 180) % 360, s: tam(a.v[q]) });
      }
    }
    if (a.m.gh500) {
      let lo = Infinity, hi = -Infinity;
      for (const x of a.m.gh500) (lo = Math.min(lo, x)), (hi = Math.max(hi, x));
      for (let h = Math.ceil(lo / 60) * 60; h <= hi; h += 60) for (const l of lineas(a.m.gh500, h)) if (l.length > 14) f('LineString', l.map(([x, y]) => [O + x * PASO, NO - y * PASO]), { q: 'l', h });
    }
    const p = this.punto, l = p && this.leer(p[0], p[1]);
    if (p && l) f('Point', p, { q: 'p', t: l.medido ? `${l.texto}\nsatélite: ${l.medido.kmh} km/h` : l.texto });
    s.setData({ type: 'FeatureCollection', features: fs } as never);
  }

  /** El valor en un lugar, a la hora que se mira. */
  leer(lon: number, lat: number): Lectura | null {
    const a = this.ahora, c = this.campo;
    if (!a || !c || lon < O || lon > E || lat < S || lat > NO) return null;
    const x = (lon - O) / PASO, y = (NO - lat) / PASO, v = en(a.v, x, y);
    if (!Number.isFinite(v)) return { texto: 'montaña: ese nivel queda bajo tierra' };
    const info = CAMPOS[c], n = info.unidad === 'J/kg' ? Math.round(v / 50) * 50 : Math.round(v);
    if (!esViento(c)) return { texto: `${n.toLocaleString('es-AR')} ${info.unidad}` };
    const cerca = (this.medidos?.v ?? []).map((m) => ({ m, km: Math.hypot((m[0] - lon) * Math.cos((lat * Math.PI) / 180), m[1] - lat) * 111 })).sort((p, q) => p.km - q.km)[0];
    return {
      texto: `${n} km/h del ${rumbo(desde(en(a.u!, x, y), en(a.w!, x, y)))}`,
      ...(cerca && cerca.km <= 60 ? { medido: { kmh: Math.round(cerca.m[2] * KMH), dir: cerca.m[3], km: Math.round(cerca.km) } } : {}),
    };
  }

  /** Tocar el mapa: escribe el valor ahí. */
  tap(lon: number, lat: number): boolean {
    if (!this.campo || !this.ahora) return false;
    this.punto = [lon, lat];
    this.flechas();
    return true;
  }
}
