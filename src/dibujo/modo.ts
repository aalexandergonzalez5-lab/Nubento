/**
 * Modo análisis: dibujar sobre el mapa con lápiz, flechas, polígonos, frentes y texto.
 *
 * Lo dibujado queda pegado al mapa (se guarda en grados), como una capa más: se mueve y se agranda con él, está en todos los
 * paneles de la pantalla dividida y sale en las fotos y animaciones que se guardan. Mientras se traza, la línea va en un SVG
 * encima, para que siga al dedo sin esperas. Con una herramienta puesta, un dedo dibuja y dos mueven el mapa.
 */
import type { GeoJSONSource, Map as MlMap, PointLike } from 'maplibre-gl';
import { simbolo } from '../capas/sinoptica-layer.ts';
import { esc } from '../ui/panel.ts';
import { LAPIZ } from './icono.ts';
import { aGeo, borrar, FRENTES, leer, simplificar, suavizar, type Medida, type Punto, type Tipo, type Trazo } from './logica.ts';
import { adentro, desde, KM_S, km, medida, pasoDe, TRUENO_MAX_S } from './medir.ts';

type Herramienta = 'mano' | 'goma' | Tipo;
type XY = [number, number];
const SRC = 'nb-dib', CAPAS = ['nb-dib-relleno', 'nb-dib-borde', 'nb-dib-linea', 'nb-dib-frio', 'nb-dib-caliente', 'nb-dib-punta', 'nb-dib-texto', 'nb-dib-guion', 'nb-dib-marca', 'nb-dib-dato'];
const COLORES: [string, string][] = [['#facc15', 'Amarillo'], ['#ef4444', 'Rojo'], ['#ffffff', 'Blanco'], ['#22d3ee', 'Celeste'], ['#22c55e', 'Verde'], ['#111827', 'Negro']];
const GROSOR = [3, 5, 8];
const GOMA_PX = 15, MAX = 400, LS = 'nb.dibujo';
const oscuro = (c: string) => parseInt(c.slice(1, 3), 16) * 0.3 + parseInt(c.slice(3, 5), 16) * 0.59 + parseInt(c.slice(5), 16) * 0.11 < 70;
const borde = (c: string) => (oscuro(c) ? '#ffffff' : '#0f172a');

const ico = (d: string) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
type Item = [Herramienta, string, string, string];
const HERRAMIENTAS: Item[] = [
  ['mano', 'Mover', ico('<path d="M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>'), 'Mové el mapa y tocá las tormentas para ver sus datos.'],
  ['lapiz', 'Lápiz', LAPIZ, 'Dibujá con un dedo. Con dos, movés el mapa.'],
  ['goma', 'Goma', ico('<path d="m8 20-4.3-4.3a1.6 1.6 0 0 1 0-2.3l9.7-9.7a1.6 1.6 0 0 1 2.3 0l4.6 4.6a1.6 1.6 0 0 1 0 2.3L11.6 20H8ZM8.5 8.6l6.9 6.9M11.6 20H20"/>'), 'Pasala por arriba. Del lápiz borra solo la parte que tocás.'],
  ['flecha', 'Flecha', ico('<path d="M5 19 19 5M10 5h9v9"/>'), 'Arrastrá desde la cola hasta la punta.'],
  ['poligono', 'Polígono', ico('<path d="M12 3.5 20.5 10 17 20H7L3.5 10 12 3.5Z"/>'), 'Tocá cada esquina y después «Cerrar», o rodeá la zona sin soltar.'],
  ['circulo', 'Círculo', ico('<circle cx="12" cy="12" r="8.2"/>'), 'Arrastrá desde el centro hacia afuera.'],
  ['texto', 'Texto', ico('<path d="M5 7V5h14v2M12 5v14M9 19h6"/>'), 'Tocá el lugar y escribí.'],
  ['frio', 'F. frío', ico('<path d="M3 16h18"/><path d="m5 16 3-6 3 6M13 16l3-6 3 6" fill="currentColor"/>').replace('<svg', `<svg style="color:${FRENTES.frio}"`), 'Dibujá la línea del frente. Si los picos quedan al revés, «Dar vuelta».'],
  ['caliente', 'F. cálido', ico('<path d="M3 15h18"/><path d="M5 15a3 3 0 0 1 6 0ZM13 15a3 3 0 0 1 6 0Z" fill="currentColor"/>').replace('<svg', `<svg style="color:${FRENTES.caliente}"`), 'Dibujá la línea del frente. Si queda al revés, «Dar vuelta».'],
];
const MEDIR: Item[] = [
  HERRAMIENTAS[0]!,
  ['regla', 'Distancia', ico('<path d="m3.5 15.5 12-12 5 5-12 12-5-5ZM7 12l2 2M10 9l2.5 2.5M13 6l2 2"/>'), 'Arrastrá de un punto a otro, o tocá varios para sumar tramos.'],
  ['area', 'Área', ico('<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><path d="M8 8h8v8H8z" fill="currentColor" fill-opacity=".35"/>'), 'Rodeá la zona sin soltar, o tocá cada esquina.'],
  ['radio', 'Radio', ico('<circle cx="12" cy="12" r="8.5"/><path d="M12 12h8.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>'), 'Arrastrá desde el centro: te dice cuántos km hay al borde.'],
  ['anillos', 'Anillos', ico('<circle cx="12" cy="12" r="2.2"/><circle cx="12" cy="12" r="5.6"/><circle cx="12" cy="12" r="9"/>'), 'Tocá un lugar y ves qué queda cerca y qué queda lejos.'],
  ['veloc', 'Velocidad', ico('<path d="M4.5 17a8.5 8.5 0 1 1 15 0M12 14l4-5"/><circle cx="12" cy="14" r="1.3" fill="currentColor"/>'), 'Tocá una tormenta. Después cambiá la hora en la barra y tocala otra vez.'],
  ['llega', 'Llegada', ico('<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>'), '¿Cuándo llega? Arrastrá desde la tormenta hasta el lugar.'],
  ['trueno', 'Trueno', ico('<path d="M13 3 6 13h5l-1 8 8-11h-5.5L13 3Z"/>'), 'Tocá apenas veas un rayo y de nuevo al oír el trueno: sabés a qué distancia cayó.'],
  HERRAMIENTAS[2]!,
];
const TODAS = [...HERRAMIENTAS, ...MEDIR];
/** Lo que se marca tocando de a un punto. */
const DE_A_PUNTOS = new Set<Herramienta>(['poligono', 'area', 'regla', 'veloc']);
/** Lo que se sabe afuera del dibujo: la hora de la imagen, los rayos de una zona y dónde está la persona. */
export interface Afuera {
  hora(): number | null;
  rayos(dentro: (lon: number, lat: number) => boolean): { n: number; min: number } | null;
  yo(): { lon: number; lat: number } | null;
}

