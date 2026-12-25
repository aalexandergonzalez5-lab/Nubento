/** Pestaña «Climatología», botón «Satélite y lluvia»: un mapa por vez, y abajo todo lo que se sabe de tu zona o de donde toques. */
import { DIAS_LLUVIA, REGION, REGION_LLUVIA, type DiasLluvia, type MapasClima } from '../../shared/mapas-clima.ts';
import { CAPAS, abrir, enLugar, fechaCapa, mercator, pintar, type Abiertos, type CapaMapa } from './mapas-clima-texto.ts';
import { FondoRiesgo } from './riesgo-mapa.ts';

const VISTA: [number, number, number, number] = [-76.5, -56.2, -40, -17], TOPE: [number, number, number, number] = [-79.9, -57.9, -34.1, -14.1];
const W = 736, H = 920;
export interface Lugar { lat: number; lon: number }

export class MapasSatelite {
  private host: HTMLElement;
  private lugar: () => Lugar | null;
  private capa: CapaMapa = 'campo';
  private dias: DiasLluvia = 30;
  private d: MapasClima | null = null;
  private a: Abiertos | null = null;
  private fondo: FondoRiesgo | null = null;
  private sinMapa = false;
  private toque: Lugar | null = null;
  private listas = new Map<string, HTMLCanvasElement>();

