/**
 * Mapa de riesgo de Nubento: dónde y a qué hora puede haber tiempo severo. Color: qué tan probable (cuántos modelos lo
 * muestran). Fichas: qué se espera ahí. Se toca en cualquier lugar para ver el detalle, se recorre por horas y se comparte.
 * Diseño y criterio propios; no es un producto oficial (docs/severo-inicio.md).
 */
import type { TormentaSevera } from '../../shared/inicio.ts';
import { CHANCE_TEXT, type Chance, type ModelsPointResponse } from '../../shared/modelos.ts';
import { CAJA, HORAS, latDe, LLUVIA_FUERTE_MM, lonDe, PARTES, partesDe, type RiesgoId, type RiesgoResponse } from '../../shared/riesgo.ts';
import { deliver } from '../ui/entregar.ts';
import { markSvg } from '../ui/marca.ts';
import { esc } from '../ui/panel.ts';
import { ICONOS, iconoSvg, type Icono } from '../warnings/iconos.ts';
import { PAISES, PROVINCIAS, TIERRA, ZONAS, ZONAS_EN } from './contorno.ts';
import { campo, campoTormenta, casilla, deMapa, dichoZona, enMapa, fichas, leer, nombreZona, resumenZonas, suave, zonasDe, type Datos, type Que } from './riesgo-cuentas.ts';
import { riesgosDe } from './severo.ts';
import { nombreDia } from './texto.ts';

const QUE: [Que, string, Icono | null][] = [['todo', 'Todo', null], ['granizo', 'Granizo', 'granizo'], ['rafagas', 'Ráfagas', 'viento'], ['supercelda', 'Superceldas', 'tormenta'], ['lluvia', 'Lluvia fuerte', 'lluvia']];
const DICHO: Record<Que, string> = { todo: 'Tiempo severo', granizo: 'Granizo grande', rafagas: 'Ráfagas muy fuertes', supercelda: 'Superceldas', lluvia: `Lluvia de ${LLUVIA_FUERTE_MM} mm o más` };
/** Qué dice el número de cada ficha. */
const VALOR: Partial<Record<Que, string>> = { granizo: 'Tamaño posible, si cae', rafagas: 'Ráfaga posible con una tormenta', lluvia: 'Lluvia del día' };
const ICO: Record<RiesgoId, Icono> = { granizo: 'granizo', rafagas: 'viento', supercelda: 'tormenta', lluvia: 'lluvia' };
/** Tormenta común, baja, media, alta. El fondo es siempre de noche: así resalta y es igual en la web y en lo que se comparte. */
const COL: [number, number, number, number][] = [[74, 128, 232, 0.6], [245, 200, 40, 0.92], [246, 130, 32, 0.94], [220, 30, 62, 0.95]];
const css = ([r, g, b]: number[], a = 1) => `rgba(${r},${g},${b},${a})`;
const LETRA = "'Archivo Variable', system-ui, sans-serif";

/** [nombre, lon, lat, 1: se ve siempre; 2: solo de cerca, de qué lado va el nombre]. */
const CIUDADES: [string, number, number, 1 | 2][] = [
  ['Buenos Aires', -58.4, -34.6, 1], ['Córdoba', -64.18, -31.42, 1], ['Mendoza', -68.84, -32.89, 1], ['Rosario', -60.65, -32.95, 1], ['Tucumán', -65.2, -26.82, 1], ['Salta', -65.41, -24.79, 1],
  ['Resistencia', -58.99, -27.45, 1], ['Posadas', -55.9, -27.37, 1], ['Neuquén', -68.06, -38.95, 1], ['Bahía Blanca', -62.27, -38.72, 1], ['Santa Rosa', -64.29, -36.62, 1], ['Montevideo', -56.18, -34.9, 1],
  ['Asunción', -57.6, -25.28, 1], ['Santiago', -70.65, -33.45, 1], ['Porto Alegre', -51.2, -30.03, 1], ['Mar del Plata', -57.55, -38, 1], ['Comodoro', -67.5, -45.86, 1], ['Ushuaia', -68.3, -54.8, 1], ['Río Gallegos', -69.2, -51.62, 1],
  ['Santa Fe', -60.7, -31.63, 2], ['Paraná', -60.52, -31.75, 2], ['San Luis', -66.34, -33.3, 2], ['Río Cuarto', -64.35, -33.13, 2], ['San Juan', -68.53, -31.54, 2], ['La Rioja', -66.86, -29.41, 2], ['Catamarca', -65.78, -28.47, 2],
  ['Sgo. del Estero', -64.26, -27.79, 2], ['Jujuy', -65.3, -24.19, 2], ['Formosa', -58.18, -26.18, 2], ['Corrientes', -58.83, -27.47, 2], ['Concordia', -58.02, -31.39, 2], ['La Plata', -57.95, -34.92, 2], ['Tandil', -59.13, -37.32, 2],
  ['Junín', -60.95, -34.59, 2], ['Viedma', -63, -40.81, 2], ['Bariloche', -71.3, -41.13, 2], ['San Rafael', -68.33, -34.61, 2], ['Salto', -57.96, -31.38, 2], ['Rivera', -55.55, -30.9, 2], ['Encarnación', -55.87, -27.33, 2],
  ['Florianópolis', -48.55, -27.6, 2], ['Pelotas', -52.34, -31.77, 2], ['Concepción', -73.05, -36.83, 2], ['Temuco', -72.6, -38.74, 2], ['Trelew', -65.3, -43.25, 2], ['Gral. Pico', -63.76, -35.66, 2], ['Villa María', -63.24, -32.41, 2],
];