/** La punta de la flecha, con borde para que se vea sobre cualquier color. */
function punta(c: string): ImageData {
  const l = document.createElement('canvas');
  l.width = l.height = 64;
  const g = l.getContext('2d')!;
  g.beginPath();
  for (const [x, y] of [[32, 6], [54, 52], [32, 42], [10, 52]] as const) g.lineTo(x, y);
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = 7;
  g.strokeStyle = borde(c);
  g.stroke();
  g.fillStyle = c;
  g.fill();
  return l.getContext('2d')!.getImageData(0, 0, 64, 64);
}

export class ModoAnalisis {
  private mapas = new Map<MlMap, AbortController>();
  private trazos = leer(sessionStorage.getItem(LS));
  private atras: Trazo[][] = [];
  private adelante: Trazo[][] = [];
  private her: Herramienta = 'lapiz';
  private color = COLORES[0]![0];
  private g = 1;
  private el = document.createElement('section');
  private cab = document.createElement('header');
  private caja = document.createElement('form');
  private svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  private limpiarSvg: number | undefined;
  /** Lo que se está trazando, en píxeles del mapa `en`. */
  private vivo: { en: MlMap; ps: XY[]; antes: Trazo[] } | null = null;
  /** Las esquinas ya puestas del polígono. */
  private esquinas: { en: MlMap; ps: Punto[] } | null = null;
  private dedos = new Set<number>();
  private lugarTexto: Punto | null = null;
  /** La hora de la imagen en la primera marca de «Velocidad». */
  private hora1 = 0;
  private kmh = 40;
  /** Cuándo se vio el rayo, y el segundero. */
  private rayo: { t: number; reloj: number } | null = null;
  private nota = '';
  private afuera: Afuera;
  private cambio: () => void;
  activo = false;

