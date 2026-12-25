/**
 * El cielo y las tormentas en 3D (docs/tormentas-3d.md): el cielo de tu lugar, con todas las nubes que hay cerca, y
 * las nubes en 3D de todo el mapa, para volar entre ellas y bajar hasta el suelo. Lo de la brújula no sale del celular.
 */
import { armarCielo, arriba, enDireccion, relieveMedido, vecinas, type Cielo, type Toque } from '../../shared/cielo-nubes.ts';
import { rumbo } from '../../shared/estaciones.ts';
import { rainWord, rrValue } from '../../shared/lluvia.ts';
import { PERFIL, PERFIL_H, PERFIL_W, TECHO, type Rayos3D } from '../../shared/mapa3d.ts';
import { MOV_H, MOV_W } from '../../shared/movimiento.ts';
import { NUBE, type NubeId } from '../../shared/nubes.ts';
import { SAFE_KM, type LongFlashesResponse, type LongFlashMark } from '../../shared/rayos.ts';
import { aKm, altoVisto, enderezar, punos, relieve, type RelieveResponse } from '../../shared/relieve.ts';
import { SAT_REGION, irEnhanced, satCode } from '../../shared/satelite.ts';
import type { Astro } from '../inicio/astro.ts';
import { colores } from '../inicio/cielo.ts';
import { NUBENTO_PALETTES, colorAt } from '../capas/paletas.ts';
import { densidad, liviano } from '../map/fluidez.ts';
import { FONDOS, miniatura, traerFondo, type Fondo } from './fondos.ts';
import { claveZona, zonaDe } from './zona.ts';
import { deliver } from '../ui/entregar.ts';
import { markSvg } from '../ui/marca.ts';
import { ICO, trazo } from '../ui/salida.ts';
import { Dibujo, desdeOjo, matriz, proyectar, type Caja, type Escena, type Lamina, type V3, type Vista } from './gl.ts';
import { Destellos, alcance, type Rayo, CADA_MEGA, horaViva } from './destellos.ts';
import { guia, marcar, vista } from './guia.ts';
import { Region } from './region.ts';
import { Sensores } from './sensores.ts';
import { Suelo } from './suelo.ts';
import { CAMPO, CERCA_KM, CIUDADES, SUELO_KM, acercar, alCentro, arrastrar, correr, elevar, enSuelo, estirar, girar, limitar, mirando, nivel, todo, velocidad, viaje, volar, type Ojo } from './vuelo.ts';
import { lejosDe, llega, type Aire } from './vista.ts';
import './tresd.css';

export type Modo = 'cielo' | 'nubes';
export interface Abrir {
  modo: Modo;
  lon: number;
  lat: number;
  /** El lugar de la persona, para el aviso de rayos cerca. */
  yo?: { lon: number; lat: number } | null;
  /** Hacia dónde está la tormenta que se quiere ver (grados), si se entró por ella. */
  hacia?: number;
}