interface Vista { x0: number; y0: number; x1: number; y1: number }
const vistaDe = (o: number, n: number, e: number, s: number): Vista => { const [x0, y0] = enMapa(o, n), [x1, y1] = enMapa(e, s); return { x0, y0, x1, y1 }; };
const camino = new Map<string, Path2D>();
const path = (d: string) => camino.get(d) ?? (camino.set(d, new Path2D(d)), camino.get(d)!);
const zonas = zonasDe(ZONAS_EN);

/** Pinta el campo en franjas con un filo más claro en cada borde. */
function franjas(f: Float32Array, t: Float32Array, v: Vista, w: number, h: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!, img = g.createImageData(w, h), n = new Uint8Array(w * h);
  const { ni, nj, paso, oeste, norte } = CAJA;
  for (let y = 0; y < h; y++) {
    const lat = deMapa(0, v.y0 + ((y + 0.5) / h) * (v.y1 - v.y0))[1], gy = (norte - lat) / paso;
    if (gy < 0 || gy > nj - 1.001) continue;
    const j = Math.floor(gy), fy = gy - j;
    for (let x = 0; x < w; x++) {
      const gx = (deMapa(v.x0 + ((x + 0.5) / w) * (v.x1 - v.x0), 0)[0] - oeste) / paso;
      if (gx < 0 || gx > ni - 1.001) continue;
      const i = Math.floor(gx), fx = gx - i, k = j * ni + i;
      const en = (q: Float32Array) => (q[k] * (1 - fx) + q[k + 1] * fx) * (1 - fy) + (q[k + ni] * (1 - fx) + q[k + ni + 1] * fx) * fy;
      const c = en(f);
      n[y * w + x] = c >= 2.5 ? 4 : c >= 1.5 ? 3 : c >= 0.5 ? 2 : en(t) >= 1.5 ? 1 : 0;
    }
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = y * w + x, a = n[k];
      if (!a) continue;
      const filo = a > 1 && ((x > 1 && n[k - 2] < a) || (x < w - 2 && n[k + 2] < a) || (y > 1 && n[k - 2 * w] < a) || (y < h - 2 && n[k + 2 * w] < a));
      const [r, gg, b, al] = COL[a - 1], m = filo ? 0.45 : 0;
      img.data.set([r + (255 - r) * m, gg + (255 - gg) * m, b + (255 - b) * m, (filo ? 1 : al) * 255], k * 4);
    }
  g.putImageData(img, 0, 0);
  return cv;
}

function icono(g: CanvasRenderingContext2D, i: Icono, x: number, y: number, t: number, color: string) {
  g.save();
  g.translate(x, y);
  g.scale(t / 24, t / 24);
  g.lineCap = g.lineJoin = 'round';
  for (const [m, d] of ICONOS[i]) {
    const p = path(d);
    g.strokeStyle = g.fillStyle = color;
    if (m === 's') { g.lineWidth = 2.1; g.stroke(p); } else {
      if (m === 'h') { g.save(); g.strokeStyle = '#0b1538'; g.lineWidth = 3; g.stroke(p); g.restore(); }
      g.fill(p);
    }
  }
  g.restore();
}