  constructor(host: HTMLElement, lugar: () => Lugar | null) {
    this.host = host;
    this.lugar = lugar;
    const b = (z: number, n: string, d: string) => `<button type="button" data-mz="${z}" aria-label="${n}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg></button>`;
    host.innerHTML = `<h2>Cómo está la región</h2><div class="mc-ca" role="group" aria-label="Qué ver en el mapa"></div><div class="mc-di" role="group" aria-label="De cuántos días"></div><p class="ini-sub" data-m="que"></p>
    <div class="mr-caja"><div class="mr-map" role="img" aria-label="Mapa de la región. Lo de cada lugar está escrito abajo."></div><span class="mr-osm"><a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>, datos de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></span><div class="mr-bot">${b(1, 'Acercar', 'M12 5v14M5 12h14')}${b(-1, 'Alejar', 'M5 12h14')}</div></div>
    <div data-m="ley"></div><section class="nn-c" data-m="zona" aria-live="polite"></section><p class="ini-fte" data-m="fte"></p>`;
    host.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('button');
      if (!t) return;
      if (t.dataset.mz) return void this.fondo?.map.easeTo({ zoom: this.fondo.map.getZoom() + Number(t.dataset.mz), duration: 280 });
      if (t.dataset.mt !== undefined) this.toque = null;
      else if (t.dataset.mc) this.capa = t.dataset.mc as CapaMapa;
      else if (t.dataset.md) this.dias = Number(t.dataset.md) as DiasLluvia;
      else return;
      this.ver();
    });
  }
  private q = (k: string) => this.host.querySelector<HTMLElement>(`[data-m="${k}"]`)!;
  datos(d: MapasClima) {
    this.d = d;
    this.a = abrir(d);
    this.listas.clear();
  }
  /** `d` todavía no está: por qué. */
  espera(texto: string) { if (!this.d) this.q('que').textContent = texto; }
  /** Al irse a otro botón se suelta: en un celular viejo, cada mapa abierto pesa. */
  soltar() {
    this.fondo?.map.remove();
    this.fondo = null;
  }
  ver(): void {
    const { d, a, capa: c } = this;
    if (!d || !a) return;
    const hay = (Object.keys(CAPAS) as CapaMapa[]).filter((k) => d[k]);
    if (!hay.includes(c)) { if (!hay.length) return this.q('que').replaceChildren('No se pudieron cargar los mapas. Probá en un rato.'); this.capa = hay[0]; return this.ver(); }
    const k = CAPAS[c], e = k.escala;
    this.host.querySelector('.mc-ca')!.innerHTML = hay.map((q) => `<button type="button" data-mc="${q}" aria-pressed="${q === c}">${CAPAS[q].n}</button>`).join('');
    const di = this.host.querySelector<HTMLElement>('.mc-di')!;
    di.hidden = c !== 'lluvia';
    di.innerHTML = DIAS_LLUVIA.map((n) => `<button type="button" data-md="${n}" aria-pressed="${n === this.dias}">${n === 365 ? 'Un año' : `${n} días`}</button>`).join('');
    this.q('que').textContent = k.que;
    this.q('ley').innerHTML = e
      ? `<div class="mc-ley"><p>${e.colores.map((q) => `<i style="background:${q}"></i>`).join('')}</p><p>${c === 'mar' ? e.ley.filter(Boolean).map((t) => `<span>${t}</span>`).join('') : e.ley.map((t) => `<span>${t}</span>`).join('')}</p></div>`
      : '<div class="mc-fl"><span><i></i>Pocos</span><span><i class="g"></i>Muchos juntos</span></div>';
    this.q('fte').textContent = `${fechaCapa(d, c)}. Fuente: ${k.fte}.${c === 'suelo' || c === 'plantas' ? ` Comparado con ${d[c]!.anos} años.` : ''}`;
    this.mapa();
    this.zona();
  }
  private zona() {
    const l = this.lugar(), p = this.toque ?? l, el = this.q('zona');
    this.fondo?.marcas([...(l ? [{ q: 'yo' as const, lon: l.lon, lat: l.lat }] : []), ...(this.toque ? [{ q: 'punto' as const, lon: this.toque.lon, lat: this.toque.lat }] : [])]);
    if (!p || !this.a) { el.innerHTML = '<p>Tocá el mapa para ver los datos de ese lugar.</p>'; return; }
    const { filas, nota } = enLugar(this.a, p.lon, p.lat);
    el.innerHTML = `<h3>${this.toque ? 'Donde tocaste' : 'En tu zona'}${this.toque && l ? '<button type="button" data-mt>Volver a mi zona</button>' : ''}</h3>${filas.length ? `<ul class="mc-fi">${filas.map(([, t, x, col]) => `<li><b>${t}</b><span>${col ? `<i style="background:${col}"></i>` : ''}${x}</span></li>`).join('')}</ul>` : '<p>No hay datos de ese lugar.</p>'}${nota ? `<p class="mc-no">${nota}</p>` : ''}${this.toque ? '' : '<p class="muted small">Tocá el mapa para ver cualquier otro lugar.</p>'}`;
  }
  private mapa() {
    if (this.sinMapa) return;
    if (!this.fondo) {
      const el = this.host.querySelector<HTMLElement>('.mr-map')!;
      try {
        this.fondo = new FondoRiesgo(el, VISTA, 0, undefined, TOPE);
      } catch {
        this.sinMapa = true;
        el.innerHTML = '<p>Este navegador no puede mostrar el mapa. Los datos de tu zona están abajo.</p>';
        return;
      }
      this.fondo.map.on('click', (e) => { this.toque = { lat: e.lngLat.lat, lon: e.lngLat.lng }; this.zona(); });
    }
    const c = this.capa, f = this.fondo;
    f.focos(c === 'fuegos' ? this.a!.fuegos : null);
    f.mancha(c === 'fuegos' ? null : this.lienzo(c), [REGION.oeste, REGION.norte - REGION.nj * REGION.paso, REGION.oeste + REGION.ni * REGION.paso, REGION.norte], !!CAPAS[c].sobreAgua);
  }
  private lienzo(c: Exclude<CapaMapa, 'fuegos'>): HTMLCanvasElement {
    const k = c === 'lluvia' ? `${c}${this.dias}` : c;
    let cv = this.listas.get(k);
    if (!cv) {
      const g = c === 'lluvia' ? REGION_LLUVIA : REGION, x = c === 'lluvia' ? this.a!.pct![this.dias] : this.a![c]!;
      cv = document.createElement('canvas');
      cv.width = W;
      cv.height = H;
      cv.getContext('2d')!.putImageData(new ImageData(pintar(x, g, CAPAS[c].escala!, W, H, mercator(g, W, H)), W, H), 0, 0);
      this.listas.set(k, cv);
    }
    return cv;
  }
}