  constructor(afuera: Afuera, cambio: () => void) {
    this.afuera = afuera;
    this.cambio = cambio;
    this.el.className = 'dib';
    this.el.setAttribute('aria-label', 'Herramientas de análisis');
    this.el.hidden = this.cab.hidden = this.caja.hidden = true;
    this.cab.className = 'dib-cab';
    this.cab.innerHTML = '<b>nubento.online</b><button type="button" data-d="listo">Listo</button>';
    this.caja.className = 'dib-texto';
    this.caja.innerHTML = '<input type="text" maxlength="40" aria-label="Texto para el mapa" placeholder="Escribí acá" autocomplete="off" enterkeyhint="done"><button type="submit">Poner</button><button type="button" data-d="notexto" aria-label="Cancelar">×</button>';
    this.svg.classList.add('dib-svg');
    const caja = (id: string, n: string, xs: Item[]) => `<div class="dib-h" data-p="${id}" role="toolbar" aria-label="${n}">${xs.map(([k, t, i]) => `<button type="button" data-h="${k}">${i}<span>${t}</span></button>`).join('')}</div>`;
    this.el.innerHTML = `<div class="dib-ps" role="group" aria-label="Qué hacer"><button type="button" data-parte="dibujar">Dibujar</button><button type="button" data-parte="medir">Medir</button></div><p class="dib-ay" aria-live="polite"></p>
      ${caja('dibujar', 'Dibujar', HERRAMIENTAS)}${caja('medir', 'Medir', MEDIR)}
      <div class="dib-c"><div class="dib-col" role="group" aria-label="Color">${COLORES.map(([c, n]) => `<button type="button" data-c="${c}" aria-label="${n}" title="${n}"><i style="background:${c}"></i></button>`).join('')}</div>
      <button type="button" data-d="grosor"><i></i></button>
      <button type="button" data-d="atras" aria-label="Deshacer" title="Deshacer">${ico('<path d="M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-3"/>')}</button>
      <button type="button" data-d="adelante" aria-label="Rehacer" title="Rehacer">${ico('<path d="m16 5 4 4-4 4M20 9H10a5.5 5.5 0 0 0 0 11h3"/>')}</button>
      <button type="button" data-d="todo" aria-label="Borrar todo" title="Borrar todo">${ico('<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10.2 10.5v5.5M13.8 10.5v5.5"/>')}</button></div>`;
    document.body.append(this.el, this.cab, this.caja);
    const tocar = (e: Event) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button'), d = b?.dataset;
      if (!d) return;
      if (d.h) this.elegir(d.h as Herramienta);
      else if (d.parte) this.ver(d.parte as 'dibujar' | 'medir');
      else if (d.c) (this.color = d.c), this.pintarBarra();
      else if (d.d === 'grosor') (this.g = (this.g + 1) % GROSOR.length), this.pintarBarra();
      else if (d.d === 'atras') this.deshacer();
      else if (d.d === 'adelante') this.rehacer();
      else if (d.d === 'todo') this.soltar(), this.poner([]);
      else if (d.d === 'cerrar') this.cerrarPoligono();
      else if (d.d === 'vuelta') this.darVuelta();
      else if (d.d === 'mas' || d.d === 'menos') this.otraVelocidad(d.d === 'mas' ? 5 : -5);
      else if (d.d === 'rayo') this.vioRayo();
      else if (d.d === 'trueno') this.oyoTrueno();
      else if (d.d === 'notexto') this.cerrarTexto();
      else if (d.d === 'listo') this.salir();
    };
    for (const x of [this.el, this.cab, this.caja]) x.addEventListener('click', tocar);
    this.caja.addEventListener('submit', (e) => {
      e.preventDefault();
      const t = this.caja.querySelector('input')!.value.trim();
      if (t && this.lugarTexto) this.sumar({ k: 'texto', p: [this.lugarTexto], color: this.color, g: GROSOR[this.g]!, t });
      this.cerrarTexto();
    });
    document.addEventListener('keydown', (e) => {
      if (!this.activo) return;
      if (e.key === 'Escape') {
        // Un diálogo abierto se cierra él; acá, de a un paso: el texto, lo que se está trazando y recién después el modo.
        if (document.querySelector('.ropts:not([hidden]), .cap-menu')) return;
        if (!this.caja.hidden) this.cerrarTexto();
        else if (this.esquinas || this.vivo) this.soltar();
        else this.salir();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !(e.target as HTMLElement).closest('input')) {
        e.preventDefault();
        if (e.shiftKey) this.rehacer();
        else this.deshacer();
      }
    });
    addEventListener('popstate', () => this.activo && !(history.state as { analisis?: boolean } | null)?.analisis && this.apagar());
    new ResizeObserver(() => document.documentElement.style.setProperty('--dib-h', `${Math.ceil(innerHeight - this.el.getBoundingClientRect().top)}px`)).observe(this.el);
  }

  /** ¿Hay algo dibujado? */
  get hay() {
    return this.trazos.length > 0;
  }
  /** Cambió la imagen: los rayos de la zona medida son otros. */
  otraHora() {
    if (this.activo && (this.her === 'area' || this.her === 'veloc')) (this.nota = ''), this.pintarBarra();
  }
  /** Un toque en el mapa es del dibujo y no abre nada. */
  get dibujando() {
    return this.activo && this.her !== 'mano';
  }

  // ---------- entrar y salir ----------
  abrir() {
    if (this.activo) return;
    this.activo = true;
    const s = history.state as { nb?: string } | null;
    // «Atrás» del celu sale del modo, no del mapa.
    if (s?.nb === 'mapa') history.pushState({ ...s, analisis: true }, '');
    document.documentElement.dataset.analisis = '';
    this.el.hidden = this.cab.hidden = false;
    // Las fuentes quedan en el botón (i), que sigue a la vista.
    document.querySelector('#map .maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
    this.ver('dibujar');
    this.cambio();
  }
  salir() {
    if ((history.state as { analisis?: boolean } | null)?.analisis) history.back();
    else this.apagar();
  }
  private apagar() {
    this.soltar();
    this.cerrarTexto();
    this.cortarRayo();
    this.activo = false;
    delete document.documentElement.dataset.analisis;
    this.el.hidden = this.cab.hidden = true;
    this.gestos();
    this.cambio();
  }

  // ---------- mapas (el principal y los paneles) ----------
  /** Suma un mapa, o le vuelve a poner las capas después de un cambio de estilo. */
  mapa(m: MlMap) {
    if (!this.mapas.has(m)) {
      const corte = new AbortController(), o = { signal: corte.signal }, c = m.getCanvasContainer();
      this.mapas.set(m, corte);
      c.addEventListener('pointerdown', (e) => this.baja(m, e), { ...o, capture: true });
      c.addEventListener('pointermove', (e) => this.mueve(m, e), o);
      for (const k of ['pointerup', 'pointercancel'] as const) c.addEventListener(k, (e) => this.sube(m, e), o);
      m.on('move', () => this.esquinas?.en === m && !this.vivo && this.pintarVivo());
      this.gestos();
    }
    this.capas(m);
    this.pintar(m);
  }
  sacar(m: MlMap) {
    this.mapas.get(m)?.abort();
    this.mapas.delete(m);
    if (this.vivo?.en === m || this.esquinas?.en === m) this.soltar();
  }

  private capas(m: MlMap) {
    for (const k of ['frio', 'caliente'] as const) if (!m.hasImage(`nb-fr-${k}`)) m.addImage(`nb-fr-${k}`, simbolo(k), { pixelRatio: 2 });
    for (const [c] of COLORES) if (!m.hasImage(`nb-dib-${c}`)) m.addImage(`nb-dib-${c}`, punta(c), { pixelRatio: 2 });
    if (m.getSource(SRC)) return;
    m.addSource(SRC, { type: 'geojson', tolerance: 0.1, data: { type: 'FeatureCollection', features: [] } });
    const de = (q: string) => ['==', ['get', 'q'], q] as never, c = ['get', 'c'] as never;
    const casi = ['match', ['get', 'c'], ...COLORES.filter(([x]) => oscuro(x)).flatMap(([x]) => [x, '#ffffff']), '#0f172a'] as never;
    const linea = { 'line-join': 'round', 'line-cap': 'round' } as const;
    m.addLayer({ id: CAPAS[0]!, type: 'fill', source: SRC, filter: de('relleno'), paint: { 'fill-color': c, 'fill-opacity': 0.18 } });
    m.addLayer({ id: CAPAS[1]!, type: 'line', source: SRC, filter: de('linea'), layout: linea, paint: { 'line-color': casi, 'line-width': ['+', ['get', 'g'], 2.5] as never, 'line-opacity': 0.7 } });
    m.addLayer({ id: CAPAS[2]!, type: 'line', source: SRC, filter: de('linea'), layout: linea, paint: { 'line-color': c, 'line-width': ['get', 'g'] as never } });
    for (const k of ['frio', 'caliente'] as const)
      m.addLayer({ id: `nb-dib-${k}`, type: 'symbol', source: SRC, filter: ['==', ['get', 'k'], k], layout: { 'symbol-placement': 'line', 'symbol-spacing': 28, 'icon-image': `nb-fr-${k}`, 'icon-rotation-alignment': 'map', 'icon-keep-upright': false, 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
    m.addLayer({ id: CAPAS[5]!, type: 'symbol', source: SRC, filter: de('punta'), layout: { 'icon-image': ['concat', 'nb-dib-', ['get', 'c']] as never, 'icon-rotate': ['get', 'r'] as never, 'icon-rotation-alignment': 'map', 'icon-anchor': 'center', 'icon-size': ['+', 0.45, ['*', 0.085, ['get', 'g']]] as never, 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
    const encima = { 'text-allow-overlap': true, 'text-ignore-placement': true } as const;
    m.addLayer({ id: CAPAS[6]!, type: 'symbol', source: SRC, filter: de('texto'), layout: { 'text-field': ['get', 't'] as never, 'text-font': ['Noto Sans Bold'], 'text-size': ['+', 12, ['*', 1.8, ['get', 'g']]] as never, 'text-max-width': 14, 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': c, 'text-halo-color': casi, 'text-halo-width': 2 } });
    m.addLayer({ id: CAPAS[7]!, type: 'line', source: SRC, filter: de('guion'), paint: { 'line-color': c, 'line-width': ['get', 'g'] as never, 'line-dasharray': [1.6, 1.4] } });
    m.addLayer({ id: CAPAS[8]!, type: 'circle', source: SRC, filter: de('marca'), paint: { 'circle-color': c, 'circle-radius': ['+', 2.5, ['*', 0.5, ['get', 'g']]] as never, 'circle-stroke-color': casi, 'circle-stroke-width': 1.5 } });
    m.addLayer({ id: CAPAS[9]!, type: 'symbol', source: SRC, filter: de('dato'), layout: { 'text-field': ['get', 't'] as never, 'text-font': ['Noto Sans Bold'], 'text-size': 14, 'text-max-width': 20, 'text-anchor': ['get', 'a'] as never, 'text-offset': ['get', 'o'] as never, ...encima }, paint: { 'text-color': '#ffffff', 'text-halo-color': '#0f172a', 'text-halo-width': 2 } });
  }

  private pintar(m: MlMap) {
    const s = m.getSource(SRC) as GeoJSONSource | undefined;
    if (!s) return;
    s.setData(aGeo(this.trazos) as never);
    // Arriba de todo, aunque se haya prendido otra capa después.
    if (this.hay && m.getLayersOrder().at(-1) !== CAPAS.at(-1)) for (const id of CAPAS) if (m.getLayer(id)) m.moveLayer(id);
  }

  /** Dibujando, un dedo no mueve el mapa ni el doble toque lo acerca. Pellizcar anda siempre. */
  private gestos() {
    for (const m of this.mapas.keys()) {
      const no = this.dibujando;
      for (const h of [m.dragPan, m.doubleClickZoom, m.boxZoom, m.touchZoomRotate._tapDragZoom]) if (no) h.disable(); else h.enable();
      m.getCanvasContainer().classList.toggle('dib-on', no);
    }
  }

  // ---------- lo dibujado ----------
  private poner(zs: Trazo[], antes = this.trazos) {
    if (zs === antes || (!zs.length && !antes.length)) return;
    this.atras.push(antes);
    if (this.atras.length > 80) this.atras.shift();
    this.adelante = [];
    this.mostrar(zs);
  }
  private mostrar(zs: Trazo[]) {
    const habia = this.hay;
    this.trazos = zs;
    for (const m of this.mapas.keys()) this.pintar(m);
    try {
      sessionStorage.setItem(LS, JSON.stringify(zs));
    } catch {
      /* sin lugar: el dibujo queda igual, solo que no sobrevive a recargar */
    }
    this.pintarBarra();
    if (habia !== this.hay) this.cambio();
  }
  private sumar(z: Trazo) {
    this.nota = '';
    this.poner([...this.trazos, z].slice(-MAX));
  }
  private deshacer() {
    // Primero la última esquina de un polígono a medio hacer.
    if (this.esquinas) {
      this.esquinas.ps.pop();
      if (!this.esquinas.ps.length) this.soltar();
      this.pintarVivo();
      return this.pintarBarra();
    }
    const a = this.atras.pop();
    if (a) this.adelante.push(this.trazos), this.mostrar(a);
  }
  private rehacer() {
    const a = this.adelante.pop();
    if (a) this.atras.push(this.trazos), this.mostrar(a);
  }
  private darVuelta() {
    const i = this.trazos.findLastIndex((z) => z.k === this.her);
    if (i >= 0) this.poner(this.trazos.map((z, k) => (k === i ? { ...z, p: [...z.p].reverse() } : z)));
  }

  // ---------- medir ----------
  /** Lo último medido con esta herramienta. */
  private get ultima(): Trazo | null {
    return this.trazos.findLast((z) => z.k === this.her) ?? null;
  }
  private otraVelocidad(mas: number) {
    this.kmh = Math.max(5, Math.min(150, this.kmh + mas));
    const u = this.ultima;
    if (u) this.poner(this.trazos.map((z) => (z === u ? { ...z, v: this.kmh } : z)));
    this.pintarBarra();
  }
  private marcarVelocidad(m: MlMap, p: Punto) {
    const t = this.afuera.hora(), q = this.esquinas;
    if (t === null) return this.avisar('Prendé el satélite: hace falta la hora de cada imagen.');
    if (!q) {
      this.hora1 = t;
      this.esquinas = { en: m, ps: [p] };
    } else if (t === this.hora1) return this.avisar('Es la misma hora: mové la barra de tiempo y tocá la tormenta otra vez.');
    else {
      this.esquinas = null;
      const z: Trazo = { k: 'veloc', p: [q.ps[0]!, p], h: [this.hora1, t], color: this.color, g: GROSOR[this.g]! };
      this.sumar(z);
      // La misma velocidad sirve para «Llegada».
      const v = (km(z.p[0]!, z.p[1]!) / Math.abs(t - this.hora1)) * 3_600_000;
      if (v >= 5) this.kmh = Math.min(150, Math.round(v / 5) * 5);
    }
    this.pintarVivo();
    this.pintarBarra();
  }
  private avisar(t: string) {
    this.nota = t;
    this.pintarVivo();
    this.pintarBarra();
  }
  private vioRayo() {
    this.cortarRayo();
    this.nota = '';
    this.rayo = { t: performance.now(), reloj: window.setInterval(() => {
      if (performance.now() - this.rayo!.t > TRUENO_MAX_S * 1000) (this.cortarRayo(), this.avisar('Pasó más de un minuto: cayó a más de 25 km y el trueno no llega a oírse.'));
      else this.pintarBarra();
    }, 250) };
    this.pintarBarra();
  }
  private cortarRayo() {
    clearInterval(this.rayo?.reloj);
    this.rayo = null;
  }
  private oyoTrueno() {
    if (!this.rayo) return;
    const d = Math.max(0.1, ((performance.now() - this.rayo.t) / 1000) * KM_S), yo = this.afuera.yo(), m = [...this.mapas.keys()][0]!, c = m.getCenter();
    this.cortarRayo();
    const p: Punto = yo ? [yo.lon, yo.lat] : [c.lng, c.lat];
    this.sumar({ k: 'trueno', p: [p], v: d, color: this.color, g: GROSOR[this.g]! });
    if (!yo) this.avisar(`${medida(this.ultima!).largo} El círculo está en el medio del mapa porque no sé tu ubicación.`);
    const a = desde(p, 225, d * 2), b = desde(p, 45, d * 2);
    m.fitBounds([a, b], { padding: { top: 90, bottom: this.el.offsetHeight + 20, left: 20, right: 20 }, maxZoom: 14 });
  }

  // ---------- la barra ----------
  private ver(p: 'dibujar' | 'medir') {
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-parte]')) b.setAttribute('aria-pressed', String(b.dataset.parte === p));
    for (const c of this.el.querySelectorAll<HTMLElement>('[data-p]')) c.hidden = c.dataset.p !== p;
    this.elegir(p === 'medir' ? 'regla' : 'lapiz');
  }
  private elegir(h: Herramienta) {
    this.soltar();
    this.cerrarTexto();
    this.cortarRayo();
    this.nota = '';
    this.her = h;
    this.gestos();
    this.pintarBarra();
    this.el.querySelector(`.dib-h:not([hidden]) [data-h="${h}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  private pintarBarra() {
    const q = <T extends HTMLElement>(s: string) => this.el.querySelector<T>(s)!;
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-h]')) b.setAttribute('aria-pressed', String(b.dataset.h === this.her));
    const fija = this.her === 'mano' || this.her === 'goma' || this.her in FRENTES;
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-c]')) (b.disabled = fija), b.setAttribute('aria-pressed', String(!fija && b.dataset.c === this.color));
    const gr = q<HTMLButtonElement>('[data-d="grosor"]'), n = ['fino', 'medio', 'grueso'][this.g];
    gr.disabled = this.her === 'mano' || this.her === 'goma';
    gr.title = `Grosor: ${n}`;
    gr.setAttribute('aria-label', gr.title);
    gr.querySelector('i')!.style.height = `${GROSOR[this.g]}px`;
    q<HTMLButtonElement>('[data-d="atras"]').disabled = !this.atras.length && !this.esquinas;
    q<HTMLButtonElement>('[data-d="adelante"]').disabled = !this.adelante.length;
    q<HTMLButtonElement>('[data-d="todo"]').disabled = !this.hay;
    const [txt, boton] = this.ayuda();
    const html = `<span>${esc(txt)}</span>${boton}`;
    if (q('.dib-ay').innerHTML !== html) q('.dib-ay').innerHTML = html;
  }

  /** El renglón de arriba: cómo se usa o, si ya se midió, el resultado. Y su botón. */
  private ayuda(): [string, string] {
    const b = (d: string, t: string, mas = '') => `<button type="button" data-d="${d}"${mas}>${t}</button>`, h = this.her, q = this.esquinas?.ps.length ?? 0, u = MEDIR.some(([k]) => k === h) ? this.ultima : null;
    if (h === 'trueno') return [this.nota || (this.rayo ? `${Math.floor((performance.now() - this.rayo.t) / 1000)} segundos… tocá cuando oigas el trueno.` : u ? medida(u).largo : TODAS.find(([k]) => k === h)![3]), this.rayo ? b('trueno', 'Oí el trueno') : b('rayo', 'Vi el rayo')];
    const vel = h === 'llega' ? `<span class="dib-v">${b('menos', '−', ' aria-label="Más lenta"')}<b>${this.kmh} km/h</b>${b('mas', '+', ' aria-label="Más rápida"')}</span>` : '';
    if (this.nota) return [this.nota, vel];
    if (q) {
      if (h === 'veloc') return ['Ahora cambiá la hora en la barra y tocá la misma tormenta.', ''];
      if (h === 'regla') return ['Tocá el punto que sigue.', q > 1 ? b('cerrar', 'Terminar') : ''];
      return [q > 2 ? 'Seguí marcando o cerrá la zona.' : 'Tocá la esquina que sigue.', q > 2 ? b('cerrar', h === 'area' ? 'Cerrar' : 'Cerrar polígono') : ''];
    }
    if (u) {
      const x = u.k === 'area' ? this.afuera.rayos((lon, lat) => adentro(u.p, lon, lat)) : null;
      return [`${medida(u).largo}${x ? ` Adentro, ${x.n === 1 ? '1 rayo' : `${x.n.toLocaleString('es-AR')} rayos`} en ${x.min} min.` : ''}`, vel];
    }
    return [TODAS.find(([k]) => k === h)![3], h in FRENTES && this.trazos.some((z) => z.k === h) ? b('vuelta', 'Dar vuelta') : vel];
  }

  // ---------- el dedo ----------
  private xy(m: MlMap, e: PointerEvent): XY {
    const r = m.getCanvasContainer().getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  private baja(m: MlMap, e: PointerEvent) {
    if (!this.dibujando || (e.pointerType === 'mouse' && e.button) || (e.target as HTMLElement).closest('button')) return;
    this.dedos.add(e.pointerId);
    if (this.dedos.size > 1) {
      // Segundo dedo: era para mover el mapa. Lo que se venía trazando no cuenta.
      if (this.vivo) this.cancelar();
      return m.dragPan.enable();
    }
    if (e.pointerType === 'mouse') m.getCanvasContainer().setPointerCapture(e.pointerId);
    clearTimeout(this.limpiarSvg);
    if (this.esquinas && this.esquinas.en !== m) this.esquinas = null;
    this.vivo = { en: m, ps: [this.xy(m, e)], antes: this.trazos };
    if (this.her === 'goma') this.goma(this.vivo.ps[0]!, this.vivo.ps[0]!);
    this.pintarVivo();
  }
  private mueve(m: MlMap, e: PointerEvent) {
    const v = this.vivo;
    if (!v || v.en !== m || !this.dedos.has(e.pointerId)) return;
    const es = e.getCoalescedEvents?.() ?? [];
    for (const x of es.length ? es : [e]) {
      const p = this.xy(m, x), u = v.ps.at(-1)!;
      if (Math.hypot(p[0] - u[0], p[1] - u[1]) < 2) continue;
      v.ps.push(p);
      if (this.her === 'goma') this.goma(u, p);
    }
    this.pintarVivo();
  }
  private sube(m: MlMap, e: PointerEvent) {
    if (!this.dedos.delete(e.pointerId)) return;
    if (!this.dedos.size && this.dibujando) m.dragPan.disable();
    const v = this.vivo;
    if (!v || v.en !== m) return;
    if (e.type === 'pointercancel') return this.cancelar();
    this.vivo = null;
    this.terminar(v);
  }
  private cancelar() {
    const v = this.vivo;
    this.vivo = null;
    // La goma ya había ido borrando.
    if (v && v.antes !== this.trazos) this.mostrar(v.antes);
    this.pintarVivo();
  }

  private terminar({ en, ps, antes }: NonNullable<ModoAnalisis['vivo']>) {
    const a = ps[0]!, b = ps.at(-1)!, h = this.her, largo = ps.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - ps[i - 1]![0], p[1] - ps[i - 1]![1]) : 0), 0);
    const lugar = (p: XY): Punto => { const l = en.unproject(p as PointLike); return [l.lng, l.lat]; };
    const base = { color: h in FRENTES ? FRENTES[h as keyof typeof FRENTES] : this.color, g: h in FRENTES ? Math.min(5, GROSOR[this.g]!) : GROSOR[this.g]! };
    if (h === 'goma') {
      const zs = this.trazos;
      this.trazos = antes;
      this.poner(zs, antes);
      return this.pintarVivo();
    }
    if (h === 'texto') {
      this.pintarVivo();
      return this.pedirTexto(lugar(b));
    }
    if (h === 'trueno') return this.pintarVivo();
    if (h === 'veloc') return this.marcarVelocidad(en, lugar(b));
    if (h === 'anillos') {
      const w = en.getCanvas().clientWidth, y = b[1];
      this.sumar({ k: h, p: [lugar(b)], v: pasoDe(km(lugar([0, y]), lugar([w, y]))), ...base });
      return this.pintarVivo();
    }
    if (DE_A_PUNTOS.has(h) && (this.esquinas || largo < 24)) {
      this.esquinas ??= { en, ps: [] };
      const p0 = this.esquinas.ps[0] && en.project(this.esquinas.ps[0]);
      if (h !== 'regla' && p0 && this.esquinas.ps.length > 2 && Math.hypot(p0.x - b[0], p0.y - b[1]) < 20) return this.cerrarPoligono();
      this.esquinas.ps.push(lugar(b));
      this.pintarVivo();
      return this.pintarBarra();
    }
    if (h === 'lapiz') {
      // Un toque solo deja un punto.
      const q: XY[] = largo < 3 ? [a, [a[0] + 0.5, a[1]]] : suavizar(simplificar(ps, 1.2));
      this.sumar({ k: h, p: q.map(lugar), ...base });
    } else if (largo >= 14) {
      if (h === 'flecha' || h === 'circulo') {
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 8) this.sumar({ k: h, p: [lugar(a), lugar(b)], ...base });
      } else if (h === 'regla' || h === 'radio' || h === 'llega') {
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 8) this.sumar(this.tramo(h, lugar(a), lugar(b)));
      } else if (h === 'poligono' || h === 'area') {
        const q = simplificar(suavizar(simplificar(ps, 2)), 0.6);
        if (q.length > 2) this.sumar({ k: h, p: q.map(lugar), ...base });
      } else if (h !== 'mano') this.sumar({ k: h, p: simplificar(suavizar(simplificar(ps, 4), 3), 0.4).map(lugar), ...base });
    }
    // La capa del mapa tarda un instante en aparecer: el trazo queda hasta entonces, así no parpadea.
    this.pintarVivo(ps);
    this.limpiarSvg = window.setTimeout(() => this.pintarVivo(), 140);
  }
  private tramo(k: Medida, a: Punto, b: Punto): Trazo {
    return { k, p: [a, b], color: this.color, g: GROSOR[this.g]!, ...(k === 'llega' ? { v: this.kmh, h: [this.afuera.hora() ?? Date.now()] } : {}) };
  }
  private goma(a: XY, b: XY) {
    const m = this.vivo!.en, l = (p: XY): Punto => { const x = m.unproject(p as PointLike); return [x.lng, x.lat]; };
    const zs = borrar(this.trazos, l(a), l(b), GOMA_PX / (512 * 2 ** m.getZoom()));
    if (zs === this.trazos) return;
    this.trazos = zs;
    for (const x of this.mapas.keys()) this.pintar(x);
  }
  private cerrarPoligono() {
    const q = this.esquinas;
    this.esquinas = null;
    const k = this.her === 'regla' || this.her === 'area' ? this.her : 'poligono';
    if (q && q.ps.length > (k === 'regla' ? 1 : 2)) this.sumar({ k, p: q.ps, color: this.color, g: GROSOR[this.g]! });
    this.pintarVivo();
    this.pintarBarra();
  }
  /** Deja lo que se estaba por hacer. */
  private soltar() {
    if (this.vivo) this.cancelar();
    this.esquinas = null;
    this.dedos.clear();
    this.pintarVivo();
  }

  private pintarVivo(ps = this.vivo?.ps) {
    const en = this.vivo?.en ?? this.esquinas?.en;
    if (en && this.svg.parentElement !== en.getCanvasContainer()) en.getCanvasContainer().append(this.svg);
    const h = this.her, w = GROSOR[this.g]!, c = h in FRENTES ? FRENTES[h as keyof typeof FRENTES] : this.color, o = borde(c);
    const linea = (d: string, relleno = false) => `<path d="${d}" fill="${relleno ? c : 'none'}" fill-opacity=".18" stroke="${o}" stroke-opacity=".6" stroke-width="${w + 2.5}"/><path d="${d}" fill="none" stroke="${c}" stroke-width="${w}"/>`;
    const camino = (q: XY[]) => q.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');
    let out = '';
    if (ps?.length) {
      const a = ps[0]!, b = ps.at(-1)!;
      if (h === 'goma') out = this.vivo ? `<circle cx="${b[0]}" cy="${b[1]}" r="${GOMA_PX}" fill="#fff" fill-opacity=".35" stroke="#0f172a" stroke-width="1.5"/>` : '';
      else if (h === 'flecha') {
        const t = Math.atan2(b[1] - a[1], b[0] - a[0]), k = 8 + w * 1.6;
        out = linea(camino([a, b]) + (Math.hypot(b[0] - a[0], b[1] - a[1]) > 6 ? camino([-0.5, 0, 0.5].map((x): XY => (x ? [b[0] - k * Math.cos(t + x), b[1] - k * Math.sin(t + x)] : b))) : ''));
      } else if (h === 'circulo') {
        const r = Math.hypot(b[0] - a[0], b[1] - a[1]);
        out = linea(`M${a[0] - r} ${a[1]}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`, true);
      } else if (h === 'regla' || h === 'llega' || h === 'radio') {
        const en = this.vivo?.en, l = (p: XY): Punto => { const x = en!.unproject(p as PointLike); return [x.lng, x.lat]; }, d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (!this.esquinas && d > 6) {
          out = h === 'radio' ? linea(`M${a[0] - d} ${a[1]}a${d} ${d} 0 1 0 ${2 * d} 0a${d} ${d} 0 1 0 ${-2 * d} 0`, true) + linea(camino([a, b])) : linea(camino([a, b]));
          // El número al lado del dedo, sin quedar abajo.
          if (en) out += `<text x="${b[0]}" y="${b[1] - 34}" text-anchor="middle" fill="#fff" stroke="#0f172a" stroke-width="4" paint-order="stroke">${esc(medida(this.tramo(h, l(a), l(b))).corto)}</text>`;
        }
      } else if (h !== 'texto' && h !== 'veloc' && h !== 'anillos' && h !== 'trueno' && !this.esquinas) out = linea(camino(ps), h === 'poligono' || h === 'area');
    }
    if (this.esquinas) {
      const q = this.esquinas.ps.map((p): XY => { const x = this.esquinas!.en.project(p); return [x.x, x.y]; });
      out = linea(camino(q), h !== 'regla') + q.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="${i ? 5 : 7}" fill="${c}" stroke="${o}" stroke-width="2"/>`).join('');
    }
    this.svg.innerHTML = out;
  }

  // ---------- texto ----------
  private pedirTexto(p: Punto) {
    this.lugarTexto = p;
    this.caja.hidden = false;
    const i = this.caja.querySelector('input')!;
    i.value = '';
    i.focus();
  }
  private cerrarTexto() {
    this.caja.hidden = true;
    this.lugarTexto = null;
    this.caja.querySelector('input')!.blur();
  }
}