interface Escena { d: Datos; que: Que; parte: number | null; v: Vista; cerca: boolean; yo: { lon: number; lat: number } | null; punto: { lon: number; lat: number } | null; ts: TormentaSevera[]; /** Hay un botón encima, abajo a la derecha. */ boton?: boolean }
/** Dibuja el mapa en un rectángulo de w×h (en unidades de `g`). `e`: tamaño de las letras. */
function dibujar(g: CanvasRenderingContext2D, w: number, h: number, s: Escena, capa: HTMLCanvasElement, e = 1) {
  const k = w / (s.v.x1 - s.v.x0), en = (lon: number, lat: number): [number, number] => { const [x, y] = enMapa(lon, lat); return [(x - s.v.x0) * k, (y - s.v.y0) * k]; };
  g.fillStyle = '#071029';
  g.fillRect(0, 0, w, h);
  g.save();
  g.beginPath();
  g.rect(0, 0, w, h);
  g.clip();
  g.save();
  g.scale(k, k);
  g.translate(-s.v.x0, -s.v.y0);
  g.fillStyle = '#1a2752';
  g.fill(path(TIERRA));
  g.save();
  g.clip(path(TIERRA));
  g.drawImage(capa, s.v.x0, s.v.y0, s.v.x1 - s.v.x0, s.v.y1 - s.v.y0);
  g.restore();
  g.lineJoin = 'round';
  // Doble trazo: se ve sobre el fondo oscuro y sobre los colores.
  for (const [c, a] of [['rgba(7,16,41,.5)', 1.7], ['rgba(255,255,255,.55)', 0.7]] as const) {
    g.strokeStyle = c;
    g.lineWidth = (a * e) / k;
    g.stroke(path(PROVINCIAS));
  }
  g.strokeStyle = 'rgba(7,16,41,.55)';
  g.lineWidth = (2.8 * e) / k;
  g.stroke(path(PAISES));
  g.strokeStyle = 'rgba(255,255,255,.9)';
  g.lineWidth = (1.2 * e) / k;
  g.stroke(path(PAISES));
  g.restore();

  const cajas: [number, number, number, number][] = s.boton ? [[w - 168, h - 56, 168, 56]] : [];
  const libre = (x: number, y: number, a: number, b: number) => x > 2 && y > 2 && x + a < w - 2 && y + b < h - 2 && !cajas.some(([p, q, r, t]) => x < p + r + 3 && x + a + 3 > p && y < q + t + 2 && y + b + 2 > q);
  // Tormentas con señales de severa que hay ahora mismo.
  for (const t of s.ts) {
    const [x, y] = en(t.lon, t.lat);
    for (const [r, c, a] of [[8, '#fff', 2.4], [3, '#fff', 0]] as const) {
      g.beginPath();
      g.arc(x, y, r * e, 0, 7);
      g.strokeStyle = g.fillStyle = c;
      g.lineWidth = a * e;
      if (a) g.stroke(); else g.fill();
    }
    cajas.push([x - 9 * e, y - 9 * e, 18 * e, 18 * e]);
  }
  const pin = (p: { lon: number; lat: number }, c: string, r: number) => {
    const [x, y] = en(p.lon, p.lat);
    g.beginPath();
    g.arc(x, y, r * e, 0, 7);
    g.fillStyle = c;
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 2.4 * e;
    g.stroke();
  };
  if (s.yo) pin(s.yo, '#2f8cf2', 5.5);
  if (s.yo) { const [x, y] = en(s.yo.lon, s.yo.lat); cajas.push([x - 7 * e, y - 7 * e, 14 * e, 14 * e]); }
  // Fichas: lo que se espera en cada foco. Si una se pisa con algo, se corre un poco.
  const [o, no] = deMapa(s.v.x0, s.v.y0), [es, su] = deMapa(s.v.x1, s.v.y1), mx = (es - o) * 0.07;
  const fs = fichas(s.d, s.que, s.parte, zonas, ((es - o) / CAJA.paso) * 0.15, s.que === 'todo' ? 6 : 8, (lon, lat) => lon > o + mx && lon < es - mx && lat < no - mx * 0.6 && lat > su + mx * 0.6);
  g.textBaseline = 'middle';
  const puestas: [number, number, number, number, (typeof fs)[number]][] = [];
  for (const f of fs) {
    const [x, y] = en(f.lon, f.lat), t = 19 * e;
    g.font = `700 ${13 * e}px ${LETRA}`;
    const tw = f.valor ? g.measureText(f.valor).width + 5 * e : 0, a = 12 * e + f.ids.length * (t + 2 * e) - 2 * e + tw, b = 27 * e;
    const fx = Math.max(3, Math.min(w - a - 3, x - a / 2)), fy = [0, -24, 24].map((q) => y - b / 2 + q * e).find((q) => libre(fx, q, a, b));
    if (fy === undefined) continue;
    cajas.push([fx, fy, a, b]);
    puestas.push([fx, fy, a, b, f]);
  }
  // Ciudades, para ubicarse; las que tapan una ficha no van.
  g.font = `600 ${(s.cerca ? 12.5 : 11) * e}px ${LETRA}`;
  for (const [n, lon, lat, pr] of CIUDADES) {
    if (pr > (s.cerca ? 2 : 1)) continue;
    const [x, y] = en(lon, lat), tw = g.measureText(n).width, al = 13 * e, lados: [number, number][] = [[x + 5 * e, y - al / 2], [x - tw - 5 * e, y - al / 2], [x - tw / 2, y - al - 4 * e], [x - tw / 2, y + 4 * e]];
    if (x < 0 || y < 0 || x > w || y > h || !libre(x - 2 * e, y - 2 * e, 4 * e, 4 * e)) continue;
    const l = lados.find(([a, b]) => libre(a, b, tw, al));
    if (!l) continue;
    cajas.push([l[0], l[1], tw, al], [x - 2 * e, y - 2 * e, 4 * e, 4 * e]);
    g.beginPath();
    g.arc(x, y, 2.3 * e, 0, 7);
    g.fillStyle = '#fff';
    g.fill();
    g.lineJoin = 'round';
    g.lineWidth = 3 * e;
    g.strokeStyle = 'rgba(7,16,41,.85)';
    g.strokeText(n, l[0], l[1] + al / 2);
    g.fillText(n, l[0], l[1] + al / 2);
  }
  for (const [x, y, a, b, f] of puestas) {
    g.beginPath();
    g.roundRect(x, y, a, b, 9 * e);
    g.fillStyle = '#0b1538';
    g.fill();
    g.strokeStyle = css(COL[f.c]);
    g.lineWidth = 2 * e;
    g.stroke();
    f.ids.forEach((id, i) => icono(g, ICO[id], x + 6 * e + i * 21 * e, y + 4 * e, 19 * e, '#fff'));
    if (f.valor) {
      g.font = `700 ${13 * e}px ${LETRA}`;
      g.fillStyle = '#fff';
      g.fillText(f.valor, x + 6 * e + 19 * e + 5 * e, y + b / 2 + 0.5 * e);
    }
  }
  if (s.punto) pin(s.punto, '#0b1538', 6.5);
  g.restore();
}