const RAD = Math.PI / 180;
const IC = {
  cielo: '<path d="M3 18.500h18"/><path d="M8 14.500h8.500a3 3 0 0 0 .3-6 4.600 4.600 0 0 0-8.800-.6A3.300 3.300 0 0 0 8 14.500z"/>',
  nubes: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z"/><path d="M4 7.500l8 4.500 8-4.500M12 12v9"/>',
};
const SOL = '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M5.600 18.400L7 17M17 7l1.400-1.400"/>', LUNA = '<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z"/>';
/** Con menos de esto de ancho (km), el piso lleva lo que hay en cada lugar y no usa las luces vistas del espacio, que son muy gruesas. */
const CERQUITA = 24;
const NOMBRE: Record<Modo, string> = { cielo: 'Cielo', nubes: 'Nubes 3D' };
/** Color de la bolita: alta, media, baja o de tormenta. */
const COLOR: Record<NubeId, string> = { ci: '#9ed0ff', cs: '#9ed0ff', yu: '#ffb35c', cb: '#ff6b5e', ac: '#c9b8ff', as: '#c9b8ff', ns: '#8fa6c9', cu: '#ffffff', sc: '#d6dde8', st: '#d6dde8' };
const coma = (n: number, d = 0) => n.toFixed(d).replace('.', ',');
const km = (n: number) => (n < 1 ? 'a menos de 1 km' : `a ${coma(n < 20 ? Math.round(n) : Math.round(n / 5) * 5)} km`);
const kmAlto = (h: number) => (h < 1 ? `${Math.round(h * 10) * 100} m` : `${coma(h, h < 10 ? 1 : 0)} km`);
const hhmm = (t: number) => new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
const lim = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rgb = (s: string) => (s.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map((x) => Number(x) / 255) as V3;
const CAJA: Caja = { w: SAT_REGION.w, s: SAT_REGION.s, e: SAT_REGION.e, n: SAT_REGION.n };
const suspiro = () => new Promise((r) => setTimeout(r));

interface Cartel {
  /** Km desde el centro del recorte (cielo) o lugar en grados (nubes); z, alto en km. */
  p: V3;
  html: string;
  clase: string;
  prio: number;
  toque?: Toque & { az: number; alt: number; x: number; y: number; rayos?: number; tapada?: boolean };
}
interface Datos { r: RelieveResponse; caja: Caja; lamina: Lamina; max: Float32Array; cielo: Cielo | null; rayos: { x: number; y: number; t: number }[] }
/** Qué foto del suelo hay puesta en cada piso. */
interface Puesto { lon: number; lat: number; ancho: number }

/** De km y grados a los cuatro bytes que lee la placa de video (shared/mapa3d.ts). */
const empacar = (d: Float32Array) => Uint8Array.from(d, (v, k) => Math.max(0, Math.min(255, Math.round(k % 4 < 2 ? (v * 255) / TECHO : k % 4 === 2 ? satCode(v * 100 + 273.15) : v * 255))));

let abierta: TresD | null = null;
export function abrirTresD(a: Abrir) {
  abierta?.cerrar();
  abierta = new TresD(a);
}

/** Los colores de la lluvia del mapa, uno por código. */
const PAL = NUBENTO_PALETTES.find((p) => p.id === 'nb-lluvia')!;
const PALETA_LLUVIA = Uint8Array.from(Array.from({ length: 256 }, (_, c) => colorAt(PAL.stops, Math.max(0.1, rrValue(Math.max(2, c))) * PAL.scale) ?? [198, 233, 245, 255]).flat());
const GRAD_LLUVIA = [2, 6, 12, 25, 50, 100].map((v) => `rgb(${colorAt(PAL.stops, v * PAL.scale)!.slice(0, 3).map(Math.round).join(' ')})`).join(',');
/** Los 0 °C, con la altura de los −20 °C y 6,5 °C por km. */
const cero = (h20: number) => Math.max(0.3, h20 / 1000 - 3.1);

const VER = '<!--ver-->';
/** Desde dónde se mira una tormenta (km): de costado y apenas por encima del tope, para que se note lo alta que es. */
const LEJOS = 165, ALTO = 74;
/** Los paneles tapan la parte de abajo: se mira un poco más bajo para que lo elegido quede en lo que se ve. */
const encima = (o: Ojo, g: number): Ojo => ({ ...o, alt: o.alt - (innerHeight > innerWidth ? g : g / 2) });

/** Píxeles por grado en la cinta de la brújula. */
const GRADO_PX = 1.7;

class TresD {
  private el = document.createElement('div');
  private modo: Modo;
  private a: Abrir;
  private dib: Dibujo | null = null;
  private d: Datos | null = null;
  /** Los datos del cielo (con altura medida) y los de la tormenta (con historia) son dos pedidos distintos. */
  private guardados = new Map<string, Promise<Datos>>();
  private astro: Astro | null = null;
  private v: Vista = { ojo: [0, 0, SUELO_KM], az: 0, alt: 14, fov: 62, ex: 1 };
  // ---- volar (Nubes 3D) ----
  private reg: Region | null = null;
  private abriendo: Promise<Region> | null = null;
  private suelo: Suelo | null = null;
  private o: Ojo = todo(0.5);
  private viaje: { a: Ojo; b: Ojo; t: number; ms: number } | null = null;
  /** Palanca (−1 a 1: derecha y adelante) y botones de altura (−1 baja, 1 sube). */
  private palanca = [0, 0];
  private sube = 0;
  private abajo = false;
  private puestos: (Puesto | null)[] = [null, null, null];
  private sacando = false;
  private armadoEn: Ojo = { ...this.o };
  private cargando = '';
  private carteles: Cartel[] = [];
  private sensor: Sensores | null = null;
  /** El paisaje elegido a mano en Cielo. null: el que va con la zona. */
  private tema: Fondo | null;
  private zona: Fondo | null = null;
  private eligiendo = false;
  /** Paisaje pedido, el que ya está cargado, y si el que se ve es el que va acá. */
  private pide = '';
  private puesto: Fondo | null = null;
  private bien = false;
  private sinFoto = false;
  /** De día o de noche a mano. null: según la hora. */
  private luz: 'dia' | 'noche' | null = null;
  /** Hacia dónde está girando sola la mirada (Cielo). */
  private va: { az: number; alt: number } | null = null;
  private pedido = 0;
  private antes = 0;
  private i = 0;
  private anda = false;
  private color = 1;
  private cardinales = true;
  private movido = 0;
  private ult = 0;
  private espera = 0;
  private elegido: Cartel | null = null;
  private lentos = 0;
  private escala = 1;
  /** Rayos con su recorrido, por imagen; los megarrayos de las últimas horas, y lo que se está viendo ahora. */
  private formas = new Map<number, Rayos3D | null>();
  private megas: LongFlashMark[] = [];
  private des = new Destellos((lon, lat) => { const h = this.h20(lon, lat) / 1000; return { h, tope: Math.max(this.tope(lon, lat), h + 1.5) }; });
  /** Cuándo sale el próximo megarrayo en vivo (s) y cuál le toca. */
  private sale = 0;
  private cual = 0;
  /** La persona ya giró la cámara: no se la vuelve a acomodar sola. */
  private libre = false;
  /** Lo que sigue girando al soltar el dedo (píxeles por segundo). */
  private envion = [0, 0];
  /** «Núcleos»: 0 apagado, 1 prendido; `ve` va de uno al otro de a poco. */
  private dentro = 0;
  private ve = 0;
  private turno = 0;
  private quieto = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('no-anim');
  private volver = document.activeElement as HTMLElement | null;

  constructor(a: Abrir) {
    this.a = a;
    this.modo = a.modo;
    const g = localStorage.getItem('nb.td.fondo');
    this.tema = g && g in FONDOS ? (g as Fondo) : null;
    this.el.className = 'td';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', 'El cielo en 3D');
    this.el.tabIndex = -1;
    this.el.innerHTML = `<canvas class="td-c"></canvas><div class="td-ls"></div><div class="td-megas"></div><i class="td-mira" hidden></i>
      <div class="td-top"><button type="button" class="td-b" data-t="x" aria-label="Cerrar">✕</button><div class="td-med"><div class="td-rumbo" aria-live="off"></div><button type="button" class="td-cinta" data-t="norte" aria-label="Brújula"><div>${Array.from({ length: 25 }, (_, k) => `<b${k % 8 === 4 ? ' class="td-n"' : ''} style="left:${(k * 45 - 180) * GRADO_PX}px">${['S', 'SO', 'O', 'NO', 'N', 'NE', 'E', 'SE'][k % 8]}</b>`).join('')}</div></button></div><div class="td-der"><button type="button" class="td-b" data-t="foto" aria-label="Guardar una foto">${trazo(ICO.bajar, 21)}</button><button type="button" class="td-b" data-t="guia" aria-label="Cómo se usa">?</button><button type="button" class="td-b" data-t="luz" aria-label="Ver de noche">${trazo(LUNA, 21)}</button></div></div>
      <div class="td-aviso" role="status" hidden></div>
      <div class="td-intro" hidden></div><div class="td-guia" hidden></div>
      <div class="td-palanca" hidden><i></i></div>
      <div class="td-alza" hidden><button type="button" data-z="1" aria-label="Subir">${trazo('<path d="M12 19V5M6 11l6-6 6 6"/>', 22)}</button><button type="button" data-z="-1" aria-label="Bajar">${trazo('<path d="M12 5v14M6 13l6 6 6-6"/>', 22)}</button></div>
      <div class="td-ab"><div class="td-cerca" role="list" aria-label="Nubes que tenés cerca"></div><div class="td-ctl"></div><div class="td-ficha"></div><p class="td-fte"></p>
        <div class="td-tabs" role="tablist">${(Object.keys(NOMBRE) as Modo[]).map((m) => `<button type="button" role="tab" data-m="${m}">${trazo(IC[m], 22)}<span>${NOMBRE[m]}</span></button>`).join('')}</div></div>`;
    document.body.append(this.el);
    document.documentElement.classList.add('con-td');
    history.pushState({ ...(history.state as object | null), td: true }, '');
    addEventListener('popstate', this.atras);
    addEventListener('resize', this.medir);
    document.addEventListener('visibilitychange', this.visible);
    this.el.addEventListener('click', this.click);
    this.el.addEventListener('keydown', this.tecla);
    this.el.addEventListener('input', (e) => { const t = e.target as HTMLInputElement; if (t.dataset.t === 'barra') { this.anda = false; this.i = Number(t.value); this.controles(); this.pedir(); } });
    this.gestos();
    this.mandos();
    this.el.focus();
    try {
      this.dib = new Dibujo(this.q('canvas'));
      if (liviano()) Object.assign(this.dib, { puntos: 60_000, pasos: 44 });
      this.dib.colores(Uint8Array.from({ length: 256 * 4 }, (_, k) => { const c = irEnhanced(-110 + ((k >> 2) / 255) * 140); return k % 4 === 3 ? 255 : c[3] ? c[k % 4] : [205, 214, 226][k % 4]; }));
      this.dib.coloresLluvia(PALETA_LLUVIA);
      this.dib.listo = () => this.pedir();
    } catch (e) {
      console.warn(e);
      this.aviso('Este celular no puede dibujar en 3D. Probá con otro navegador.');
    }
    this.medir();
    void this.ir(a.modo);
  }

  private q<T extends HTMLElement>(s: string) {
    return this.el.querySelector<T>(s)! as T & HTMLCanvasElement;
  }
  private aviso(t: string | null, tocar = '') {
    const a = this.q('.td-aviso');
    a.hidden = !t;
    a.dataset.t = tocar;
    a.textContent = t ?? '';
  }

  // ---------- datos ----------
  private traer(lon: number, lat: number): Promise<Datos> {
    const k = `${lon.toFixed(1)},${lat.toFixed(1)}`;
    let p = this.guardados.get(k);
    if (!p) {
      p = this.pedirDatos(lon, lat);
      p.catch(() => this.guardados.delete(k));
      this.guardados.set(k, p);
    }
    return p;
  }
  private async pedirDatos(lon: number, lat: number): Promise<Datos> {
    // Alcanza con saber la zona: el lugar exacto no sale del celular.
    const f = await fetch(`/api/satelite/relieve?lon=${lon.toFixed(1)}&lat=${lat.toFixed(1)}&km=300&cielo=1`);
    if (!f.ok) throw new Error(f.status === 400 ? 'Ese lugar queda fuera de lo que cubre el satélite de Nubento.' : 'El satélite todavía no mandó la imagen. Probá en un rato.');
    const r = (await f.json()) as RelieveResponse, q = r.cuadros.at(-1)!, cod = bytes(q.ir), x = relieve(cod, r, q.n);
    let datos = x.datos, c: Cielo | null = null;
    await suspiro();
    if (r.nubes) {
      const alt = bytes(r.nubes.alto), tau = bytes(r.nubes.tau);
      datos = relieveMedido(cod, r, q.n, alt, tau);
      c = armarCielo(r, q.n, alt, tau);
    }
    const kx = 111.32 * Math.cos(r.lat * RAD), rayos = Array.from({ length: r.rayos.length / 3 }, (_, k) => ({ x: (r.rayos[k * 3] / 100) * kx, y: (r.rayos[k * 3 + 1] / 100) * 111.32, t: r.rayos[k * 3 + 2] }));
    const w = r.w - r.step / 2, n = r.nn + r.step / 2;
    const mm = r.lluvia && bytes(r.lluvia.mm), ni = r.lluvia && bytes(r.lluvia.nieve), ll = mm && ni ? { W: r.W, H: r.H, d: Uint8Array.from({ length: mm.length * 2 }, (_, k) => (k % 2 ? ni : mm)[k >> 1]) } : null;
    void this.traerFormas(r.cuadros.at(-1)!.t);
    return { r, caja: { w, n, e: w + r.W * r.step, s: n - r.H * r.step }, lamina: { W: r.W, H: r.H, d: empacar(enderezar(datos, r)), ll }, max: x.max, cielo: c, rayos: rayos.sort((a, b) => a.t - b.t) };
  }
  private async traerFormas(t: number) {
    if (this.quieto || this.formas.has(t)) return;
    this.formas.set(t, null);
    if (!this.megas.length) void fetch('/api/rayos/largos?min=180').then((r) => (r.ok ? r.json() : null)).then((x: LongFlashesResponse | null) => { if (x) this.megas = x.flashes.filter((f) => f.km >= x.megaKm && f.pts?.length); }).catch(() => undefined);
    const x = (await fetch(`/api/satelite/mapa3d/rayos?t=${t}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)) as Rayos3D | null;
    if (x) this.formas.set(t, x);
    else this.formas.delete(t);
  }
  private region(): Promise<Region> {
    return (this.abriendo ??= (async () => {
      const r = new Region();
      try {
        await r.abrir();
      } catch (e) {
        r.cerrar();
        this.abriendo = null;
        throw e;
      }
      if (!this.el.isConnected) r.cerrar();
      void this.traerFormas(r.cuadros.at(-1)!.t);
      return (this.reg = r);
    })());
  }

  // ---------- modos ----------
  private async ir(m: Modo) {
    const n = ++this.turno;
    this.modo = m;
    this.elegido = null;
    this.el.dataset.modo = m;
    this.q('.td-intro').hidden = this.q('.td-guia').hidden = true;
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-m]')) b.setAttribute('aria-selected', String(b.dataset.m === m));
    if (m === 'nubes') this.apagarSensor();
    const vuela = m === 'nubes';
    this.pide = '';
    this.bien = false;
    if (!vuela) void this.paisaje();
    this.q('.td-mira').hidden = vuela;
    this.q('.td-palanca').hidden = this.q('.td-alza').hidden = !vuela;
    this.q('.td-ficha').innerHTML = this.ultima = (vuela ? this.reg : this.d) ? '' : '<p class="td-carga">Buscando las nubes en el satélite…</p>';
    this.viaje = null;
    this.anda = false;
    this.des.borrar();
    if (!vuela) Object.assign(this.v, { ojo: [this.a.lon, this.a.lat, SUELO_KM], ex: 1, giro: 0, fov: 62 });
    this.aviso(null);
    this.armar();
    this.controles();
    this.pedir();
    void this.elSol();
    if (!vista(m)) this.mostrarGuia();
    try {
      if (vuela) await this.volar(n);
      else {
        const d = await this.traer(this.a.lon, this.a.lat);
        if (n !== this.turno) return;
        this.d = d;
        if (this.dib) this.dib.lejos = lejosDe(0);
        this.dib?.poner(d.caja, [d.lamina], 0.1);
        this.i = 0;
        this.pisos();
        if (!this.sensor) this.mirarAlgo();
        this.cuidado();
      }
      if (n !== this.turno) return;
      this.armar();
      this.controles();
      this.pedir();
    } catch (e) {
      if (n === this.turno) this.q('.td-ficha').innerHTML = this.ultima = `<p class="td-carga">${(e as Error).message}</p>`;
    }
  }
  /** El Sol de ahora o, si se eligió a mano, uno de día o de noche. */
  private get sol(): { alt: number; az: number } {
    const s = this.astro?.sol ?? { alt: 40, az: 330 };
    return this.luz === 'dia' ? { alt: 40, az: 330 } : this.luz === 'noche' ? { alt: -20, az: s.az } : s;
  }
  private get noche() { return this.sol.alt < -4; }
  /** El paisaje del suelo: en Cielo, el elegido o el de la zona; en Nubes 3D, siempre el del lugar donde se baja. Si no se puede traer, queda el suelo dibujado. */
  private async paisaje() {
    const mano = this.modo === 'cielo' ? this.tema : null, o = this.modo === 'cielo' ? this.a : this.o, k = mano ?? claveZona(o.lon, o.lat);
    if (!this.dib || this.pide === k) return;
    this.pide = k;
    const f = mano ?? (await zonaDe(o.lon, o.lat));
    if (this.modo === 'cielo' && !mano && this.zona !== f) { this.zona = f; if (this.eligiendo) this.controles(); }
    if (this.pide !== k) return;
    try {
      if (this.puesto !== f) {
        const img = await traerFondo(f, liviano() || innerWidth < 900);
        if (this.pide === k && this.el.isConnected) { this.dib.fondo(img, FONDOS[f]); this.puesto = f; }
        img.close();
      }
      if (this.pide !== k) return;
      this.bien = true;
    } catch {
      if (this.pide !== k) return;
      this.bien = false;
      this.sinFoto = true;
      this.pisos();
    }
    this.pedir();
  }
  private cambiarLuz() {
    const va = this.noche ? 'dia' : 'noche';
    this.luz = null;
    // Si coincide con la hora de verdad, vuelve a seguirla sola.
    if (this.noche !== (va === 'noche')) this.luz = va;
    this.alumbrar();
  }
  private alumbrar() {
    const b = this.q('[data-t=luz]'), n = this.noche;
    b.innerHTML = trazo(n ? SOL : LUNA, 21);
    b.setAttribute('aria-label', n ? 'Ver de día' : 'Ver de noche');
    if (this.suelo && this.suelo.noche !== n) { this.suelo.noche = n; this.puestos = this.puestos.map((p, k) => (k === 2 && p && p.ancho < CERQUITA ? p : null)); }
    this.pisos();
    this.armar();
    this.controles();
    this.pedir();
  }
  private async elSol() {
    if (this.astro) return;
    this.astro = await import('../inicio/astro.ts').then((m) => m.calcular(this.a.lat, this.a.lon, Date.now())).catch(() => null);
    this.alumbrar();
  }

  // ---------- volar por el mapa ----------
  private async volar(n: number) {
    const lejos = todo(innerWidth / innerHeight), nuevo = !this.reg;
    if (nuevo) this.o = lejos;
    this.dib?.poner(CAJA, [], 0.03);
    this.pisos();
    const r = await this.region();
    if (n !== this.turno) return;
    this.ponerRegion(r);
    this.i = r.cuadros.length - 1;
    // Primero todo el mapa y enseguida se acerca a tu zona, desde bien arriba.
    if (nuevo) this.ir_a(mirando(this.a.lon, this.a.lat, this.a.hacia === undefined ? 0 : this.o.az, 330, 300), 2600);
  }
  private ponerRegion(r: Region) {
    this.dib?.poner(CAJA, r.cuadros, 0.03);
    if (r.mov) this.dib?.mov(r.mov, MOV_W, MOV_H);
  }
  private ir_a(b: Ojo, ms = 1600) {
    this.libre = false;
    this.envion = [0, 0];
    if (this.quieto) this.o = b;
    else this.viaje = { a: { ...this.o }, b, t: 0, ms };
    this.pedir();
  }
  /** Fotos del suelo: toda la zona una vez, y las de cerca cada vez que el ojo se va de lo que cubren. */
  private pisos() {
    if (this.sacando || !this.dib) return;
    if (this.modo === 'cielo' && !this.sinFoto) return;
    const vuela = this.modo === 'nubes', o: Ojo = vuela ? this.o : { lon: this.a.lon, lat: this.a.lat, z: SUELO_KM, az: 0, alt: 0 }, h = vuela ? Math.min(alCentro(o), o.z * 2.5 + 3) : 0, c = { ...o };
    const quiero: (Puesto | null)[] = [{ lon: -61.5, lat: -38, ancho: 6100 }, null, null];
    for (const [k, veces, min, max] of [[1, 9, 170, 4500], [2, 2.3, 15, 3200]]) {
      const ancho = Math.max(min, o.z * veces);
      if (ancho > max) continue;
      Object.assign(c, o);
      correr(c, Math.min(h, ancho * 0.3), 0);
      quiero[k] = { lon: c.lon, lat: c.lat, ancho };
    }
    const k = [0, 2, 1].find((k) => {
      const q = quiero[k], p = this.puestos[k];
      return q && (!p || q.ancho / p.ancho > 1.6 || p.ancho / q.ancho > 1.6 || Math.hypot(...desdeOjo([p.lon, p.lat, 0], q.lon, q.lat)) > p.ancho * 0.17);
    });
    if (k === undefined) return;
    const q = quiero[k]!;
    this.sacando = true;
    if (!this.suelo) (this.suelo = new Suelo(liviano() ? 768 : 1024)).noche = this.noche;
    void this.suelo.foto(q.lon, q.lat, q.ancho, (img, caja, noche) => {
      this.dib?.piso(k, img, caja, noche);
      this.puestos[k] = q.ancho >= CERQUITA && noche !== this.noche ? null : q;
    }, k === 2 && q.ancho < CERQUITA ? (img) => this.dib?.tipos(img) : undefined).then(() => { this.sacando = false; this.pedir(); this.pisos(); }, () => { this.sacando = false; });
  }
  private async historia(): Promise<boolean> {
    const r = this.reg!;
    if (r.tieneHistoria) return true;
    if (this.cargando) return false;
    const di = (t: string) => { this.cargando = t; this.controles(); };
    di('Bajando…');
    try {
      await r.historia((k) => di(`Bajando ${Math.round(k * 100)} %`));
      if (this.reg !== r || this.modo !== 'nubes') return false;
      this.ponerRegion(r);
      this.i = 0;
      return true;
    } catch (e) {
      this.aviso((e as Error).message);
      setTimeout(() => this.aviso(null), 4000);
      return false;
    } finally {
      di('');
    }
  }

  /** Dónde queda el lugar elegido, en km desde el centro de la maqueta (que está redondeado). */
  private casa(): [number, number] {
    return this.d ? aKm(this.d.r, this.a.lon, this.a.lat) : [0, 0];
  }

  private mostrarGuia() {
    const g = this.q('.td-guia');
    g.innerHTML = guia(this.modo);
    g.hidden = false;
    g.querySelector('button')!.focus();
  }
  private cerrarGuia() {
    this.q('.td-guia').hidden = true;
    marcar(this.modo);
  }
  /** Falta el permiso de los sensores: un botón grande, porque solo se puede pedir con un toque. `otra`: ya se probó y no quiso. */
  private pedirSensores(otra: boolean) {
    const i = this.q('.td-intro');
    if (!i.hidden || !this.q('.td-guia').hidden) return;
    i.hidden = false;
    i.innerHTML = otra ? `<h2>Los sensores están bloqueados</h2><p>Tocá el ícono que está al lado de la dirección de la web, entrá a «Permisos», permití los sensores de movimiento y probá de nuevo.</p><button type="button" class="td-si" data-t="sensores">Probar de nuevo</button><button type="button" class="td-no" data-t="sin">Seguir sin brújula</button>`
      : `<h2>Falta la brújula</h2><p>Para saber hacia dónde apuntás, el celular necesita tu permiso.</p><button type="button" class="td-si" data-t="sensores">Activar la brújula</button><button type="button" class="td-no" data-t="sin">Seguir sin brújula</button>`;
  }
  /** Prende la brújula. Tiene que llamarse en el mismo toque. Si no llega nada, dice qué falta. `otra`: la persona ya tocó «Activar». */
  private async orientar(otra = false) {
    this.sensor?.apagar();
    const s: Sensores = (this.sensor = new Sensores(this.a.lon, this.a.lat, () => { if (!s.avisado) this.brujulaLista(s); this.pedir(); }));
    const si = await s.prender();
    let quedan = si ? 6 : 2;
    const v = setInterval(() => {
      if (this.sensor !== s || s.mira || !this.el.isConnected) return clearInterval(v);
      // Con un cartel de permiso abierto el celular no manda nada: ese tiempo no cuenta.
      if (!document.hasFocus() || document.hidden || --quedan > 0) return;
      clearInterval(v);
      if (!si) this.pedirSensores(otra);
      else this.aviso('Este equipo no tiene brújula: arrastrá con el dedo para mirar.');
    }, 700);
  }
  private brujulaLista(s: Sensores) {
    s.avisado = true;
    this.aviso(null);
    if (this.q('.td-intro [data-t=sensores]')) this.q('.td-intro').hidden = true;
    // El norte puede tardar un momento más que el movimiento.
    setTimeout(() => {
      if (this.sensor !== s) return;
      if (s.estado === 'sinNorte') this.aviso('Tu celular no dice dónde está el norte: tocá «Calibrar» o arrastrá hasta que coincida.');
      else if (s.estado === 'inclinacion') this.aviso('Tu celular no tiene brújula: arrastrá con el dedo para girar.');
      else this.cuidado();
    }, 2500);
    this.controles();
  }
  /** Con algo que se sabe dónde está, la brújula queda justa. */
  private calibrar() {
    const a = this.astro, n = a && a.sol.alt > 3 ? 'en el Sol, sin mirarlo directo' : a && a.luna.alt > 5 ? 'en la Luna' : '';
    if (n && this.sensor?.mira) this.aviso(`Poné el círculo del medio justo ${n}, y tocá acá.`, 'centrar');
    else { this.aviso('Mové el celular haciendo un ocho en el aire. Si sigue corrido, arrastrá con el dedo hasta que coincida.'); setTimeout(() => this.aviso(null), 8000); }
  }
  private centrar() {
    const a = this.astro, s = this.sensor;
    this.aviso(null);
    if (!a || !s?.mira) return;
    s.ajuste += (a.sol.alt > 3 ? a.sol.az : a.luna.az) - s.mira.az;
    this.aviso('Listo, quedó calibrada.');
    setTimeout(() => this.aviso(null), 2500);
  }
  private apagarSensor() {
    this.sensor?.apagar();
    this.sensor = null;
    this.v.giro = 0;
  }
  private cuidado() {
    const y = this.a.yo, d = this.d;
    if (!y || !d || this.modo === 'nubes') return;
    const [x0, y0] = aKm(d.r, y.lon, y.lat), fin = (d.r.cuadros.at(-1)!.t - d.r.desde) / 1000 - 300;
    // No tapa algo que hay que tocar.
    if (this.q('.td-aviso').dataset.t && !this.q('.td-aviso').hidden) return;
    if (d.rayos.some((q) => q.t > fin && Math.hypot(q.x - x0, q.y - y0) < SAFE_KM)) this.aviso(`Hay rayos a menos de ${SAFE_KM} km: miralo desde adentro.`);
  }

  /** Al entrar se mira a lo más interesante: la tormenta que más alto se ve; si no hay, al norte. */
  private mirarAlgo() {
    const d = this.d!, cs = d.cielo ? vecinas(d.cielo, d.r.cuadros.at(-1)!.n, d.max) : [], t = cs.filter((c) => c.tipo === 'cb').sort((a, b) => b.alt - a.alt)[0] ?? cs.filter((c) => !c.tapada).sort((a, b) => a.d - b.d)[0];
    Object.assign(this.v, { az: this.a.hacia ?? t?.az ?? 0, alt: this.a.hacia === undefined && t ? lim(t.alt, 4, 24) : 7 });
  }

  // ---------- carteles ----------
  private armar() {
    const d = this.d, out: Cartel[] = [], poner = (p: V3, html: string, clase: string, prio: number, toque?: Cartel['toque']) => out.push({ p, html, clase, prio, toque });
    const cielo = this.modo !== 'nubes', antes = this.elegido?.toque;
    if (!cielo) this.nombrar(poner);
    else if (d?.cielo) {
      for (const n of vecinas(d.cielo, d.r.cuadros.at(-1)!.n, d.max))
        poner([n.x, n.y, n.tipo === 'cb' ? n.techo * 0.8 : (n.techo + n.piso) / 2], `<b><i style="background:${COLOR[n.tipo]}"></i>${NUBE[n.tipo].nombre}</b><span>${kmAlto(n.techo)} de alto · ${km(n.d)}</span>`, n.tapada ? 'tapada' : n.tipo, n.tipo === 'cb' ? 60 - n.d / 10 : 20 - n.d / 20 - (n.tapada ? 12 : 0), n);
    }
    if (cielo) {
      const [x, y] = this.casa(), lejos = (az: number, alt: number): V3 => [x + Math.sin(az * RAD) * Math.cos(alt * RAD) * 1e4, y + Math.cos(az * RAD) * Math.cos(alt * RAD) * 1e4, Math.sin(alt * RAD) * 1e4];
      if (this.cardinales) for (let k = 0; k < 8; k++) poner(lejos(k * 45, 0), `<b>${['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][k]}</b>`, 'card', 80);
      const s = this.luz ? null : this.astro;
      if (s) {
        if (s.sol.alt > -1) poner(lejos(s.sol.az, s.sol.alt), '<i class="sol"></i><b>Sol</b>', 'astro', 70);
        if (s.luna.alt > 0) poner(lejos(s.luna.az, s.luna.alt), '<i class="luna"></i><b>Luna</b>', 'astro', 65);
        if (s.sol.alt < -5) for (const p of s.planetas) if (p.alt > 3 && p.mag < 2) poner(lejos(p.az, p.alt), `<i class="pla"></i><b>${p.nombre}</b>`, 'astro', 30);
      }
    }
    this.carteles = out.sort((a, b) => b.prio - a.prio);
    this.va = null;
    // La que estaba elegida sigue elegida, aunque los carteles sean otros.
    if (antes) this.elegido = this.carteles.find((c) => c.toque && c.toque.tipo === antes.tipo && Math.hypot(c.toque.x - antes.x, c.toque.y - antes.y) < (cielo ? 5 : 0.15)) ?? null;
    this.q('.td-ls').innerHTML = this.carteles.map((c, k) => `<${c.toque ? 'button type="button"' : 'div'} class="td-l td-${c.clase}" data-k="${k}">${c.html}</${c.toque ? 'button' : 'div'}>`).join('');
    this.listar();
  }
  /** Volando: las tormentas y nubes que quedan cerca de lo que se mira, y las ciudades para ubicarse. */
  private nombrar(poner: (p: V3, html: string, clase: string, prio: number, toque?: Cartel['toque']) => void) {
    const o = this.o, r = this.reg, foco = { ...o };
    this.armadoEn = { ...o };
    correr(foco, alCentro(o), 0);
    const f: V3 = [foco.lon, foco.lat, 0], radio = Math.max(160, o.z * 1.7), lejosDe = (lon: number, lat: number) => Math.min(Math.hypot(...desdeOjo(f, lon, lat)), Math.hypot(...desdeOjo([o.lon, o.lat, 0], lon, lat)));
    for (const [nombre, lon, lat, n] of CIUDADES) if (n <= nivel(o.z) && lejosDe(lon, lat) < radio * 1.6) poner([lon, lat, 0], `<b>${nombre}</b>`, 'ciu', 4 - n);
    if (this.a.yo) poner([this.a.yo.lon, this.a.yo.lat, 0], '<b>Vos</b>', 'yo', 90);
    const q = r?.cuadros[Math.round(this.i)];
    if (!r || !q) return;
    const vistos: [number, number][] = [], junto = (lon: number, lat: number, km: number) => vistos.some(([a, b]) => Math.hypot(...desdeOjo([a, b, 0], lon, lat)) < km), sep = Math.max(35, o.z * 0.09);
    for (const [k, [lon, lat, , pm]] of [...q.n.entries()].sort((a, b) => b[1][3] - a[1][3])) {
      // En la orilla de la imagen la nube queda cortada: no se nombra.
      const orilla = Math.min(lon - CAJA.w, CAJA.e - lon, lat - CAJA.s, CAJA.n - lat) < 0.8;
      if (orilla || lejosDe(lon, lat) > radio * 1.5 || junto(lon, lat, sep)) continue;
      vistos.push([lon, lat]);
      const h = q.topes[k];
      poner([lon, lat, h + 1.5], `<b><i style="background:${COLOR.cb}"></i>Tormenta</b><span>${kmAlto(h)} · ${pm >= 0.5 ? `${Math.round(pm)} ${Math.round(pm) === 1 ? 'rayo' : 'rayos'}/min` : 'pocos rayos'}</span>`, 'cb', 10 + pm, { tipo: 'cb', techo: h, piso: 1.3, tau: 50, d: 0, az: 0, alt: 0, x: lon, y: lat, rayos: pm });
    }
    // En la imagen de ahora también van las demás nubes, con su tipo; desde muy arriba serían demasiadas.
    if (Math.round(this.i) === r.cuadros.length - 1 && o.z < 900)
      for (const n of r.nombres.filter((n) => n.techo > 0.4 && lejosDe(n.lon, n.lat) < radio && !junto(n.lon, n.lat, 40)).sort((a, b) => lejosDe(a.lon, a.lat) - lejosDe(b.lon, b.lat)).slice(0, 7)) poner([n.lon, n.lat, n.techo + 0.6], `<b><i style="background:${COLOR[n.tipo]}"></i>${NUBE[n.tipo].nombre}</b><span>${kmAlto(n.techo)}</span>`, n.tipo, 3.5 - lejosDe(n.lon, n.lat) / radio, { ...n, x: n.lon, y: n.lat, d: 0, az: 0, alt: 0 });
  }

  /** Todas las nubes de alrededor, de la más cercana a la más lejana. Tocando una, la mirada va hasta ella. */
  private listar() {
    const l = this.q('.td-cerca'), c = this.modo === 'cielo' ? this.d?.cielo : null, z = c ? arriba(c) : null;
    const uno = (v: string, id: NubeId, x: string) => `<button type="button" role="listitem" data-v="${v}"><b><i style="background:${COLOR[id]}"></i>${NUBE[id].nombre}</b><span>${x}</span></button>`;
    const h = !c ? '' : (z ? uno('z', z.tipo, `Arriba tuyo · ${kmAlto(z.techo)} de alto`) : '') + this.carteles.map((x, k) => ({ q: x.toque, k })).filter((x) => x.q).sort((a, b) => a.q!.d - b.q!.d).map(({ q, k }) => uno(String(k), q!.tipo, `Al ${rumbo(q!.az)}, ${km(q!.d)} · ${kmAlto(q!.techo)} de alto${q!.tapada ? ' · detrás de otra' : ''}`)).join('');
    l.innerHTML = h || (c ? '<p>No hay nubes cerca: cielo despejado.</p>' : '');
  }
  private mirarA(v: string) {
    const c = v === 'z' ? null : this.carteles[Number(v)];
    if (this.sensor) { this.apagarSensor(); this.controles(); }
    this.elegido = c;
    this.va = { az: c?.toque?.az ?? this.v.az, alt: c?.toque ? lim(c.toque.alt, 6, 80) : 88 };
    if (this.quieto) { Object.assign(this.v, this.va); this.va = null; }
    this.pedir();
  }

  private ponerCarteles(M: Float32Array, v: Vista, w: number, h: number) {
    const ls = this.q('.td-ls').children as HTMLCollectionOf<HTMLElement>, puestos: number[][] = [], abajo = h - this.q('.td-ab').offsetHeight, cielo = this.modo !== 'nubes', [x0, y0] = this.casa();
    // Los puntos cardinales van sobre el horizonte; si se apunta más alto, suben para que siempre se vean.
    const card = Math.tan(Math.max(0, v.alt - 5) * RAD) * 1e4;
    const mg = this.des.carteles(performance.now() / 1000).filter((m) => this.llega(m.lon, m.lat, m.z) > 0.12).flatMap((m) => { const p = proyectar(M, v, [...desdeOjo(v.ojo, m.lon, m.lat), m.z]); return p && p[0] > 0 && p[0] < 1 && p[1] > 0 && p[1] * h < abajo - 20 ? [{ t: m.t, x: lim(p[0] * w, 100, w - 100), y: Math.max(118, p[1] * h) }] : []; }), caja = this.q('.td-megas');
    while (caja.children.length > mg.length) caja.lastElementChild!.remove();
    mg.forEach((m, k) => {
      const e = (caja.children[k] ?? caja.appendChild(document.createElement('div'))) as HTMLElement;
      if (e.textContent !== m.t) e.textContent = m.t;
      e.style.transform = `translate(${m.x.toFixed(1)}px,${m.y.toFixed(1)}px) translate(-50%,-50%)`;
      puestos.push([m.x, m.y, 96, 36]);
    });
    this.carteles.forEach((c, k) => {
      const e = ls[k];
      if (!e) return;
      // Lo del cielo muy lejano no baja con la curva de la Tierra.
      const lejano = c.clase === 'card' || c.clase === 'astro', q: V3 = cielo ? [c.p[0] - x0, c.p[1] - y0, c.clase === 'card' ? card : c.p[2]] : [...desdeOjo(v.ojo, c.p[0], c.p[1]), c.p[2]];
      const p = proyectar(M, v, q, lejano ? 0 : 1), x = p ? p[0] * w : -999, y = p ? p[1] * h : 0, ancho = c.toque ? 74 : c.clase === 'ciu' ? 44 : 26, alto = c.toque ? 21 : 13;
      const mandos = !cielo && y > abajo - 150 && (x < 170 || x > w - 110);
      const tapada = !cielo && !!c.toque && !!p && this.llega(c.p[0], c.p[1], c.toque.techo * 0.7) < (c === this.elegido ? 0.001 : 0.1);
      const si = !!p && !tapada && !mandos && x > 8 && x < w - 8 && y > 104 && !(x + ancho / 2 > w - 64 && y < 170) && y < abajo - (c.toque ? 26 : 16) && (c === this.elegido || !puestos.some((q) => Math.abs(q[0] - x) < q[2] + ancho && Math.abs(q[1] - y) < q[3] + alto));
      e.style.visibility = si ? '' : 'hidden';
      if (!si) return;
      puestos.push([x, y, ancho, alto]);
      e.classList.toggle('on', c === this.elegido);
      e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,${cielo || !c.toque ? '-50%' : '-100%'})`;
    });
  }

  // ---------- ficha ----------
  private ultima = '';
  private ficha() {
    const d = this.d, f = this.q('.td-ficha'), vuela = this.modo === 'nubes';
    if (vuela ? !this.reg : !d) return;
    let h = '';
    const uno = (id: NubeId, t: { techo: number; d: number; tau: number }, titulo: string, donde: string) => `<div class="td-que"><i style="background:${COLOR[id]}"></i><div><small>${titulo}</small><h2>${NUBE[id].nombre}</h2>${this.modo === 'nubes' ? '' : `<p>${NUBE[id].como}</p>`}</div>${this.modo === 'nubes' ? VER : ''}</div><dl><div><dt>Tope</dt><dd>${kmAlto(t.techo)}</dd></div><div><dt>Distancia</dt><dd>${t.d < 1 ? 'Arriba' : `${coma(t.d < 20 ? Math.round(t.d) : Math.round(t.d / 5) * 5)} km`}</dd></div><div><dt>${this.modo === 'nubes' ? 'Rayos' : 'Luz que tapa'}</dt><dd>${donde}</dd></div></dl>`;
    // La lluvia más fuerte cerca del núcleo, en palabras: es una estimación.
    const llueve = (e: { x: number; y: number }) => { const c = this.reg!.lluviaEn(this.reg!.cuadros[Math.round(this.i)], e.x, e.y, 18), w = c[0] ? rainWord(rrValue(c[0])).replace(/^lluvia /, '') : ''; return !w || w.startsWith('sin') ? '' : `<div><dt>${c[1] > 160 ? 'Nieve (est.)' : 'Lluvia (est.)'}</dt><dd>${w[0].toUpperCase()}${w.slice(1)}</dd></div>`; };
    const tapa = (t: number) => (t < 1.5 ? 'Casi nada' : t < 5 ? 'Algo' : t < 20 ? 'Bastante' : 'Mucha');
    const e = this.elegido?.toque;
    if (vuela) {
      const t = this.reg!.cuadros[Math.round(this.i)].t, y = this.a.yo;
      if (e) h = uno(e.tipo, { ...e, d: y ? Math.hypot(...desdeOjo([y.lon, y.lat, 0], e.x, e.y)) : 0 }, `A las ${hhmm(t)}`, e.tipo !== 'cb' ? 'No' : e.rayos && e.rayos >= 0.5 ? `${Math.round(e.rayos)}/min` : 'Pocos').replace(y ? '\0' : /<div><dt>Distancia.*?<\/div>/, '').replace('</dl>', `${e.tipo === 'cb' ? llueve(e) : ''}</dl>`).replace(VER, enSuelo(this.o.z) ? '<button type="button" class="td-ver" data-t="aire">Desde el aire</button>' : this.deCasa(e) ? '<button type="button" class="td-ver" data-t="casa">Desde tu lugar</button>' : '<button type="button" class="td-ver" data-t="abajo">Ir hasta ahí</button>');
    } else if (!d!.cielo) h = '<p class="td-pie">Todavía no llegó la altura de las nubes: se ven solo las altas, sin el nombre.</p>';
    else if (e) h = uno(e.tipo, e, `Al ${rumbo(e.az)}, ${punos(altoVisto((e.techo + e.piso) / 2, e.d))}${e.tapada ? '. Atrás de otra nube' : ''}`, tapa(e.tau));
    else {
      const en = (a: number, b: number) => enDireccion(d!.cielo!, this.v.az + a, this.v.alt + b, [...this.casa(), this.v.ojo[2]]), xs = [[0, 0], [0, 4], [0, -4], [5, 0], [-5, 0]].map(([a, b]) => en(a, b)).find((x) => x.length) ?? [], q = xs[0], otra = xs.find((x) => x.tipo !== q?.tipo), n = !xs.length && this.v.alt > 70 ? arriba(d!.cielo) : null, z = q ?? n;
      h = z ? uno(z.tipo, z, 'Estás apuntando a', tapa(z.tau)) + (otra ? `<p class="td-atras">Atrás: ${NUBE[otra.tipo].nombre.toLowerCase()}, ${km(otra.d)}</p>` : '')
        : `<div class="td-que"><i class="libre"></i><div><small>Estás apuntando a</small><h2>${this.v.alt < -1 ? 'El suelo' : 'Cielo despejado'}</h2><p>${this.v.alt < -1 ? 'Subí la mirada para encontrar nubes.' : this.cercana() || 'El satélite no ve nubes para ese lado. Las muy chiquitas se le escapan.'}</p></div></div>`;
    }
    if (h !== this.ultima) f.innerHTML = this.ultima = h;
  }
  /** ¿Esa nube se alcanza a ver desde el lugar de la persona? */
  private deCasa(e: { x: number; y: number; techo: number }): boolean {
    const y = this.a.yo;
    return !!y && llega({ ojo: [y.lon, y.lat, SUELO_KM], az: 0, alt: 0, fov: 60, ex: 1 }, this.aire, e.x, e.y, e.techo * 0.7) > 0.1;
  }
  /** Dónde se está parado: si no se dice, parece que se mira desde casa. */
  private parado(): string {
    const o = this.o, y = this.a.yo, d = (c: (typeof CIUDADES)[number]) => Math.hypot(...desdeOjo([o.lon, o.lat, 0], c[1], c[2]));
    if (y && Math.hypot(...desdeOjo([o.lon, o.lat, 0], y.lon, y.lat)) < 8) return 'en tu lugar';
    const c = CIUDADES.reduce((a, b) => (d(b) < d(a) ? b : a)), k = d(c);
    return k < 12 ? `en ${c[0]}` : k < 250 ? `a ${Math.round(k / 5) * 5} km de ${c[0]}` : 'desde el suelo';
  }
  /** Apuntando al cielo limpio: para dónde está la nube más cercana a la mirada. */
  private cercana(): string {
    const g = (a: number) => ((a - this.v.az + 540) % 360) - 180, c = this.carteles.filter((x) => x.toque && x.toque.alt > 1).map((x) => x.toque!).sort((a, b) => Math.hypot(g(a.az), a.alt - this.v.alt) - Math.hypot(g(b.az), b.alt - this.v.alt))[0];
    if (!c) return '';
    const d = g(c.az), v = c.alt - this.v.alt;
    return `La más cercana: ${NUBE[c.tipo].nombre.toLowerCase()}, ${Math.abs(d) < 12 ? (v > 0 ? 'más arriba' : 'más abajo') : Math.abs(d) > 140 ? 'atrás tuyo' : d > 0 ? 'a la derecha' : 'a la izquierda'}.`;
  }
  /** Para qué lado girar hasta la tormenta por la que se entró. */
  private guia(): string {
    if (this.a.hacia === undefined) return '';
    const g = ((this.a.hacia - this.v.az + 540) % 360) - 180;
    return Math.abs(g) < 14 ? ' · acá está la tormenta' : g < 0 ? ' · ◀ tormenta' : ' · tormenta ▶';
  }
  private rotulo() {
    const v = this.v, r = this.q('.td-rumbo'), q = this.reg?.cuadros[Math.round(this.i)], z = this.o.z / estirar(this.o.z);
    const t = this.modo !== 'nubes' ? `<b>${rumbo(v.az)}</b> · ${Math.max(0, Math.round(v.alt))}° de alto${this.guia()}` : q ? `<b>${hhmm(q.t)}</b> · ${z < 0.6 ? this.parado() : `a ${z < 10 ? coma(z, 1) : coma(z < 100 ? Math.round(z) : Math.round(z / 10) * 10)} km de alto`}` : '';
    if (r.innerHTML !== t) r.innerHTML = t;
    const c = this.q('.td-cinta');
    c.hidden = this.modo !== 'nubes' && !this.cardinales;
    (c.firstElementChild as HTMLElement).style.transform = `translateX(${(-v.az * GRADO_PX).toFixed(1)}px)`;
  }

  private controles() {
    const c = this.q('.td-ctl'), d = this.d, b = (t: string, h: string, on = false, l = '') => `<button type="button" class="td-ch" data-t="${t}" aria-pressed="${on}"${l ? ` aria-label="${l}"` : ''}>${h}</button>`;
    let h = '';
    if (this.modo === 'nubes') {
      const g = this.reg, n = g ? g.cuadros.length : 0;
      if (g) h = `${b('play', this.cargando || (this.anda ? '❚❚' : g.tieneHistoria ? '▶' : '▶ 90 min'), false, this.anda ? 'Pausar' : 'Ver la última hora y media')}${n > 1 ? `<input type="range" data-t="barra" min="0" max="${n - 1}" step="0.05" value="${this.i}" aria-label="Hora"/>` : ''}${b('todo', 'Mapa', false, 'Ver todo el mapa')}${n > 1 ? '' : b(enSuelo(this.o.z) ? 'subir' : 'bajar', enSuelo(this.o.z) ? 'Subir' : 'Al suelo')}${b('dentro', 'Núcleos', !!this.dentro)}${this.dentro ? '' : b('color', 'Colores', !!this.color)}${this.dentro ? `<div class="td-esc" role="img" aria-label="Lluvia estimada, de débil a muy fuerte"><small>Débil</small><i style="background:linear-gradient(90deg,${GRAD_LLUVIA})"></i><small>Muy fuerte</small></div>` : ''}`;
    }
    else h = b('fondo', 'Paisaje', this.eligiendo, 'Elegir el paisaje de fondo') + b('card', 'Cardinales', this.cardinales, 'Puntos cardinales') + (matchMedia('(pointer: coarse)').matches ? b('brujula', 'Seguir el celular', !!this.sensor) : '') + (this.sensor ? b('calibrar', 'Calibrar') : '');
    if (this.modo === 'cielo' && this.eligiendo) {
      const mini = (id: Fondo | '', f: Fondo | null, t: string) => `<button type="button" data-f="${id}" aria-pressed="${(this.tema ?? '') === id}">${f ? `<img src="${miniatura(f)}" alt="" width="80" height="52"/>` : '<i></i>'}<span>${t}</span></button>`;
      h += `<div class="td-pais" role="group" aria-label="Paisaje de fondo">${mini('', this.zona, 'Mi zona')}${(Object.keys(FONDOS) as Fondo[]).map((f) => mini(f, f, FONDOS[f].nombre)).join('')}</div>`;
    }
    const corrido = c.querySelector('.td-pais')?.scrollLeft ?? 0;
    c.innerHTML = h;
    if (corrido) c.querySelector('.td-pais')?.scrollTo(corrido, 0);
    const hora = this.modo === 'nubes' ? this.reg?.m.nubes ?? this.reg?.cuadros.at(-1)!.t : d && (d.r.nubes?.t ?? d.r.cuadros.at(-1)!.t);
    this.q('.td-fte').innerHTML = hora && this.modo === 'nubes' ? `GOES-19 (NOAA), ${hhmm(hora)}. Tope medido; lo de abajo y la lluvia, estimado. ${enSuelo(this.o.z) ? 'El paisaje es una foto de <a href="https://polyhaven.com" target="_blank" rel="noopener">Poly Haven</a> parecida a la zona, no es el lugar. ' : ''}${this.noche ? 'Luces: NASA Black Marble. ' : ''}<a href="https://cloudless.eox.at" target="_blank" rel="noopener">EOxCloudless</a> (Copernicus Sentinel 2016 modificado), <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>` : hora ? `Satélite GOES-19 de la NOAA, ${hhmm(hora)}. Altura medida; lo de abajo del tope y la lluvia, estimado. El paisaje es una foto de <a href="https://polyhaven.com" target="_blank" rel="noopener">Poly Haven</a>, no es tu zona.` : '';
  }

  // ---------- toques ----------
  private click = (e: Event) => {
    const t = e.target as HTMLElement, m = t.closest<HTMLElement>('[data-m]')?.dataset.m as Modo | undefined, k = t.closest<HTMLElement>('[data-k]')?.dataset.k;
    const de = t.closest<HTMLElement>('[data-v]')?.dataset.v;
    if (de !== undefined) return this.mirarA(de);
    const pa = t.closest<HTMLElement>('[data-f]')?.dataset.f;
    if (pa !== undefined) {
      this.tema = pa ? (pa as Fondo) : null;
      try { if (pa) localStorage.setItem('nb.td.fondo', pa); else localStorage.removeItem('nb.td.fondo'); } catch { /* sin guardar */ }
      void this.paisaje();
      return this.controles();
    }
    if (m) return void (m !== this.modo || m === 'nubes' ? this.ir(m) : 0);
    if (k !== undefined) {
      const c = this.carteles[Number(k)];
      if (!c.toque) return;
      this.elegido = this.elegido === c ? null : c;

      if (this.modo === 'nubes' && this.elegido && this.o.z > 90) this.ir_a(encima(mirando(c.p[0], c.p[1], this.o.az, LEJOS, ALTO, c.toque.techo / 2), 6));
      return this.pedir();
    }
    switch (t.closest<HTMLElement>('[data-t]')?.dataset.t) {
      case 'x': return history.state?.td ? history.back() : this.cerrar();
      case 'foto': return void this.foto();
      case 'play':
        if (this.cargando) return;
        if (!this.reg!.tieneHistoria) return void this.historia().then((ok) => { this.anda = ok; this.controles(); this.pedir(); });
        if (this.i > this.reg!.cuadros.length - 1.05) this.i = 0;
        this.anda = !this.anda;
        break;
      case 'todo': this.elegido = null; this.ir_a(todo(innerWidth / innerHeight), 1900); break;
      case 'norte': if (this.modo === 'nubes') this.ir_a({ ...this.o, az: 0 }, 500); break;
      // Si tu lugar anda por ahí, se baja en tu lugar; si no, donde se está mirando.
      case 'bajar': { const c = { ...this.o }, y = this.a.yo; correr(c, alCentro(this.o), 0); if (y && Math.hypot(...desdeOjo([c.lon, c.lat, 0], y.lon, y.lat)) < 250) Object.assign(c, { lon: y.lon, lat: y.lat }); this.ir_a({ ...c, z: SUELO_KM, alt: 6 }, 2400); break; }
      case 'casa': { const e = this.elegido?.toque, y = this.a.yo; if (e && y) { const [dx, dy] = desdeOjo([y.lon, y.lat, 0], e.x, e.y); this.ir_a({ lon: y.lon, lat: y.lat, z: SUELO_KM, az: (Math.atan2(dx, dy) / RAD + 360) % 360, alt: Math.max(4, Math.min(35, altoVisto(e.techo * 0.45, Math.hypot(dx, dy)))) }, 2400); } break; }
      case 'subir': this.ir_a(mirando(this.o.lon, this.o.lat, this.o.az, 150, 130), 1900); break;
      // Lejos del centro para que entre entera, y mirando a la mitad de su altura.
      case 'abajo': case 'aire': { const e = this.elegido?.toque; if (e) this.ir_a(enSuelo(this.o.z) ? encima(mirando(e.x, e.y, this.o.az, LEJOS, ALTO, e.techo / 2), 6) : encima(mirando(e.x, e.y, this.o.az, Math.max(12, e.techo * 3.6), SUELO_KM, e.techo * 0.45), 5), 2400); break; }
      case 'dentro': this.dentro = this.dentro ? 0 : 1; if (this.quieto) this.ve = this.dentro; break;
      case 'color': this.color = this.color ? 0 : 1; break;
      case 'card': this.cardinales = !this.cardinales; this.armar(); break;
      case 'fondo': this.eligiendo = !this.eligiendo; if (!this.zona) void zonaDe(this.a.lon, this.a.lat).then((z) => { this.zona = z; this.controles(); }); break;
      case 'brujula': return this.brujula();
      case 'calibrar': return this.calibrar();
      case 'centrar': return this.centrar();
      case 'sensores': this.q('.td-intro').hidden = true; return void this.orientar(true);
      case 'sin': this.q('.td-intro').hidden = true; this.aviso('Sin brújula: arrastrá con el dedo para mirar.'); setTimeout(() => this.aviso(null), 5000); return;
      case 'guia': return this.mostrarGuia();
      case 'luz': return this.cambiarLuz();
      case 'guia-x': return this.cerrarGuia();
      default: return;
    }
    this.controles();
    this.pedir();
  };
  private brujula() {
    this.aviso(null);
    // Desde el aviso del iPhone hay que volver a pedirla; con el botón, se prende o se apaga.
    if (this.sensor?.mira) this.apagarSensor();
    else void this.orientar();
    this.controles();
  }
  private tecla = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return history.state?.td ? history.back() : this.cerrar();
    if (this.modo === 'nubes' && (e.key === '+' || e.key === '-')) { this.tocado(); acercar(this.o, e.key === '+' ? 0.8 : 1.25, this.libre); return this.pedir(); }
    const p = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!p || (e.target as HTMLElement).tagName === 'INPUT') return;
    e.preventDefault();
    if (this.modo !== 'nubes' || e.shiftKey) return this.mover(p[0] * -28, p[1] * 28, 'mirar');
    this.tocado();
    correr(this.o, p[1] * velocidad(this.o.z) * 0.12, 0);
    this.o.az += p[0] * 3;
    limitar(this.o);
    this.pedir();
  };
  private gestos() {
    const ps = new Map<number, [number, number]>(), z = this.el;
    let lejos = 0, ult = 0;
    const libre = (e: PointerEvent) => !(e.target as HTMLElement).closest('.td-ab, .td-top, .td-intro, .td-guia, .td-palanca, .td-alza');
    z.addEventListener('pointerdown', (e) => { if (libre(e)) { ps.set(e.pointerId, [e.clientX, e.clientY]); lejos = 0; ult = e.timeStamp; this.envion = [0, 0]; } });
    addEventListener('pointermove', this.mueve = (e) => {
      const a = ps.get(e.pointerId);
      if (!a) return;
      const dx = e.clientX - a[0], dy = e.clientY - a[1];
      if (ps.size === 2) {
        const o = [...ps].find(([k]) => k !== e.pointerId)![1], d0 = Math.hypot(a[0] - o[0], a[1] - o[1]), d1 = Math.hypot(e.clientX - o[0], e.clientY - o[1]);
        if (d0 > 10 && d1 > 10) this.zoom(d0 / d1);
        if (this.modo === 'nubes') {
          // Girar los dos dedos gira el mapa; subirlos o bajarlos inclina la mirada.
          const g = Math.atan2(e.clientY - o[1], e.clientX - o[0]) - Math.atan2(a[1] - o[1], a[0] - o[0]);
          this.o.az -= (((g / RAD + 540) % 360) - 180);
          // De cerca, los dos dedos juntos mueven; de lejos, donde uno ya arrastra el mapa, inclinan.
          if (this.o.z < CERCA_KM) arrastrar(this.o, dx / 2, dy / 2, innerHeight);
          else girar(this.o, 0, dy * 0.3, innerHeight);
        }
      } else {
        const otro = e.shiftKey || e.buttons === 2, mira = this.o.z < CERCA_KM !== otro, s = Math.max(8, e.timeStamp - ult) / 1000;
        this.mover(dx, dy, mira ? 'mirar' : 'mover');
        if (mira && this.modo === 'nubes') this.envion = [this.envion[0] * 0.5 + (dx / s) * 0.25, this.envion[1] * 0.5 + (dy / s) * 0.25];
      }
      ult = e.timeStamp;
      lejos += Math.abs(dx) + Math.abs(dy);
      if (lejos > 12 && this.elegido && this.modo !== 'nubes') this.elegido = null;
      ps.set(e.pointerId, [e.clientX, e.clientY]);
    });
    addEventListener('pointerup', this.suelta = (e) => {
      if (!ps.delete(e.pointerId)) return;
      // Al soltar sigue girando un poquito, solo si el dedo venía en movimiento.
      if (ps.size || e.timeStamp - ult > 60 || this.quieto) this.envion = [0, 0];
      this.soltado = !ps.size;
      this.pedir();
    });
    addEventListener('pointercancel', this.suelta);
    z.addEventListener('contextmenu', (e) => this.modo === 'nubes' && e.preventDefault());
    z.addEventListener('wheel', (e) => { if (!libre(e as unknown as PointerEvent)) return; e.preventDefault(); this.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
  }
  private soltado = false;
  private mueve: (e: PointerEvent) => void = () => undefined;
  private suelta: (e: PointerEvent) => void = () => undefined;
  /** La persona tomó el mando: se corta el viaje y se va la ayuda. */
  private tocado() {
    this.viaje = null;

    this.movido = performance.now();
  }
  private zoom(k: number) {
    if (this.modo === 'nubes') { this.tocado(); acercar(this.o, k, this.libre); }
    else this.v.fov = lim(this.v.fov * k, 22, 85);
    this.pedir();
  }
  private mover(dx: number, dy: number, como: 'mirar' | 'mover' = 'mirar') {
    this.va = null;
    this.movido = performance.now();
    const g = this.v.fov / innerHeight;
    if (this.modo === 'nubes') {
      this.tocado();
      this.soltado = false;
      if (como === 'mirar') this.libre = true;
      (como === 'mirar' ? girar : arrastrar)(this.o, dx, dy, innerHeight);
    } else if (this.sensor?.mira) this.sensor.ajuste -= dx * g;
    else {
      this.v.az = (this.v.az - dx * g + 360) % 360;
      this.v.alt = lim(this.v.alt + dy * g, -8, 89);
    }
    this.pedir();
  }
  /** La palanca para volar hacia donde se mira y de costado, y los botones para subir y bajar mientras se los aprieta. */
  private mandos() {
    const p = this.q('.td-palanca'), i = p.firstElementChild as HTMLElement, R = 34;
    const lleva = (e: PointerEvent) => {
      const b = p.getBoundingClientRect(), x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2, l = Math.max(1, Math.hypot(x, y) / R);
      this.palanca = [x / l / R, -y / l / R];
      i.style.transform = `translate(${x / l}px,${y / l}px)`;
      this.tocado();
      this.pedir();
    };
    p.addEventListener('pointerdown', (e) => { p.setPointerCapture(e.pointerId); lleva(e); });
    p.addEventListener('pointermove', (e) => { if (p.hasPointerCapture(e.pointerId)) lleva(e); });
    const suelta = () => { this.palanca = [0, 0]; i.style.transform = ''; };
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) p.addEventListener(n, suelta);
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-z]')) {
      b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); this.sube = Number(b.dataset.z); this.tocado(); this.pedir(); });
      for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) b.addEventListener(n, () => (this.sube = 0));
      b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { this.tocado(); elevar(this.o, b.dataset.z === '1' ? 1.4 : 0.7, this.libre); this.pedir(); } });
    }
  }

  // ---------- cuadro a cuadro ----------
  private medir = () => {
    const c = this.q('canvas'), k = Math.min(densidad(), liviano() ? 1 : 1.75) * this.escala;
    c.width = Math.max(2, Math.round(innerWidth * k));
    c.height = Math.max(2, Math.round(innerHeight * k));
    this.pedir();
  };
  private visible = () => {
    if (document.hidden) { this.anda = false; this.antes = 0; this.sube = 0; this.palanca = [0, 0]; }
    else this.pedir();
  };
  private pedir() {
    if (!this.pedido && this.el.isConnected) this.pedido = requestAnimationFrame(this.paso);
  }
  private paso = (t: number) => {
    this.pedido = 0;
    const vuela = this.modo === 'nubes', dt = this.antes ? Math.min(0.1, (t - this.antes) / 1000) : 0, v = this.v, mando = !!this.sube || !!this.palanca[0] || !!this.palanca[1], gira = vuela && this.soltado && !!(this.envion[0] || this.envion[1]);
    if (vuela) {
      const o = this.o, j = this.viaje;
      if (this.anda && this.reg) {
        const n = this.reg.cuadros.length - 1, a = Math.round(this.i);
        this.i = Math.min(n, this.i + dt * (n < 6 ? 0.55 : 0.9));
        if (this.i >= n) { this.anda = false; this.controles(); }
        if (Math.round(this.i) !== a) { this.elegido = null; this.armar(); }
        const b = this.el.querySelector<HTMLInputElement>('[data-t="barra"]');
        if (b) b.value = String(this.i);
      }
      if (j) {
        j.t += dt * 1000;
        this.o = viaje(j.a, j.b, Math.min(1, j.t / j.ms));
        if (j.t >= j.ms) this.viaje = null;
      } else if (mando) {
        const [x, y] = this.palanca;
        this.movido = t;
        // Desde muy arriba la palanca corre el mapa; de cerca se vuela para donde se mira, también para arriba y para abajo.
        const v = velocidad(o.z) * dt, a = y * Math.abs(y) * v, b = x * Math.abs(x) * v * 0.7;
        if (o.z < CERCA_KM) volar(o, a, b);
        else correr(o, a, b);
        if (this.sube) elevar(o, Math.exp(this.sube * 1.7 * dt), this.libre);
        limitar(o);
      }
      if (gira) {
        this.movido = t;
        girar(o, this.envion[0] * dt, this.envion[1] * dt, innerHeight);
        const f = Math.exp(-dt * 7);
        this.envion = Math.hypot(...this.envion) * f < 12 ? [0, 0] : [this.envion[0] * f, this.envion[1] * f];
      }
      const p = this.o, q = this.armadoEn, corrido = Math.hypot(...desdeOjo([q.lon, q.lat, 0], p.lon, p.lat));
      if (enSuelo(p.z) !== this.abajo) { this.abajo = !this.abajo; this.controles(); }
      if (corrido > 25 + p.z * 0.2 || Math.abs(Math.log((p.z + 5) / (q.z + 5))) > 0.25 || Math.abs(((p.az - q.az + 540) % 360) - 180) > 30) this.armar();
      Object.assign(v, { ojo: [p.lon, p.lat, p.z], az: p.az, alt: p.alt, fov: CAMPO, ex: estirar(p.z), giro: 0 });
      if (this.dib) this.dib.lejos = Math.round(lejosDe(p.z));
      if (p.z < 6) void this.paisaje();
      this.pisos();
    } else if (this.sensor?.mira) Object.assign(v, this.sensor.mira);
    else if (this.va) {
      const g = ((this.va.az - v.az + 540) % 360) - 180, h = this.va.alt - v.alt, k = 1 - Math.exp(-dt * 6);
      this.movido = t;
      if (Math.hypot(g, h) < 0.15) this.va = null;
      else { v.az = (v.az + g * k + 360) % 360; v.alt += h * k; }
    }
    // En vivo: los rayos de los últimos minutos, mirando la imagen de ahora.
    const w = innerWidth, h = innerHeight, live = !this.quieto && (vuela ? !!this.reg && !this.anda && this.i > this.reg.cuadros.length - 1.05 : !!this.d?.rayos.length), activo = !!this.viaje || !!this.va || this.anda || mando || gira || (vuela && Math.abs(this.ve - this.dentro) > 0.005);
    this.ve += (this.dentro - this.ve) * Math.min(1, dt * 5);
    if (Math.abs(this.ve - this.dentro) < 0.005) this.ve = this.dentro;
    if (this.dib && !this.q('canvas').hidden) {
      const ini = performance.now(), sube = lim((v.ojo[2] - 0.08) / 0.32, 0, 1);
      this.dib.fijo = this.bien ? (vuela ? 1 - sube * sube * (3 - 2 * sube) : 1) : 0;
      const fino = !activo && performance.now() - this.movido > 220, hizo = this.dib.dibujar(v, this.escena(t, live), fino);
      this.ritmo((activo || performance.now() - this.movido < 60) && t - this.ult < 250 ? t - this.ult : performance.now() - ini);
      // La pasada fina tarda más a propósito: no cuenta para bajar la calidad.
      this.ult = hizo && fino ? 0 : t;
      if (!fino && !activo && !live) { clearTimeout(this.espera); this.espera = window.setTimeout(() => this.pedir(), 240); }
    }
    this.rotulo();
    // La ficha primero: según su alto, los carteles tienen más o menos lugar.
    this.ficha();
    if (vuela) this.el.style.setProperty('--td-ab', `${this.q('.td-ab').offsetHeight}px`);
    this.ponerCarteles(matriz(v, w / h), v, w, h);
    this.antes = t;
    if (activo) this.pedir();
    // Los rayos en vivo no necesitan más de 15 cuadros por segundo: cuida la batería.
    else if (live) { clearTimeout(this.espera); this.espera = window.setTimeout(() => this.pedir(), this.lluviaAca()[0] > 0.3 || this.des.carteles(t / 1000).length ? 36 : 66); }
    else this.antes = 0;
  };
  /** Si el equipo no llega, primero baja la definición y después el detalle de las nubes. */
  private ritmo(ms: number) {
    this.lentos = ms > 30 ? this.lentos + 1 : Math.max(0, this.lentos - 0.5);
    if (this.lentos < 14) return;
    this.lentos = 0;
    const d = this.dib!;
    if (d.puntos > 26_000) d.puntos *= 0.7;
    else if (d.pasos > 32) d.pasos = 32;
    else if (this.escala > 0.5) { this.escala *= 0.75; setTimeout(this.medir); }
  }
  /** Lluvia estimada donde está parado el ojo: mm/h y cuánto tiene de nieve. */
  private lluviaAca(): [number, number] {
    const o = this.v.ojo;
    return this.modo === 'nubes' && o[2] >= 3 ? [0, 0] : this.lluviaDe(o[0], o[1]);
  }
  private lluviaDe(lon: number, lat: number): [number, number] {
    let c: [number, number] = [0, 0];
    if (this.modo === 'nubes') { if (this.reg) c = this.reg.lluviaEn(this.reg.cuadros[Math.round(this.i)], lon, lat); }
    else if (this.d?.lamina.ll) { const { caja: q, lamina: { ll } } = this.d, i = Math.floor(((lon - q.w) / (q.e - q.w)) * ll!.W), j = Math.floor(((q.n - lat) / (q.n - q.s)) * ll!.H), k = i < 0 || j < 0 || i >= ll!.W || j >= ll!.H ? -1 : (j * ll!.W + i) * 2; c = [ll!.d[k] ?? 0, ll!.d[k + 1] ?? 0]; }
    return [rrValue(c[0]) || 0, c[1] / 255];
  }
  /** Lo que hay en un lugar, para saber si tapa lo de atrás. */
  private aire: Aire = (lon, lat) => {
    const vuela = this.modo === 'nubes', c = vuela ? CAJA : this.d?.caja, l = vuela ? this.reg?.cuadros[Math.round(this.i)] : this.d?.lamina;
    if (!c || !l) return null;
    const i = Math.floor(((lon - c.w) / (c.e - c.w)) * l.W), j = Math.floor(((c.n - lat) / (c.n - c.s)) * l.H), k = (j * l.W + i) * 4;
    return i < 0 || j < 0 || i >= l.W || j >= l.H || l.d[k + 3] < 30 ? null : { techo: (l.d[k] * TECHO) / 255, piso: (l.d[k + 1] * TECHO) / 255, w: l.d[k + 3] / 255, mm: this.lluviaDe(lon, lat)[0] };
  };
  private llega = (lon: number, lat: number, h: number) => llega(this.v, this.aire, lon, lat, h);
  /** Altura de los −20 °C (m) en un lugar: por ahí anda la carga. */
  private h20(lon: number, lat: number): number {
    if (this.modo !== 'nubes') return this.d?.r.perfil.h20 ?? 7500;
    const i = lim(Math.round((lon - SAT_REGION.w) / PERFIL), 0, PERFIL_W - 1), j = lim(Math.round((SAT_REGION.n - lat) / PERFIL), 0, PERFIL_H - 1);
    return this.reg?.m.perfil[(j * PERFIL_W + i) * 3 + 2] || 7500;
  }
  /** Hasta dónde llega la nube en un lugar (km). */
  private tope(lon: number, lat: number): number {
    const vuela = this.modo === 'nubes', c = vuela ? CAJA : this.d?.caja, l = vuela ? this.reg?.cuadros.at(-1) : this.d?.lamina;
    if (!c || !l) return 0;
    const i = Math.floor(((lon - c.w) / (c.e - c.w)) * l.W), j = Math.floor(((c.n - lat) / (c.n - c.s)) * l.H), k = (j * l.W + i) * 4;
    return i < 0 || j < 0 || i >= l.W || j >= l.H || l.d[k + 3] < 30 ? 0 : (l.d[k] * TECHO) / 255;
  }
  /** Los rayos de este momento: en vivo se repiten los últimos cinco minutos, 12 veces más rápido; en la animación, los de la hora que va pasando. */
  private rayar(s: number, live: boolean) {
    const vuela = this.modo === 'nubes', d = this.d, g = this.reg, v = this.v;
    if (vuela ? !g : !d) return;
    const cs = vuela ? g!.cuadros : d!.r.cuadros, desde = vuela ? g!.m.desde : d!.r.desde, f = Math.min(cs.length - 1, Math.floor(this.i)), fin = (cs.at(-1)!.t - desde) / 1000;
    const hora = live || !vuela ? horaViva(fin, s) : (cs[f].t + (this.i - f) * ((cs[f + 1]?.t ?? cs[f].t) - cs[f].t) - desde) / 1000;
    // La nube se mira como está ahora: los de hace un rato van donde iba la tormenta.
    const corre = (lon: number, lat: number, ts: number): [number, number] => { const [mx, my] = live && vuela ? g!.movEn(lon, lat) : [0, 0], k = (fin - ts) / 600; return [mx * k, my * k]; };
    const entre = (a: number, b: number): Rayo[] => {
      const out: Rayo[] = [], x = live ? this.formas.get(cs.at(-1)!.t) : null;
      if (x) {
        const de = (x.desde - desde) / 1000;
        for (const r of x.rayos) {
          const ts = de + r[0] / 10;
          if (ts <= a || ts > b) continue;
          const [mx, my] = corre(r[1] / 100, r[2] / 100, ts);
          out.push([r[1] / 100 + mx, r[2] / 100 + my, ts, r.slice(1).map((c, k) => c / 100 + (k % 2 ? my : mx))]);
        }
      } else if (vuela) {
        // Están en orden de hora: se busca el primero que sirve.
        const r = g!.m.rayos;
        let i = 0, j = r.length / 3;
        while (i < j) { const k = (i + j) >> 1; if (r[k * 3 + 2] <= a) i = k + 1; else j = k; }
        for (; i * 3 < r.length && r[i * 3 + 2] <= b; i++) { const lon = r[i * 3] / 100, lat = r[i * 3 + 1] / 100, [mx, my] = corre(lon, lat, r[i * 3 + 2]); out.push([lon + mx, lat + my, r[i * 3 + 2]]); }
      } else for (const q of d!.rayos) if (q.t > a && q.t <= b) out.push([d!.r.lon + q.x / (111.32 * Math.cos(d!.r.lat * RAD)), d!.r.lat + q.y / 111.32, q.t]);
      return out;
    };
    if (!live && !this.anda) return this.des.fijos(entre(hora - 160, hora), v);
    const ms = this.megas.map((x) => ({ t: (Date.parse(x.t) - desde) / 1000, f: x }));
    this.des.avanzar(s, hora, v, entre, live ? [] : ms);
    if (!live || s < this.sale) return;
    // En vivo, los megarrayos de la última media hora salen de a uno, con su hora: son pocos y en cinco minutos no se vería ninguno.
    this.sale = s + CADA_MEGA;
    const cerca = ms.filter((m) => m.t > fin - 1800 && m.t <= fin + 300 && Math.hypot(...desdeOjo(v.ojo, m.f.lon, m.f.lat)) < alcance(v) * 0.7), m = cerca[this.cual++ % Math.max(1, cerca.length)];
    if (!m) return;
    const [mx, my] = corre(m.f.lon, m.f.lat, m.t), mv = ([x, y]: [number, number]): [number, number] => [x + mx, y + my];
    this.des.nacerMega({ ...m.f, lon: m.f.lon + mx, lat: m.f.lat + my, a: mv(m.f.a), b: mv(m.f.b), pts: m.f.pts!.map(([x, y, q]) => [x + mx, y + my, q]) }, s, null);
  }
  private escena(t: number, live: boolean): Escena {
    const vuela = this.modo === 'nubes', d = this.d, g = this.reg, s = this.sol, a = lim(s.alt, 4, 40) * RAD, z = s.az * RAD, o = this.v.ojo, tapado = this.modo === 'cielo' && !!d?.cielo && (arriba(d.cielo)?.tau ?? 0) > 8, c = colores(s.alt, tapado ? 0.8 : 0.15, false);
    this.rayar(t / 1000, live);
    return {
      canales: this.des.trazos(t / 1000, o, this.llega), dentro: vuela ? this.ve : 0, cero: cero(this.h20(o[0], o[1])), t: this.quieto ? 0 : t / 1000, moja: this.quieto ? [0, 0] : this.lluviaAca(),
      i: this.i, corre: vuela && g?.mov ? 1 : 0, pasos: vuela ? this.i : 0, sol: [Math.sin(z) * Math.cos(a), Math.cos(z) * Math.cos(a), Math.sin(a)], dia: lim((s.alt + 6) / 14, vuela ? 0.3 : 0.06, 1), ocaso: lim(1 - Math.abs(s.alt - 2) / 9, 0, 1), // Parado abajo se ven como nubes: el color por temperatura es del lado de arriba.
      color: vuela ? this.color * (1 - this.ve) * lim(Math.log((o[2] + 0.5) / 4) / 5.8, 0, 0.8) : 0,
      arriba: rgb(c.arriba), abajo: rgb(c.abajo), luces: this.des.luz(t / 1000, o, this.llega),
    };
  }

  // ---------- foto ----------
  private async foto() {
    const vuela = this.modo === 'nubes', q = this.reg?.cuadros[Math.round(this.i)];
    if (vuela ? !q : !this.d) return;
    const w = innerWidth, h = innerHeight, e = Math.min(2, devicePixelRatio || 1), c = document.createElement('canvas'), g = c.getContext('2d')!;
    c.width = Math.round(w * e); c.height = Math.round(h * e);
    g.scale(e, e);
    g.drawImage(this.q('canvas'), 0, 0, w, h);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    [...(this.q('.td-ls').children as HTMLCollectionOf<HTMLElement>)].forEach((l, k) => {
      // «Vos» no va: la foto no dice dónde vive nadie.
      if (l.style.visibility === 'hidden' || this.carteles[k]?.clase === 'yo') return;
      const r = l.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, b = l.querySelector('b')!.textContent!, s = l.querySelector('span')?.textContent;
      if (s) { g.fillStyle = 'rgb(8 16 38 / .78)'; g.beginPath(); g.roundRect(r.left, r.top, r.width, r.height, 10); g.fill(); }
      g.shadowColor = 'rgb(0 0 0 / .7)'; g.shadowBlur = s ? 0 : 4;
      g.fillStyle = '#fff'; g.font = '700 13px "Archivo Variable", system-ui, sans-serif'; g.fillText(b, x, s ? y - 7 : y);
      if (s) { g.font = '500 11.5px "Archivo Variable", system-ui, sans-serif'; g.fillStyle = '#d5dff0'; g.fillText(s, x, y + 8); }
    });
    g.shadowBlur = 0;
    g.fillStyle = 'rgb(8 16 38 / .8)'; g.fillRect(0, h - 54, w, 54);
    const im = new Image();
    im.src = `data:image/svg+xml,${encodeURIComponent(markSvg().replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" width="34" height="34"'))}`;
    await im.decode().then(() => g.drawImage(im, 14, h - 44, 34, 34), () => undefined);
    g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = '700 15px "Archivo Variable", system-ui, sans-serif'; g.fillText('nubento.online', 58, h - 35);
    const n = this.d?.r, t = vuela ? q!.t : (n?.nubes?.t ?? n?.cuadros.at(-1)!.t ?? Date.now());
    g.font = '500 11px "Archivo Variable", system-ui, sans-serif'; g.fillStyle = '#c3d0e6'; g.fillText(`GOES-19 de la NOAA, ${new Date(t).toLocaleDateString('es-AR')} ${hhmm(t)} · Suelo: EOX, © OpenStreetMap`, 58, h - 17);
    c.toBlob((b) => b && void deliver(b, `nubento-cielo-${new Date(t).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.jpg`), 'image/jpeg', 0.92);
  }

  // ---------- salir ----------
  private atras = () => { if (!(history.state as { td?: boolean } | null)?.td) this.cerrar(); };
  cerrar() {
    if (!this.el.isConnected) return;
    this.turno++;
    cancelAnimationFrame(this.pedido);
    clearTimeout(this.espera);
    this.apagarSensor();
    this.dib?.quitar();
    this.suelo?.cerrar();
    this.reg?.cerrar();
    removeEventListener('popstate', this.atras);
    removeEventListener('resize', this.medir);
    removeEventListener('pointermove', this.mueve);
    removeEventListener('pointerup', this.suelta);
    removeEventListener('pointercancel', this.suelta);
    document.removeEventListener('visibilitychange', this.visible);
    this.el.remove();
    document.documentElement.classList.remove('con-td');
    if (abierta === this) abierta = null;
    this.volver?.focus?.();
  }
}
