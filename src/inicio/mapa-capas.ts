/** Un mapa chico de la región con botones para elegir qué ver, su leyenda y la fuente. Lo usan Climatología, Incendios y Agro. */
import { REGION, type Foco, type Grilla } from '../../shared/mapas-clima.ts';
import type { Humo } from '../../shared/campo.ts';
import { mercator, pintar, type Escala } from './mapas-clima-texto.ts';
import { FondoRiesgo } from './riesgo-mapa.ts';

const VISTA: [number, number, number, number] = [-76.5, -56.2, -40, -17], TOPE: [number, number, number, number] = [-79.9, -57.9, -34.1, -14.1];
const W = 736, H = 920;
export interface Lugar { lat: number; lon: number }
export interface Capa {
  id: string;
  n: string;
  que: string;
  fte: string;
  /** Una segunda fila de botones (el día, la estación del año). */
  sub?: [string, string][];
  /** Qué se pinta. `id` cambia si cambia el dibujo. */
  pinta?: { id: string; x: Int16Array; g: Grilla; e: Escala };
  focos?: Foco[];
  humo?: Pick<Humo, 'x'>[];
  seguidos?: { lon: number; lat: number; c: string; r: number }[];
  ley?: string;
}
/** Igual para cualquier escala de colores por tramos. */
export const leyenda = (e: Escala) => `<div class="mc-ley"><p>${e.colores.map((q) => `<i style="background:${q}"></i>`).join('')}</p><p>${e.ley.map((t) => `<span>${t}</span>`).join('')}</p></div>`;
const boton = (z: number, n: string, d: string) => `<button type="button" data-kz="${z}" aria-label="${n}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="${d}"/></svg></button>`;

export class MapaCapas {
  private host: HTMLElement;
  private capas: (sub: string) => Capa[];
  private alTocar: (l: Lugar, kmDedo: number, capa: string) => void;
  private id = '';
  private sub = '';
  private fondo: FondoRiesgo | null = null;
  private sinMapa = false;
  /** Hasta dónde llegan los datos: el mapa no deja ir más allá. */
  private este: number;
  private listas = new Map<string, HTMLCanvasElement>();

  /** `capas` recibe el botón elegido de la segunda fila. */
  constructor(host: HTMLElement, capas: (sub: string) => Capa[], alTocar: (l: Lugar, kmDedo: number, capa: string) => void, este = TOPE[2]) {
    this.este = este;
    this.host = host;
    this.capas = capas;
    this.alTocar = alTocar;
    host.innerHTML = `<div class="mc-ca" role="group" aria-label="Qué ver en el mapa"></div><div class="mc-di" role="group" aria-label="Cuál"></div><p class="ini-sub" data-k="que"></p>
    <div class="mr-caja"><div class="mr-map" role="img" aria-label="Mapa de la región. Lo de cada lugar está escrito aparte."></div><span class="mr-osm"><a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>, datos de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></span><div class="mr-bot">${boton(1, 'Acercar', 'M12 5v14M5 12h14')}${boton(-1, 'Alejar', 'M5 12h14')}</div></div>
    <div data-k="ley"></div><p class="ini-fte" data-k="fte"></p>`;
    host.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('button');
      if (t?.dataset.kz) return void this.fondo?.map.easeTo({ zoom: this.fondo.map.getZoom() + Number(t.dataset.kz), duration: 280 });
      if (t?.dataset.kc) { this.id = t.dataset.kc; this.sub = ''; }
      else if (t?.dataset.ks) this.sub = t.dataset.ks;
      else return;
      this.ver();
    });
  }
  /** Al irse se suelta: en un celular viejo, cada mapa abierto pesa. */
  soltar() {
    this.fondo?.map.remove();
    this.fondo = null;
  }
  marcas(yo: Lugar | null, toque: Lugar | null) {
    this.fondo?.marcas([...(yo ? [{ q: 'yo' as const, lon: yo.lon, lat: yo.lat }] : []), ...(toque ? [{ q: 'punto' as const, lon: toque.lon, lat: toque.lat }] : [])]);
  }
  ver() {
    const cs = this.capas(this.sub), c = cs.find((q) => q.id === this.id) ?? cs[0], q = (k: string) => this.host.querySelector<HTMLElement>(`[data-k="${k}"]`)!;
    if (!c) return;
    this.host.querySelector('.mc-ca')!.innerHTML = cs.map((k) => `<button type="button" data-kc="${k.id}" aria-pressed="${k === c}">${k.n}</button>`).join('');
    const di = this.host.querySelector<HTMLElement>('.mc-di')!, elegido = this.sub || c.sub?.[0]?.[0];
    di.hidden = !c.sub;
    di.innerHTML = (c.sub ?? []).map(([k, n]) => `<button type="button" data-ks="${k}" aria-pressed="${k === elegido}">${n}</button>`).join('');
    q('que').textContent = c.que;
    q('ley').innerHTML = c.ley ?? (c.pinta ? leyenda(c.pinta.e) : '');
    q('fte').textContent = c.fte;
    this.actual = c.id;
    this.mapa(c);
  }
  /** Qué capa se está viendo. */
  actual = '';
  /** Lleva el mapa a un lugar; sin lugar, a toda la región. */
  ir(l: Lugar | null, z = 7.5) {
    const m = this.fondo?.map;
    if (l) m?.easeTo({ center: [l.lon, l.lat], zoom: z, duration: 700 });
    else m?.fitBounds([VISTA[0], VISTA[1], Math.min(VISTA[2], this.este), VISTA[3]], { duration: 700 });
  }
  private mapa(c: Capa) {
    if (this.sinMapa) return;
    if (!this.fondo) {
      const el = this.host.querySelector<HTMLElement>('.mr-map')!;
      try {
        this.fondo = new FondoRiesgo(el, [VISTA[0], VISTA[1], Math.min(VISTA[2], this.este), VISTA[3]], 0, undefined, [TOPE[0], TOPE[1], this.este, TOPE[3]]);
      } catch {
        this.sinMapa = true;
        el.innerHTML = '<p>Este navegador no puede mostrar el mapa. Los datos de tu zona están escritos.</p>';
        return;
      }
      // Lo que tapa la yema del dedo (24 px), en km a este zoom.
      this.fondo.map.on('click', (e) => this.alTocar({ lat: e.lngLat.lat, lon: e.lngLat.lng }, (24 * 78271.5 * Math.cos((e.lngLat.lat * Math.PI) / 180)) / 2 ** this.fondo!.map.getZoom() / 1000, this.actual));
    }
    const g = c.pinta?.g ?? REGION;
    this.fondo.focos(c.focos ?? null);
    this.fondo.seguidos(c.seguidos ?? null);
    this.fondo.humo(c.humo ?? null);
    this.fondo.mancha(c.pinta ? this.lienzo(c.pinta) : null, [g.oeste, g.norte - g.nj * g.paso, g.oeste + g.ni * g.paso, g.norte], false);
  }
  private lienzo(p: NonNullable<Capa['pinta']>): HTMLCanvasElement {
    let cv = this.listas.get(p.id);
    if (!cv) {
      cv = document.createElement('canvas');
      cv.width = W;
      cv.height = H;
      cv.getContext('2d')!.putImageData(new ImageData(pintar(p.x, p.g, p.e, W, H, mercator(p.g, W, H)), W, H), 0, 0);
      this.listas.set(p.id, cv);
    }
    return cv;
  }
}