export interface EstadoRiesgo { dia: number; fechas: string[]; lugar: { lon: number; lat: number } | null; severas: TormentaSevera[] }
export interface RiesgoCtx { mirar(l: { lon: number; lat: number; nombre: string }): void }

export class MapaRiesgo {
  private host: HTMLElement;
  private c: RiesgoCtx;
  private s: EstadoRiesgo = { dia: 0, fechas: [], lugar: null, severas: [] };
  private que: Que = 'todo';
  private parte: number | null = null;
  private cerca = false;
  private punto: { lon: number; lat: number } | null = null;
  private fichaHtml = '';
  private datos = new Map<number, { at: number; d: Datos }>();
  private pidiendo = new Set<number>();
  private error = false;
  private reloj = 0;
  private capas = new Map<string, HTMLCanvasElement>();
  private anterior: HTMLCanvasElement | null = null;
  private turno = 0;

  constructor(host: HTMLElement, c: RiesgoCtx) {
    this.host = host;
    this.c = c;
    host.innerHTML = '<h2>Mapa de riesgo</h2><p class="ini-sub" data-r="sub"></p><div data-r="dias"></div><div data-r="que"></div><div class="mr-caja"><canvas class="mr-map" role="img"></canvas><button type="button" class="mr-cerca" data-rc></button></div><div data-r="horas"></div><p class="sv-ley" data-r="ley"></p><div data-r="ficha" aria-live="polite"></div><div data-r="zonas"></div>';
    host.addEventListener('click', (e) => this.click(e));
    new ResizeObserver(() => this.mapa()).observe(host.querySelector('.mr-caja')!);
    void document.fonts?.ready.then(() => this.mapa());
  }

  estado(s: EstadoRiesgo) {
    if (s.dia !== this.s.dia) {
      this.parar();
      this.fichaHtml = '';
      this.parte = null;
      if (this.punto) void this.tocar(this.punto, s);
    }
    this.s = s;
    void this.pedir(s.dia);
    this.pintar();
  }

