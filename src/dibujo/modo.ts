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
import { aGeo, borrar, FRENTES, leer, simplificar, suavizar, type Punto, type Tipo, type Trazo } from './logica.ts';

type Herramienta = 'mano' | 'goma' | Tipo;
type XY = [number, number];
const SRC = 'nb-dib', CAPAS = ['nb-dib-relleno', 'nb-dib-borde', 'nb-dib-linea', 'nb-dib-frio', 'nb-dib-caliente', 'nb-dib-punta', 'nb-dib-texto'];
const COLORES: [string, string][] = [['#facc15', 'Amarillo'], ['#ef4444', 'Rojo'], ['#ffffff', 'Blanco'], ['#22d3ee', 'Celeste'], ['#22c55e', 'Verde'], ['#111827', 'Negro']];
const GROSOR = [3, 5, 8];
const GOMA_PX = 15, MAX = 400, LS = 'nb.dibujo';
const oscuro = (c: string) => parseInt(c.slice(1, 3), 16) * 0.3 + parseInt(c.slice(3, 5), 16) * 0.59 + parseInt(c.slice(5), 16) * 0.11 < 70;
const borde = (c: string) => (oscuro(c) ? '#ffffff' : '#0f172a');

const ico = (d: string) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const HERRAMIENTAS: [Herramienta, string, string, string][] = [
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
  private cambio: () => void;
  activo = false;

  constructor(cambio: () => void) {
    this.cambio = cambio;
    this.el.className = 'dib';
    this.el.setAttribute('aria-label', 'Herramientas de análisis');
    this.el.hidden = this.cab.hidden = this.caja.hidden = true;
    this.cab.className = 'dib-cab';
    this.cab.innerHTML = '<b>nubento.online</b><button type="button" data-d="listo">Listo</button>';
    this.caja.className = 'dib-texto';
    this.caja.innerHTML = '<input type="text" maxlength="40" aria-label="Texto para el mapa" placeholder="Escribí acá" autocomplete="off" enterkeyhint="done"><button type="submit">Poner</button><button type="button" data-d="notexto" aria-label="Cancelar">×</button>';
    this.svg.classList.add('dib-svg');
    this.el.innerHTML = `<p class="dib-ay" aria-live="polite"></p>
      <div class="dib-h" role="toolbar" aria-label="Herramientas">${HERRAMIENTAS.map(([k, n, i]) => `<button type="button" data-h="${k}">${i}<span>${n}</span></button>`).join('')}</div>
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
      else if (d.c) (this.color = d.c), this.pintarBarra();
      else if (d.d === 'grosor') (this.g = (this.g + 1) % GROSOR.length), this.pintarBarra();
      else if (d.d === 'atras') this.deshacer();
      else if (d.d === 'adelante') this.rehacer();
      else if (d.d === 'todo') this.soltar(), this.poner([]);
      else if (d.d === 'cerrar') this.cerrarPoligono();
      else if (d.d === 'vuelta') this.darVuelta();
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
    this.elegir('lapiz');
    this.cambio();
  }
  salir() {
    if ((history.state as { analisis?: boolean } | null)?.analisis) history.back();
    else this.apagar();
  }
  private apagar() {
    this.soltar();
    this.cerrarTexto();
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
    m.addLayer({ id: CAPAS[6]!, type: 'symbol', source: SRC, filter: de('texto'), layout: { 'text-field': ['get', 't'] as never, 'text-font': ['Noto Sans Bold'], 'text-size': ['+', 12, ['*', 1.8, ['get', 'g']]] as never, 'text-max-width': 14, 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': c, 'text-halo-color': casi, 'text-halo-width': 2 } });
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

  // ---------- la barra ----------
  private elegir(h: Herramienta) {
    this.soltar();
    this.cerrarTexto();
    this.her = h;
    this.gestos();
    this.pintarBarra();
    this.el.querySelector(`[data-h="${h}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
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
    const ay = HERRAMIENTAS.find(([k]) => k === this.her)![3], lista = this.esquinas;
    const boton = lista && lista.ps.length > 2 ? '<button type="button" data-d="cerrar">Cerrar polígono</button>' : this.her in FRENTES && this.trazos.some((z) => z.k === this.her) ? '<button type="button" data-d="vuelta">Dar vuelta</button>' : '';
    const html = `<span>${esc(lista ? (lista.ps.length > 2 ? 'Seguí marcando o cerralo.' : 'Tocá la esquina que sigue.') : ay)}</span>${boton}`;
    if (q('.dib-ay').innerHTML !== html) q('.dib-ay').innerHTML = html;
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
    if (h === 'poligono' && (this.esquinas || largo < 24)) {
      this.esquinas ??= { en, ps: [] };
      const p0 = this.esquinas.ps[0] && en.project(this.esquinas.ps[0]);
      if (p0 && this.esquinas.ps.length > 2 && Math.hypot(p0.x - b[0], p0.y - b[1]) < 20) return this.cerrarPoligono();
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
      } else if (h === 'poligono') {
        const q = simplificar(suavizar(simplificar(ps, 2)), 0.6);
        if (q.length > 2) this.sumar({ k: h, p: q.map(lugar), ...base });
      } else if (h !== 'mano') this.sumar({ k: h, p: simplificar(suavizar(simplificar(ps, 4), 3), 0.4).map(lugar), ...base });
    }
    // La capa del mapa tarda un instante en aparecer: el trazo queda hasta entonces, así no parpadea.
    this.pintarVivo(ps);
    this.limpiarSvg = window.setTimeout(() => this.pintarVivo(), 140);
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
    if (q && q.ps.length > 2) this.sumar({ k: 'poligono', p: q.ps, color: this.color, g: GROSOR[this.g]! });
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
      } else if (h !== 'texto' && !this.esquinas) out = linea(camino(ps), h === 'poligono');
    }
    if (this.esquinas) {
      const q = this.esquinas.ps.map((p): XY => { const x = this.esquinas!.en.project(p); return [x.x, x.y]; });
      out = linea(camino(q), true) + q.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="${i ? 5 : 7}" fill="${c}" stroke="${o}" stroke-width="2"/>`).join('');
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