  private async pedir(dia: number) {
    const x = this.datos.get(dia);
    // El día puede haber cambiado a la medianoche: no se muestra el mapa de otra fecha.
    if (this.pidiendo.has(dia) || (x && Date.now() - x.at < 10 * 60_000 && x.d.fecha === this.s.fechas[dia])) return;
    this.pidiendo.add(dia);
    try {
      const r = await fetch(`/api/riesgo/${dia}`);
      if (!r.ok) throw new Error(String(r.status));
      this.datos.set(dia, { at: Date.now(), d: leer((await r.json()) as RiesgoResponse) });
      this.capas.clear();
      this.error = false;
    } catch {
      this.error = true;
    } finally {
      this.pidiendo.delete(dia);
      this.pintar();
    }
  }

  private get d(): Datos | null {
    const x = this.datos.get(this.s.dia)?.d;
    return x && x.fecha === this.s.fechas[this.s.dia] ? x : null;
  }
  private poner(r: string, html: string) {
    const el = this.host.querySelector<HTMLElement & { _h?: string }>(`[data-r="${r}"]`)!;
    if (el._h !== html) el.innerHTML = el._h = html;
  }
  /** Última parte del día que ya terminó (solo hoy). */
  private pasada(k: number) {
    return this.s.dia === 0 && new Date(Date.now() - 3 * 3600_000).getUTCHours() >= (k + 1) * 6;
  }

  private pintar() {
    const d = this.d;
    this.poner('sub', d ? 'Tocá cualquier lugar del mapa para ver qué puede pasar ahí.' : this.error ? 'No se pudo cargar el mapa. Se vuelve a intentar solo.' : 'Armando el mapa…');
    this.poner('dias', `<div class="sv-seg" role="group" aria-label="Día">${this.s.fechas.map((f, k) => `<button type="button" data-sd="${k}" aria-pressed="${k === this.s.dia}">${nombreDia(f, k)}</button>`).join('')}</div>`);
    this.poner('que', `<div class="mr-que" role="group" aria-label="Qué peligro mirar">${QUE.map(([q, n, i]) => `<button type="button" data-rq="${q}" aria-pressed="${q === this.que}">${i ? iconoSvg(i) : ''}${n}</button>`).join('')}</div>`);
    this.host.querySelector('.mr-cerca')!.innerHTML = this.cerca ? 'Toda la región' : 'Acercar a tu zona';
    (this.host.querySelector('.mr-cerca') as HTMLElement).hidden = !this.s.lugar;
    const hay = !!d?.partes.some(Boolean);
    this.poner('horas', hay ? `<div class="mr-horas" role="group" aria-label="Hora del día"><button type="button" class="mr-play" data-rp aria-label="${this.reloj ? 'Parar' : 'Ver cómo cambia en el día'}">${this.reloj ? '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>'}</button><button type="button" data-rh="-1" aria-pressed="${this.parte === null}"><b>Todo</b>el día</button>${PARTES.map((n, k) => `<button type="button" data-rh="${k}" aria-pressed="${this.parte === k}"${d!.partes[k] && !this.pasada(k) ? '' : ' disabled'}><b>${n}</b>${this.pasada(k) ? 'ya pasó' : `${HORAS[k]} h`}</button>`).join('')}</div>` : '');
    this.poner('ley', `<b>Probabilidad</b><span class="p3"><i></i>Alta</span><span class="p2"><i></i>Media</span><span class="p1"><i></i>Baja</span><span><i class="co"></i>Tormentas comunes</span>${this.s.dia === 0 && this.s.severas.length ? '<span><i class="to"></i>Severa ahora</span>' : ''}${VALOR[this.que] ? `<span>En las fichas: ${VALOR[this.que]!.toLowerCase()}.</span>` : ''}`);
    this.poner('ficha', this.fichaHtml);
    this.poner('zonas', d ? this.zonasHtml(d) : '');
    this.mapa();
  }

  private zonasHtml(d: Datos): string {
    const zs = resumenZonas(d, this.que, this.parte, zonas, ZONAS), max = 6;
    const fila = (z: (typeof zs)[number]) => `<button type="button" class="sv-t p${z.c}" data-rz="${lonDe(z.k % CAJA.ni)},${latDe(Math.floor(z.k / CAJA.ni))}"><b>${esc(nombreZona(z))}</b><span>${CHANCE_TEXT[z.c]}: ${dichoZona(z)}${z.cuando ? `, más que nada ${z.cuando}` : ''}.</span></button>`;
    const hoy = this.s.dia === 0 && this.que !== 'lluvia' ? `<button type="button" class="ini-sg" data-pel="${this.que === 'todo' ? 'granizo' : this.que}">Ver con el satélite</button>` : '';
    return `<h3>${this.que === 'todo' ? 'Las zonas más comprometidas' : `Dónde es más probable: ${DICHO[this.que].toLowerCase()}`}</h3>${
      zs.length ? zs.slice(0, max).map(fila).join('') + (zs.length > max ? `<details><summary>Ver ${zs.length - max} más</summary>${zs.slice(max).map(fila).join('')}</details>` : '') : `<p class="ini-sub">Ninguna zona llega a probabilidad media${this.parte === null ? ' este día' : ' en esas horas'}.</p>`
    }<div class="ini-acc"><button type="button" class="ini-pri" data-rs>Compartir el mapa</button>${hoy}</div>
    <p class="ini-fte">El color dice cuántos modelos lo muestran: todos, alta; la mitad o más, media; alguno, baja. Hecho con ${d.modelos.map((m) => m.nombre).join(', ')}. Es una estimación de Nubento, no un aviso oficial: para eso está el SMN.</p>`;
  }

  private vista(): Vista {
    const l = this.s.lugar;
    if (this.cerca && l) {
      const [x, y] = enMapa(l.lon, l.lat), r = 62;
      return { x0: x - r, x1: x + r, y0: y - r, y1: y + r };
    }
    // Las tormentas fuertes son del centro y el norte: el sur entra solo si la persona está ahí.
    return vistaDe(-76, -20.6, -46.6, l && l.lat < -42 ? -56 : -43.4);
  }
  private capa(d: Datos, v: Vista, w: number): HTMLCanvasElement {
    const k = [d.fecha, this.que, this.parte, w, v.x0, v.y0].join();
    let c = this.capas.get(k);
    if (!c) {
      if (this.capas.size > 12) this.capas.clear();
      this.capas.set(k, (c = franjas(suave(campo(d, this.que, this.parte)), suave(campoTormenta(d, this.parte)), v, w, Math.round((w * (v.y1 - v.y0)) / (v.x1 - v.x0)))));
    }
    return c;
  }

  private mapa() {
    const cv = this.host.querySelector<HTMLCanvasElement>('.mr-map')!, w = this.host.querySelector<HTMLElement>('.mr-caja')!.clientWidth, v = this.vista();
    if (!w) return;
    const h = Math.round((w * (v.y1 - v.y0)) / (v.x1 - v.x0)), dpr = Math.min(3, devicePixelRatio || 1);
    if (cv.style.height !== `${h}px`) cv.style.height = `${h}px`;
    const d = this.d;
    cv.setAttribute('aria-label', d ? `${DICHO[this.que]}, ${nombreDia(d.fecha, this.s.dia).toLowerCase()}. Las zonas están en la lista de abajo.` : 'Mapa cargando');
    const g = cv.getContext('2d')!;
    if (!d) {
      cv.width = w * dpr;
      cv.height = h * dpr;
      g.fillStyle = '#071029';
      g.fillRect(0, 0, cv.width, cv.height);
      return;
    }
    const nueva = this.capa(d, v, Math.min(900, Math.round(w * Math.min(2, dpr))));
    const s: Escena = { d, que: this.que, parte: this.parte, v, cerca: this.cerca, yo: this.s.lugar, punto: this.punto, ts: this.s.dia === 0 && this.parte === null ? this.s.severas : [], boton: !!this.s.lugar };
    const vez = ++this.turno, vieja = this.anterior;
    this.anterior = nueva;
    const cuadro = (capa: HTMLCanvasElement) => {
      cv.width = w * dpr;
      cv.height = h * dpr;
      g.scale(dpr, dpr);
      dibujar(g, w, h, s, capa);
    };
    // Al pasar de una hora a otra, las manchas se funden en vez de saltar.
    const suaviza = this.reloj && vieja && vieja !== nueva && vieja.width === nueva.width && vieja.height === nueva.height && !document.documentElement.classList.contains('no-anim') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!suaviza) return cuadro(nueva);
    const t0 = performance.now(), mez = document.createElement('canvas');
    mez.width = nueva.width;
    mez.height = nueva.height;
    const m = mez.getContext('2d')!;
    const paso = (t: number) => {
      if (vez !== this.turno) return;
      const a = Math.min(1, Math.max(0, (t - t0) / 420));
      m.globalCompositeOperation = 'copy';
      m.globalAlpha = 1 - a;
      m.drawImage(vieja, 0, 0);
      m.globalCompositeOperation = 'lighter';
      m.globalAlpha = a;
      m.drawImage(nueva, 0, 0);
      cuadro(a >= 1 ? nueva : mez);
      if (a < 1) requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
  }

  private parar() {
    clearInterval(this.reloj);
    this.reloj = 0;
  }
  private play() {
    if (this.reloj) return this.parar(), this.pintar();
    const d = this.d;
    if (!d) return;
    const ks = [0, 1, 2, 3].filter((k) => d.partes[k] && !this.pasada(k));
    if (!ks.length) return;
    let i = 0;
    this.parte = ks[0];
    this.reloj = window.setInterval(() => {
      // Se fue de la pestaña o del inicio: no seguir dibujando.
      if (!this.host.offsetParent) return this.parar();
      if (++i >= ks.length * 2) {
        this.parar();
        this.parte = null;
      } else this.parte = ks[i % ks.length];
      this.pintar();
    }, 1500);
    this.pintar();
  }

  private async tocar(p: { lon: number; lat: number }, s = this.s) {
    this.punto = p;
    const dia = s.dia, f = s.fechas[dia], lon = Math.round(p.lon * 100) / 100, lat = Math.round(p.lat * 100) / 100;
    this.fichaHtml = '<div class="mr-f"><p>Mirando ese lugar…</p></div>';
    this.pintar();
    let html = '<div class="mr-f"><p>No se pudo ver ese lugar. Probá de nuevo.</p></div>';
    try {
      const [m, l] = await Promise.all([
        fetch(`/api/modelos/punto?lon=${lon}&lat=${lat}`).then((r) => r.json() as Promise<ModelsPointResponse>),
        fetch(`/api/lugar?lat=${lat}&lon=${lon}`).then((r) => r.json() as Promise<{ lugar: { nombre: string; provincia: string } | null }>).catch(() => ({ lugar: null })),
      ]);
      const ds = m.models.flatMap((x) => x.days.filter((q) => q.date === f)), k = casilla(lon, lat), z = k < 0 ? 0 : zonas[k];
      const nombre = l.lugar ? (l.lugar.nombre === l.lugar.provincia || l.lugar.provincia === 'Ciudad Autónoma de Buenos Aires' ? l.lugar.nombre : `${l.lugar.nombre}, ${l.lugar.provincia}`) : z ? ZONAS[z - 1] : '';
      if (ds.length) {
        const ps = partesDe(ds), top = Math.max(0, ...ps.map((q) => q?.c ?? 0)), hs = top ? ps.flatMap((q, i) => (q?.c === top ? [PARTES[i].toLowerCase()] : [])) : [];
        html = `<div class="mr-f"><button type="button" class="mr-x" data-rx aria-label="Cerrar">×</button><b>${esc(nombre || 'Mar o fuera de la zona')}</b><p>${nombreDia(f, dia)}${hs.length && hs.length < 4 ? `, con más chance de tormenta a la ${hs.join(' y la ')}` : ''}</p><ul>${riesgosDe(ds)
          .map((x) => `<li class="p${x.c}">${iconoSvg(x.ico)}<span><b>${x.nombre}</b>${x.texto}</span><em>${CHANCE_TEXT[x.c]}</em></li>`)
          .join('')}</ul>${nombre ? `<button type="button" class="ini-link" data-rm="${lon}|${lat}|${esc(nombre)}">Ver todo el tiempo de este lugar</button>` : ''}</div>`;
      }
    } catch { /* queda el mensaje */ }
    // Mientras tanto pudo tocar otro lugar u otro día.
    if (this.punto !== p || this.s.dia !== dia) return;
    this.fichaHtml = html;
    this.pintar();
  }

  private click(e: Event) {
    const t = e.target as HTMLElement, de = (a: string) => t.closest<HTMLElement>(`[data-${a}]`)?.dataset[a];
    if (t.classList.contains('mr-map')) {
      const r = t.getBoundingClientRect(), v = this.vista(), m = e as MouseEvent;
      const [lon, lat] = deMapa(v.x0 + ((m.clientX - r.left) / r.width) * (v.x1 - v.x0), v.y0 + ((m.clientY - r.top) / r.height) * (v.y1 - v.y0));
      this.parar();
      return void this.tocar({ lon, lat });
    }
    const q = de('rq') as Que | undefined, h = de('rh'), z = de('rz'), m = de('rm');
    if (q) this.que = q;
    else if (h !== undefined) { this.parar(); this.parte = h === '-1' ? null : Number(h); }
    else if (de('rp') !== undefined) return this.play();
    else if (de('rc') !== undefined) this.cerca = !this.cerca;
    else if (de('rx') !== undefined) { this.punto = null; this.fichaHtml = ''; }
    else if (z) {
      const [lon, lat] = z.split(',').map(Number);
      void this.tocar({ lon, lat });
      return this.host.querySelector('.mr-caja')!.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } else if (m) { const [lon, lat, nombre] = m.split('|'); return this.c.mirar({ lon: +lon, lat: +lat, nombre }); }
    else if (de('rs') !== undefined) return void this.compartir(t.closest('button')!);
    else return;
    this.pintar();
  }

  /** Imagen vertical para redes: el mapa como está, con título, colores, zonas y fuente. Sin la ubicación de la persona. */
  private async compartir(b: HTMLButtonElement) {
    const d = this.d;
    if (!d) return;
    b.disabled = true;
    try {
      const cv = document.createElement('canvas'), g = cv.getContext('2d')!, W = 1080, H = 1350, v = this.vista();
      cv.width = W;
      cv.height = H;
      await Promise.all(['600', '700', '800'].map((p) => document.fonts.load(`${p} 40px ${LETRA}`)));
      g.fillStyle = '#0b1538';
      g.fillRect(0, 0, W, H);
      const alto = 930, vv = { ...v }, falta = ((v.x1 - v.x0) * alto) / W;
      vv.y0 = v.y1 - v.y0 > falta ? v.y0 : (v.y0 + v.y1 - falta) / 2;
      vv.y1 = vv.y0 + falta;
      g.save();
      g.translate(0, 170);
      dibujar(g, W, alto, { d, que: this.que, parte: this.parte, v: vv, cerca: this.cerca, yo: null, punto: null, ts: [] }, this.capa(d, vv, W), 2.1);
      g.restore();
      const logo = new Image();
      logo.src = `data:image/svg+xml,${encodeURIComponent(markSvg().replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" '))}`;
      await logo.decode();
      g.drawImage(logo, 40, 34, 104, 104);
      const txt = (s: string, x: number, y: number, t: number, p = 600, c = '#fff', max = W) => { g.font = `${p} ${t}px ${LETRA}`; g.fillStyle = c; g.textBaseline = 'alphabetic'; g.fillText(s, x, y, max); return g.measureText(s).width; };
      const dia = new Date(`${d.fecha}T12:00:00Z`).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
      txt(DICHO[this.que], 168, 84, 50, 800, '#fff', W - 200);
      txt(`${dia[0].toUpperCase()}${dia.slice(1)}${this.parte === null ? '' : `, ${PARTES[this.parte].toLowerCase()} (${HORAS[this.parte]} h)`}`, 168, 130, 32, 600, '#b9c6ea', W - 200);
      if (VALOR[this.que]) { g.textAlign = 'right'; txt(VALOR[this.que]!, W - 40, 1148, 25, 600, '#b9c6ea'); g.textAlign = 'left'; }
      let x = 40;
      for (const [n, c] of [['Alta', 3], ['Media', 2], ['Baja', 1], ['Comunes', 0]] as const) {
        g.fillStyle = css(COL[c]);
        g.beginPath();
        g.roundRect(x, 1124, 28, 28, 8);
        g.fill();
        x += 40 + txt(n, x + 40, 1148, 29) + 34;
      }
      const zs = resumenZonas(d, this.que, this.parte, zonas, ZONAS).slice(0, 2);
      zs.forEach((z, i) => {
        g.fillStyle = css(COL[z.c as Chance]);
        g.beginPath();
        g.arc(54, 1190 + i * 44, 10, 0, 7);
        g.fill();
        txt(`${nombreZona(z)}: ${dichoZona(z)}`, 78, 1200 + i * 44, 30, 600, '#fff', W - 118);
      });
      if (!zs.length) txt('Ninguna zona llega a probabilidad media.', 40, 1200, 30);
      txt('nubento.online', 40, 1312, 38, 800);
      g.textAlign = 'right';
      txt(`Estimación con ${d.modelos.map((m) => m.nombre).join(', ')}.`, W - 40, 1290, 24, 600, '#b9c6ea');
      txt('No es un aviso oficial: seguí siempre al SMN.', W - 40, 1322, 24, 600, '#b9c6ea');
      const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png'));
      if (blob) await deliver(blob, `nubento-riesgo-${d.fecha}.png`);
    } finally {
      b.disabled = false;
    }
  }
}
