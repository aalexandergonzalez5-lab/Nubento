/**
 * El cielo y las tormentas en 3D (docs/tormentas-3d.md): con la cámara (qué nube es esa), el cielo dibujado desde tu lugar y
 * las nubes en 3D para girar, acercarse y ver cómo cambiaron en la última hora y media. La cámara y la brújula no salen del celular.
 */
import { armarCielo, arriba, enDireccion, relieveMedido, repartidas, vecinas, type Cielo, type Toque } from '../../shared/cielo-nubes.ts';
import { rumbo } from '../../shared/estaciones.ts';
import { NUBE, type NubeId } from '../../shared/nubes.ts';
import { SAFE_KM } from '../../shared/rayos.ts';
import { aKm, altoVisto, enderezar, masAlto, punos, relieve, type RelieveResponse } from '../../shared/relieve.ts';
import { irEnhanced } from '../../shared/satelite.ts';
import type { Astro } from '../inicio/astro.ts';
import { colores } from '../inicio/cielo.ts';
import { densidad, liviano } from '../map/fluidez.ts';
import { deliver } from '../ui/entregar.ts';
import { markSvg } from '../ui/marca.ts';
import { ICO, trazo } from '../ui/salida.ts';
import { Dibujo, matriz, proyectar, type Escena, type V3, type Vista } from './gl.ts';
import { Sensores } from './sensores.ts';
import { sacarPiso } from './suelo.ts';
import './tresd.css';

export type Modo = 'camara' | 'cielo' | 'nubes';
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
/** Cuánto se estira la altura en las nubes 3D: a escala real quedarían chatas. */
const EX = 2;
const IC = {
  camara: '<path d="M4 8h3l1.5-2.500h7L17 8h3v11H4z"/><circle cx="12" cy="13.300" r="3.300"/>',
  cielo: '<path d="M3 18.500h18"/><path d="M8 14.500h8.500a3 3 0 0 0 .3-6 4.600 4.600 0 0 0-8.800-.6A3.300 3.300 0 0 0 8 14.500z"/>',
  nubes: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z"/><path d="M4 7.500l8 4.500 8-4.500M12 12v9"/>',
};
const NOMBRE: Record<Modo, string> = { camara: 'Cámara', cielo: 'Cielo', nubes: 'Nubes 3D' };
/** Color de la bolita: alta, media, baja o de tormenta. */
const COLOR: Record<NubeId, string> = { ci: '#9ed0ff', cs: '#9ed0ff', yu: '#ffb35c', cb: '#ff6b5e', ac: '#c9b8ff', as: '#c9b8ff', ns: '#8fa6c9', cu: '#ffffff', sc: '#d6dde8', st: '#d6dde8' };
const coma = (n: number, d = 0) => n.toFixed(d).replace('.', ',');
const km = (n: number) => (n < 1 ? 'a menos de 1 km' : `a ${coma(n < 20 ? Math.round(n) : Math.round(n / 5) * 5)} km`);
const kmAlto = (h: number) => (h < 1 ? `${Math.round(h * 10) * 100} m` : `${coma(h, h < 10 ? 1 : 0)} km`);
const hhmm = (t: number) => new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
const lim = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rgb = (s: string) => (s.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map((x) => Number(x) / 255) as V3;
const suspiro = () => new Promise((r) => setTimeout(r));

interface Cartel { p: V3; az: number; alt: number; html: string; clase: string; prio: number; toque?: Toque & { az: number; alt: number; x: number; y: number; rayos?: number; tapada?: boolean } }
interface Datos { r: RelieveResponse; cuadros: Float32Array[]; max: Float32Array; cielo: Cielo | null; mov: [number, number]; rayos: { x: number; y: number; t: number }[] }

/** Cuánto se corren las nubes de una imagen a la otra (km): el corrimiento que mejor encima las últimas. */
function corrimiento(cods: Uint8Array[], r: RelieveResponse): [number, number] {
  if (cods.length < 2) return [0, 0];
  const n = Math.min(4, cods.length - 1), P = 5, M = 9;
  let best: [number, number] = [0, 0], menor = Infinity;
  for (let dy = -M; dy <= M; dy++)
    for (let dx = -M; dx <= M; dx++) {
      let s = 0;
      for (let k = 0; k < n; k++) {
        const a = cods[cods.length - 2 - k], b = cods[cods.length - 1 - k];
        for (let y = M; y < r.H - M; y += P) for (let x = M; x < r.W - M; x += P) { const u = a[y * r.W + x], v = b[(y + dy) * r.W + x + dx]; if (u < 125 || v < 125) s += Math.min(30, Math.abs(u - v)); }
      }
      s *= 1 + Math.hypot(dx, dy) * 0.004;
      if (s < menor) (menor = s), (best = [dx, dy]);
    }
  return [best[0] * r.step * 111.32 * Math.cos(r.lat * RAD), -best[1] * r.step * 111.32];
}

let abierta: TresD | null = null;
export function abrirTresD(a: Abrir) {
  abierta?.cerrar();
  abierta = new TresD(a);
}

class TresD {
  private el = document.createElement('div');
  private modo: Modo;
  private a: Abrir;
  private dib: Dibujo | null = null;
  private d: Datos | null = null;
  /** Los datos del cielo (con altura medida) y los de la tormenta (con historia) son dos pedidos distintos. */
  private guardados = new Map<string, Promise<Datos>>();
  private astro: Astro | null = null;
  private v: Vista = { ojo: [0, 0, 0.02], az: 0, alt: 14, fov: 62, ex: 1, curva: 1 };
  private orb = { az: 20, alt: 32, d: 330, x: 0, y: 0 };
  /** A dónde va la vista al tocar una nube. */
  private hacia: { x: number; y: number; d: number } | null = null;
  private carteles: Cartel[] = [];
  private sensor: Sensores | null = null;
  private stream: MediaStream | null = null;
  private pedido = 0;
  private antes = 0;
  private i = 0;
  private anda = false;
  private color = 1;
  private cardinales = localStorage.getItem('nb.cardinales') !== '0';
  private movido = 0;
  private ult = 0;
  private espera = 0;
  private elegido: Cartel | null = null;
  private lentos = 0;
  private escala = 1;
  private luz = { t: 0, l: [] as number[] };
  private turno = 0;
  private quieto = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('no-anim');
  private volver = document.activeElement as HTMLElement | null;

  constructor(a: Abrir) {
    this.a = a;
    this.modo = a.modo;
    this.el.className = 'td';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', 'El cielo en 3D');
    this.el.tabIndex = -1;
    this.el.innerHTML = `<video class="td-v" muted playsinline hidden></video><canvas class="td-c"></canvas><div class="td-ls"></div><i class="td-mira" hidden></i>
      <div class="td-top"><button type="button" class="td-b" data-t="x" aria-label="Cerrar">✕</button><div class="td-rumbo" aria-live="off"></div><button type="button" class="td-b" data-t="foto" aria-label="Guardar una foto">${trazo(ICO.bajar, 21)}</button></div>
      <div class="td-aviso" role="status" hidden></div>
      <div class="td-intro" hidden></div>
      <div class="td-ab"><div class="td-ctl"></div><div class="td-ficha"></div><p class="td-fte"></p>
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
    this.el.focus();
    try {
      this.dib = new Dibujo(this.q('canvas'));
      if (liviano()) Object.assign(this.dib, { puntos: 60_000, pasos: 44 });
      this.dib.colores(Uint8Array.from({ length: 256 * 4 }, (_, k) => { const c = irEnhanced(-110 + ((k >> 2) / 255) * 140); return k % 4 === 3 ? 255 : c[3] ? c[k % 4] : [205, 214, 226][k % 4]; }));
    } catch (e) {
      console.warn(e);
      this.aviso('Este celular no puede dibujar en 3D. La cámara igual anda.');
    }
    this.medir();
    void this.ir(a.modo);
  }

  private q<T extends HTMLElement>(s: string) {
    return this.el.querySelector<T>(s)! as T & HTMLCanvasElement;
  }
  private aviso(t: string | null) {
    const a = this.q('.td-aviso');
    a.hidden = !t;
    a.textContent = t ?? '';
  }

  // ---------- datos ----------
  private traer(cielo: boolean, lon: number, lat: number): Promise<Datos> {
    const k = `${cielo},${lon.toFixed(1)},${lat.toFixed(1)}`;
    let p = this.guardados.get(k);
    if (!p) {
      p = this.pedirDatos(cielo, lon, lat);
      p.catch(() => this.guardados.delete(k));
      this.guardados.set(k, p);
    }
    return p;
  }
  private async pedirDatos(cielo: boolean, lon: number, lat: number): Promise<Datos> {
    // Alcanza con saber la zona: el lugar exacto no sale del celular.
    const f = await fetch(`/api/satelite/relieve?lon=${lon.toFixed(1)}&lat=${lat.toFixed(1)}&km=${cielo ? 300 : 200}${cielo ? '&cielo=1' : ''}`);
    if (!f.ok) throw new Error(f.status === 400 ? 'Ese lugar queda fuera de lo que cubre el satélite de Nubento.' : 'El satélite todavía no mandó la imagen. Probá en un rato.');
    const r = (await f.json()) as RelieveResponse, cods = r.cuadros.map((c) => bytes(c.ir)), cuadros: Float32Array[] = [];
    let max = new Float32Array(), c: Cielo | null = null;
    for (const [k, q] of r.cuadros.entries()) {
      const x = relieve(cods[k], r, q.n);
      max = x.max as typeof max;
      if (!cielo || !r.nubes) cuadros.push(enderezar(x.datos, r));
      await suspiro();
    }
    // La altura y el espesor medidos vienen solo de la última: es el cuadro de «ahora», con todas las nubes.
    if (r.nubes) {
      const alt = bytes(r.nubes.alto), tau = bytes(r.nubes.tau), q = r.cuadros.at(-1)!;
      cuadros.push(enderezar(relieveMedido(cods.at(-1)!, r, q.n, alt, tau), r));
      if (!cielo) r.cuadros.push(q);
      c = armarCielo(r, q.n, alt, tau);
    }
    const kx = 111.32 * Math.cos(r.lat * RAD), rayos = Array.from({ length: r.rayos.length / 3 }, (_, k) => ({ x: (r.rayos[k * 3] / 100) * kx, y: (r.rayos[k * 3 + 1] / 100) * 111.32, t: r.rayos[k * 3 + 2] }));
    return { r, cuadros, max, cielo: c, mov: corrimiento(cods, r), rayos: rayos.sort((a, b) => a.t - b.t) };
  }

  // ---------- modos ----------
  private async ir(m: Modo) {
    const n = ++this.turno;
    this.modo = m;
    this.elegido = null;
    this.el.dataset.modo = m;
    this.q('.td-intro').hidden = true;
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-m]')) b.setAttribute('aria-selected', String(b.dataset.m === m));
    if (m !== 'camara') this.apagarCamara();
    if (m === 'nubes') this.apagarSensor();
    this.q('.td-mira').hidden = m === 'nubes';
    this.q('.td-ficha').innerHTML = this.d ? '' : '<p class="td-carga">Buscando las nubes en el satélite…</p>';
    this.controles();
    if (m === 'camara' && !this.stream) this.intro();
    const casa = this.a;
    try {
      const d = await this.traer(m !== 'nubes', casa.lon, casa.lat);
      if (n !== this.turno) return;
      this.usar(d);
      if (m === 'cielo' || m === 'camara') Object.assign(this.v, { ojo: [...this.casa(), 0.02], ex: 1, curva: 1, giro: 0, fov: 62 });
      if (m === 'cielo' && !this.sensor) this.mirarAlgo();
      if (m === 'nubes') this.encuadrar();
      this.armar();
      this.controles();
      this.cuidado();
      this.pedir();
      void this.vestir(d, n);
    } catch (e) {
      if (n === this.turno) this.q('.td-ficha').innerHTML = `<p class="td-carga">${(e as Error).message}</p>`;
    }
  }

  private usar(d: Datos) {
    if (this.d === d) return;
    this.d = d;
    this.i = d.cuadros.length - 1;
    this.anda = false;
    this.dib?.poner(d.r, d.cuadros);
    this.dib?.piso(null);
  }
  /** Lo que tarda más y puede llegar después: el piso y dónde están el Sol y la Luna. */
  private async vestir(d: Datos, n: number) {
    const [p, astro] = await Promise.all([
      this.dib && this.modo !== 'camara' ? sacarPiso(d.r.lon, d.r.lat, d.r.km, liviano() ? 768 : 1280, this.modo === 'nubes').catch(() => null) : null,
      this.astro ?? import('../inicio/astro.ts').then((m) => m.calcular(this.a.lat, this.a.lon, Date.now())).catch(() => null),
    ]);
    if (n !== this.turno || this.d !== d || !this.el.isConnected) return;
    this.astro = astro;
    if (p) this.dib?.piso(p.img, d.r.lat, p.n, p.s, p.ancho);
    this.armar();
    this.pedir();
  }
  /** Dónde queda el lugar elegido, en km desde el centro de la maqueta (que está redondeado). */
  private casa(): [number, number] {
    return this.d ? aKm(this.d.r, this.a.lon, this.a.lat) : [0, 0];
  }

  private intro() {
    const i = this.q('.td-intro');
    i.hidden = false;
    i.innerHTML = `<h2>¿Qué nube es esa?</h2><p>Apuntá el celular al cielo y te dice el tipo de nube, qué altura tiene y a cuántos kilómetros está.</p>
      <button type="button" class="td-si" data-t="camara">${trazo(IC.camara, 20)}Prender la cámara</button><button type="button" class="td-no" data-m="cielo">Verlo dibujado</button><small>Lo que ve la cámara no se guarda ni sale de tu celular.</small>`;
  }
  private async camara() {
    // El permiso del iPhone para la brújula se pide en el mismo toque, antes que nada.
    const s = this.sensor ?? new Sensores(this.a.lon, this.a.lat, () => this.pedir()), brujula = this.sensor ? Promise.resolve(true) : s.prender();
    const i = this.q('.td-intro'), n = this.turno;
    try {
      if (!navigator.mediaDevices) throw new Error('sin');
      const st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (n !== this.turno || !this.el.isConnected) return void st.getTracks().forEach((t) => t.stop());
      this.stream = st;
    } catch (e) {
      const no = (e as Error).name === 'NotAllowedError';
      i.querySelector('p')!.textContent = no ? 'La cámara está bloqueada. Dale permiso a nubento.online en los ajustes del navegador y probá de nuevo, o miralo dibujado.' : 'No se pudo prender la cámara de este equipo. Podés mirarlo dibujado.';
      void brujula.then((ok) => ok && !this.sensor && s.apagar());
      return;
    }
    const v = this.q<HTMLVideoElement>('video') as HTMLVideoElement;
    v.srcObject = this.stream;
    v.hidden = false;
    this.q('canvas').hidden = true;
    i.hidden = true;
    await v.play().catch(() => undefined);
    const ok = await brujula;
    if (ok) this.sensor = s;
    else s.apagar();
    this.aviso(!ok ? 'Este equipo no tiene brújula: arrastrá para que los carteles queden sobre las nubes.' : s.sinNorte ? 'No llega el norte de la brújula: arrastrá hasta que coincida con lo que ves.' : null);
    this.cuidado();
    this.controles();
    this.pedir();
  }
  private apagarCamara() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.q('video').hidden = true;
    this.q('canvas').hidden = false;
  }
  private apagarSensor() {
    this.sensor?.apagar();
    this.sensor = null;
    this.v.giro = 0;
  }
  private cuidado() {
    const y = this.a.yo, d = this.d;
    if (!y || !d || (this.modo !== 'camara' && this.modo !== 'cielo')) return;
    const [x0, y0] = aKm(d.r, y.lon, y.lat), fin = (d.r.cuadros.at(-1)!.t - d.r.desde) / 1000 - 300;
    if (d.rayos.some((q) => q.t > fin && Math.hypot(q.x - x0, q.y - y0) < SAFE_KM)) this.aviso(`Hay rayos a menos de ${SAFE_KM} km: miralo desde adentro.`);
  }

  /** Al entrar se mira a lo más interesante: la tormenta que más alto se ve; si no hay, al norte. */
  private mirarAlgo() {
    const d = this.d!, cs = d.cielo ? vecinas(d.cielo, d.r.cuadros.at(-1)!.n, d.max) : [], t = cs.filter((c) => c.tipo === 'cb').sort((a, b) => b.alt - a.alt)[0];
    Object.assign(this.v, { az: this.a.hacia ?? t?.az ?? 0, alt: 15 });
  }
  private encuadrar() {
    this.orb = { az: this.orb.az, alt: 32, d: innerHeight > innerWidth ? 420 : 330, x: 0, y: 0 };
    if (this.d!.cuadros.length > 2 && !this.quieto) { this.i = 0; this.anda = true; }
  }

  // ---------- carteles ----------
  private armar() {
    const d = this.d, out: Cartel[] = [];
    if (!d) return;
    const poner = (p: V3, html: string, clase: string, prio: number, toque?: Cartel['toque']) => out.push({ p, az: 0, alt: 0, html, clase, prio, toque });
    const cielo = this.modo === 'cielo' || this.modo === 'camara';
    if (this.modo === 'nubes') {
      const q = d.r.cuadros[Math.round(this.i)] ?? d.r.cuadros.at(-1)!, [cx, cy] = this.casa(), vistos: number[][] = [];
      for (const [lon, lat, r, pm] of [...q.n].sort((a, b) => b[3] - a[3])) {
        const [x, y] = aKm(d.r, lon, lat);
        if (vistos.length > 5 || Math.hypot(x, y) > d.r.km * 0.8 || vistos.some((o) => Math.hypot(o[0] - x, o[1] - y) < 45)) continue;
        vistos.push([x, y]);
        const h = this.alturaEn(x, y, r);
        poner([x, y, h + 1.5], `<b><i style="background:${COLOR.cb}"></i>Tormenta</b><span>${kmAlto(h)} · ${pm >= 0.5 ? `${Math.round(pm)} rayos/min` : 'pocos rayos'}</span>`, 'cb', 5 + pm, { tipo: 'cb', techo: h, piso: 1.3, tau: 50, d: 0, az: 0, alt: 0, x, y, rayos: pm });
      }
      // En el cuadro de ahora también van las demás nubes, con su tipo.
      if (d.cielo && Math.round(this.i) === d.cuadros.length - 1)
        for (const n of repartidas(d.cielo)) if (!vistos.some((o) => Math.hypot(o[0] - n.x, o[1] - n.y) < 30)) poner([n.x, n.y, n.techo + 0.6], `<b><i style="background:${COLOR[n.tipo]}"></i>${NUBE[n.tipo].nombre}</b><span>${kmAlto(n.techo)}</span>`, n.tipo, 1, { ...n, az: 0, alt: 0 });
      if (this.a.yo) { const [x, y] = aKm(d.r, this.a.yo.lon, this.a.yo.lat); if (Math.hypot(x, y) < d.r.km) poner([x, y, 0], '<b>Vos</b>', 'yo', 90); }
      else if (!q.n.length) poner([cx, cy, 0], '<b>Tu lugar</b>', 'yo', 90);
    } else if (d.cielo) {
      for (const n of vecinas(d.cielo, d.r.cuadros.at(-1)!.n, d.max))
        poner([n.x, n.y, n.tipo === 'cb' ? n.techo * 0.8 : (n.techo + n.piso) / 2], `<b><i style="background:${COLOR[n.tipo]}"></i>${NUBE[n.tipo].nombre}</b><span>${kmAlto(n.techo)} de alto · ${km(n.d)}</span>`, n.tapada && cielo ? 'tapada' : n.tipo, n.tipo === 'cb' ? 60 - n.d / 10 : 20 - n.d / 20 - (n.tapada ? 12 : 0), n);
    }
    if (cielo) {
      const [x, y] = this.casa(), lejos = (az: number, alt: number): V3 => [x + Math.sin(az * RAD) * Math.cos(alt * RAD) * 1e4, y + Math.cos(az * RAD) * Math.cos(alt * RAD) * 1e4, Math.sin(alt * RAD) * 1e4];
      if (this.cardinales) for (let k = 0; k < 8; k++) poner(lejos(k * 45, 0), `<b>${['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][k]}</b>`, 'card', 80);
      const s = this.astro;
      if (s) {
        if (s.sol.alt > -1) poner(lejos(s.sol.az, s.sol.alt), '<i class="sol"></i><b>Sol</b>', 'astro', 70);
        if (s.luna.alt > 0) poner(lejos(s.luna.az, s.luna.alt), '<i class="luna"></i><b>Luna</b>', 'astro', 65);
        if (s.sol.alt < -5) for (const p of s.planetas) if (p.alt > 3 && p.mag < 2) poner(lejos(p.az, p.alt), `<i class="pla"></i><b>${p.nombre}</b>`, 'astro', 30);
      }
    }
    this.carteles = out.sort((a, b) => b.prio - a.prio);
    this.q('.td-ls').innerHTML = this.carteles.map((c, k) => `<${c.toque ? 'button type="button"' : 'div'} class="td-l td-${c.clase}" data-k="${k}">${c.html}</${c.toque ? 'button' : 'div'}>`).join('');
  }
  private alturaEn(x: number, y: number, r: number) {
    const d = this.d!, q = d.cuadros[Math.round(this.i)] ?? d.cuadros.at(-1)!;
    // El último tiene el tope sin suavizar; de los otros se toma de lo dibujado.
    if (Math.round(this.i) === d.cuadros.length - 1) return masAlto(d.max, d.r, x, y, r) || 8;
    return masAlto(Float32Array.from({ length: d.r.W * d.r.H }, (_, k) => q[k * 4]), d.r, x, y, r) || 8;
  }

  private ponerCarteles(M: Float32Array, v: Vista, w: number, h: number) {
    const ls = this.q('.td-ls').children as HTMLCollectionOf<HTMLElement>, puestos: number[][] = [], abajo = h - this.q('.td-ab').offsetHeight, cielo = this.modo === 'cielo' || this.modo === 'camara';
    // Los puntos cardinales van sobre el horizonte; si se apunta más alto, suben para que siempre se vean.
    const card = Math.tan(Math.max(0, v.alt - 9) * RAD) * 1e4;
    this.carteles.forEach((c, k) => {
      const e = ls[k];
      if (!e) return;
      // Lo del cielo muy lejano no baja con la curva de la Tierra.
      const p = proyectar(M, c.clase === 'card' || c.clase === 'astro' ? { ...v, curva: 0 } : v, c.clase === 'card' ? [c.p[0], c.p[1], card] : c.p), x = p ? p[0] * w : -999, y = p ? p[1] * h : 0, ancho = c.toque ? 74 : 26, alto = c.toque ? 21 : 13;
      const si = !!p && x > 8 && x < w - 8 && y > 62 && y < abajo - (c.toque ? 26 : 16) && (c === this.elegido || !puestos.some((q) => Math.abs(q[0] - x) < q[2] + ancho && Math.abs(q[1] - y) < q[3] + alto));
      e.style.visibility = si ? '' : 'hidden';
      if (!si) return;
      puestos.push([x, y, ancho, alto]);
      e.classList.toggle('on', c === this.elegido);
      e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,${cielo || c.clase === 'yo' ? '-50%' : '-100%'})`;
    });
  }

  // ---------- ficha ----------
  private ultima = '';
  private ficha() {
    const d = this.d, f = this.q('.td-ficha');
    if (!d) return;
    let h = '';
    const uno = (id: NubeId, t: { techo: number; d: number; tau: number }, titulo: string, donde: string) => `<div class="td-que"><i style="background:${COLOR[id]}"></i><div><small>${titulo}</small><h2>${NUBE[id].nombre}</h2><p>${NUBE[id].como}</p></div></div><dl><div><dt>Tope</dt><dd>${kmAlto(t.techo)}</dd></div><div><dt>Distancia</dt><dd>${t.d < 1 ? 'Arriba' : `${coma(t.d < 20 ? Math.round(t.d) : Math.round(t.d / 5) * 5)} km`}</dd></div><div><dt>${this.modo === 'nubes' ? 'Rayos' : 'Luz que tapa'}</dt><dd>${donde}</dd></div></dl>`;
    const tapa = (t: number) => (t < 1.5 ? 'Casi nada' : t < 5 ? 'Algo' : t < 20 ? 'Bastante' : 'Mucha');
    const e = this.elegido?.toque;
    if (this.modo === 'nubes') {
      const t = d.r.cuadros[Math.round(this.i)]?.t;
      h = e ? uno(e.tipo, { ...e, d: this.a.yo ? Math.hypot(...(aKm(d.r, this.a.yo.lon, this.a.yo.lat).map((q, k) => q - [e.x, e.y][k]) as [number, number])) : 0 }, `A las ${hhmm(t)}`, e.tipo !== 'cb' ? 'No' : e.rayos && e.rayos >= 0.5 ? `${Math.round(e.rayos)}/min` : 'Pocos').replace(this.a.yo ? '\0' : /<div><dt>Distancia.*?<\/div>/, '')
        : `<p class="td-pie">${d.r.cuadros.at(-1)!.n.length ? 'Girá con un dedo, acercate con dos y tocá una nube. La altura está al doble para que se note.' : 'Acá no hay tormentas con rayos ahora. Girá con un dedo, acercate con dos y tocá una nube.'}</p>`;
    } else if (!d.cielo) h = '<p class="td-pie">Todavía no llegó la altura de las nubes: se ven solo las altas, sin el nombre.</p>';
    else if (e) h = uno(e.tipo, e, `Al ${rumbo(e.az)}, ${punos(altoVisto((e.techo + e.piso) / 2, e.d))}${e.tapada ? '. Atrás de otra nube' : ''}`, tapa(e.tau));
    else {
      const o = this.v.ojo, xs = enDireccion(d.cielo, this.v.az, this.v.alt, [o[0], o[1], o[2]]), q = xs[0], otra = xs.find((x) => x.tipo !== q?.tipo), n = !xs.length && this.v.alt > 70 ? arriba(d.cielo) : null, z = q ?? n;
      h = z ? uno(z.tipo, z, 'Estás apuntando a', tapa(z.tau)) + (otra ? `<p class="td-atras">Atrás: ${NUBE[otra.tipo].nombre.toLowerCase()}, ${km(otra.d)}</p>` : '')
        : `<div class="td-que"><i class="libre"></i><div><small>Estás apuntando a</small><h2>${this.v.alt < -1 ? 'El suelo' : 'Cielo despejado'}</h2><p>${this.v.alt < -1 ? 'Subí la mirada para encontrar nubes.' : 'El satélite no ve nubes para ese lado. Las muy chiquitas se le escapan.'}</p></div></div>`;
    }
    if (h !== this.ultima) f.innerHTML = this.ultima = h;
  }
  /** Para qué lado girar hasta la tormenta por la que se entró. */
  private guia(): string {
    if (this.a.hacia === undefined) return '';
    const g = ((this.a.hacia - this.v.az + 540) % 360) - 180;
    return Math.abs(g) < 14 ? ' · acá está la tormenta' : g < 0 ? ' · ◀ tormenta' : ' · tormenta ▶';
  }
  private rotulo() {
    const v = this.v, r = this.q('.td-rumbo'), t = this.modo === 'nubes' ? `<b>${hhmm(this.d!.r.cuadros[Math.round(this.i)].t)}</b> · satélite` : `<b>${rumbo(v.az)}</b> · ${Math.max(0, Math.round(v.alt))}° de alto${this.guia()}`;
    if (r.innerHTML !== t) r.innerHTML = t;
  }

  private controles() {
    const c = this.q('.td-ctl'), d = this.d, b = (t: string, h: string, on = false, l = '') => `<button type="button" class="td-ch" data-t="${t}" aria-pressed="${on}"${l ? ` aria-label="${l}"` : ''}>${h}</button>`;
    let h = '';
    if (this.modo === 'nubes' && d && d.cuadros.length > 1) h = `${b('play', this.anda ? '❚❚' : '▶', false, this.anda ? 'Pausar' : 'Reproducir')}<input type="range" data-t="barra" min="0" max="${d.cuadros.length - 1}" step="0.05" value="${this.i}" aria-label="Hora"/>${b('color', 'Colores', !!this.color)}`;
    else if (this.modo !== 'nubes') h = b('card', 'Puntos cardinales', this.cardinales) + (this.modo === 'cielo' && matchMedia('(pointer: coarse)').matches ? b('brujula', 'Seguir el celular', !!this.sensor) : '');
    c.innerHTML = h;
    this.q('.td-fte').innerHTML = d ? `Satélite GOES-19 de la NOAA, ${hhmm(d.r.nubes?.t ?? d.r.cuadros.at(-1)!.t)}. Altura medida; lo de abajo del tope es estimado.${this.modo === 'camara' ? '' : ' Suelo: <a href="https://cloudless.eox.at" target="_blank" rel="noopener">EOxCloudless</a> (Copernicus Sentinel 2016 modificado), <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>.'}` : '';
  }

  // ---------- toques ----------
  private click = (e: Event) => {
    const t = e.target as HTMLElement, m = t.closest<HTMLElement>('[data-m]')?.dataset.m as Modo | undefined, k = t.closest<HTMLElement>('[data-k]')?.dataset.k;
    if (m) return void (m !== this.modo || m === 'nubes' ? this.ir(m) : 0);
    if (k !== undefined) {
      const c = this.carteles[Number(k)];
      if (!c.toque) return;
      this.elegido = this.elegido === c ? null : c;
      if (this.modo === 'nubes' && this.elegido) this.hacia = { x: c.p[0], y: c.p[1], d: Math.min(this.orb.d, c.toque.tipo === 'cb' ? 150 : 90) };
      return this.pedir();
    }
    switch (t.closest<HTMLElement>('[data-t]')?.dataset.t) {
      case 'x': return history.state?.td ? history.back() : this.cerrar();
      case 'foto': return void this.foto();
      case 'camara': return void this.camara();
      case 'play': if (this.i > this.d!.cuadros.length - 1.05) this.i = 0; this.anda = !this.anda; break;
      case 'color': this.color = this.color ? 0 : 1; break;
      case 'card': this.cardinales = !this.cardinales; localStorage.setItem('nb.cardinales', this.cardinales ? '1' : '0'); this.armar(); break;
      case 'brujula': return void this.brujula();
      default: return;
    }
    this.controles();
    this.pedir();
  };
  private async brujula() {
    if (this.sensor) this.apagarSensor();
    else {
      const s = new Sensores(this.a.lon, this.a.lat, () => this.pedir());
      if (await s.prender()) this.sensor = s;
      else (s.apagar(), this.aviso('Este equipo no tiene brújula o no dio permiso. Arrastrá con el dedo.'));
    }
    this.controles();
  }
  private tecla = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return history.state?.td ? history.back() : this.cerrar();
    const p = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!p || (e.target as HTMLElement).tagName === 'INPUT') return;
    e.preventDefault();
    this.mover(p[0] * -28, p[1] * 28);
  };
  private gestos() {
    const ps = new Map<number, [number, number]>(), z = this.el;
    let lejos = 0;
    const libre = (e: PointerEvent) => !(e.target as HTMLElement).closest('.td-ab, .td-top, .td-intro');
    z.addEventListener('pointerdown', (e) => { if (libre(e)) { ps.set(e.pointerId, [e.clientX, e.clientY]); lejos = 0; } });
    addEventListener('pointermove', this.mueve = (e) => {
      const a = ps.get(e.pointerId);
      if (!a) return;
      const dx = e.clientX - a[0], dy = e.clientY - a[1];
      if (ps.size === 2) {
        const o = [...ps].find(([k]) => k !== e.pointerId)![1], d0 = Math.hypot(a[0] - o[0], a[1] - o[1]), d1 = Math.hypot(e.clientX - o[0], e.clientY - o[1]);
        if (d0 > 10) this.zoom(d0 / d1);
        this.correr(dx / 2, dy / 2);
      } else if (e.shiftKey || e.buttons === 2) this.correr(dx, dy);
      else this.mover(dx, dy);
      lejos += Math.abs(dx) + Math.abs(dy);
      if (lejos > 12 && this.elegido && this.modo !== 'nubes') this.elegido = null;
      ps.set(e.pointerId, [e.clientX, e.clientY]);
    });
    addEventListener('pointerup', this.suelta = (e) => void ps.delete(e.pointerId));
    addEventListener('pointercancel', this.suelta);
    z.addEventListener('contextmenu', (e) => this.modo === 'nubes' && e.preventDefault());
    z.addEventListener('wheel', (e) => { if (!libre(e as unknown as PointerEvent)) return; e.preventDefault(); this.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
  }
  private mueve: (e: PointerEvent) => void = () => undefined;
  private suelta: (e: PointerEvent) => void = () => undefined;
  /** Con dos dedos (o Mayúsculas en la compu) se corre la maqueta. */
  private correr(dx: number, dy: number) {
    if (this.modo !== 'nubes' || !this.d) return;
    const o = this.orb, k = (o.d * 0.85) / innerHeight, a = o.az * RAD, y = dy / Math.max(0.35, Math.sin(o.alt * RAD)), R = this.d.r.km * 0.85;
    this.hacia = null;
    o.x += (-dx * Math.cos(a) + y * Math.sin(a)) * k;
    o.y += (dx * Math.sin(a) + y * Math.cos(a)) * k;
    const l = Math.hypot(o.x, o.y);
    if (l > R) { o.x *= R / l; o.y *= R / l; }
    this.pedir();
  }
  private zoom(k: number) {
    if (this.modo === 'nubes') this.orb.d = lim(this.orb.d * k, 22, 700);
    else if (this.modo !== 'camara') this.v.fov = lim(this.v.fov * k, 22, 85);
    this.pedir();
  }
  private mover(dx: number, dy: number) {
    this.movido = performance.now();
    const g = this.v.fov / innerHeight;
    if (this.modo === 'nubes') {
      this.orb.az = (this.orb.az - dx * 0.35 + 360) % 360;
      this.orb.alt = lim(this.orb.alt + dy * 0.25, 4, 85);
    } else if (this.sensor) this.sensor.ajuste = lim(this.sensor.ajuste - dx * g, -180, 180);
    else {
      this.v.az = (this.v.az - dx * g + 360) % 360;
      this.v.alt = lim(this.v.alt + dy * g, -8, 89);
    }
    this.pedir();
  }

  // ---------- cuadro a cuadro ----------
  private medir = () => {
    const c = this.q('canvas'), k = Math.min(densidad(), liviano() ? 1 : 1.75) * this.escala;
    c.width = Math.max(2, Math.round(innerWidth * k));
    c.height = Math.max(2, Math.round(innerHeight * k));
    this.pedir();
  };
  private visible = () => {
    if (document.hidden) { this.anda = false; this.antes = 0; }
    else this.pedir();
  };
  private pedir() {
    if (!this.pedido && this.el.isConnected) this.pedido = requestAnimationFrame(this.paso);
  }
  private paso = (t: number) => {
    this.pedido = 0;
    const d = this.d, dt = this.antes ? Math.min(0.1, (t - this.antes) / 1000) : 0;
    if (!d) return;
    const v = this.v;
    if (this.modo === 'nubes') {
      if (this.anda) {
        const n = d.cuadros.length - 1, a = Math.round(this.i);
        this.i = Math.min(n, this.i + dt * 0.9);
        if (this.i >= n) { this.anda = false; this.controles(); }
        if (Math.round(this.i) !== a) { this.elegido = null; this.armar(); }
        const b = this.el.querySelector<HTMLInputElement>('[data-t="barra"]');
        if (b) b.value = String(this.i);
      }
      const o = this.orb, h = this.hacia;
      if (h) {
        const k = this.quieto ? 1 : Math.min(1, dt * 3);
        o.x += (h.x - o.x) * k; o.y += (h.y - o.y) * k; o.d += (h.d - o.d) * k;
        if (Math.hypot(h.x - o.x, h.y - o.y) + Math.abs(h.d - o.d) < 1) this.hacia = null;
      }
      const r = o.alt * RAD, q = o.az * RAD;
      // Con las tarjetas abajo, el centro libre de la pantalla queda más arriba.
      Object.assign(v, { az: o.az, alt: -o.alt - 5, fov: 46, ex: EX, curva: 0, giro: 0, ojo: [o.x - Math.sin(q) * Math.cos(r) * o.d, o.y - Math.cos(q) * Math.cos(r) * o.d, Math.sin(r) * o.d + 14] });
    } else if (this.sensor?.mira) Object.assign(v, this.sensor.mira);
    if (this.modo === 'camara') v.fov = this.campoCamara();
    const w = innerWidth, h = innerHeight, live = this.modo !== 'nubes' && !this.quieto && this.modo !== 'camara' && !!d.rayos.length;
    if (this.dib && !this.q('canvas').hidden) {
      const ini = performance.now();
      this.dib.dibujar(v, this.escena(t, live));
      this.ritmo((this.hacia || this.anda || performance.now() - this.movido < 60) && t - this.ult < 250 ? t - this.ult : performance.now() - ini);
      this.ult = t;
    }
    this.rotulo();
    // La ficha primero: según su alto, los carteles tienen más o menos lugar.
    this.ficha();
    this.ponerCarteles(matriz(v, w / h), v, w, h);
    this.antes = t;
    if (this.hacia || this.anda) this.pedir();
    // Los rayos en vivo no necesitan más de 15 cuadros por segundo: cuida la batería.
    else if (live) { clearTimeout(this.espera); this.espera = window.setTimeout(() => this.pedir(), 66); }
    else this.antes = 0;
  };
  /** Si el equipo no llega, primero baja la definición y después el detalle de las nubes. */
  private ritmo(ms: number) {
    this.lentos = ms > 38 ? this.lentos + 1 : Math.max(0, this.lentos - 0.5);
    if (this.lentos < 14) return;
    this.lentos = 0;
    const d = this.dib!;
    if (d.puntos > 26_000) d.puntos *= 0.7;
    else if (d.pasos > 32) d.pasos = 32;
    else if (this.escala > 0.5) { this.escala *= 0.75; setTimeout(this.medir); }
  }
  /** Imágenes con hora distinta: la última puede estar dos veces (con las nubes medidas). */
  private pasosDe(d: Datos) {
    const q = d.r.cuadros, n = q.length - 1;
    return n && q[n].t === q[n - 1].t ? n - 1 : n;
  }
  private campoCamara(): number {
    const v = this.el.querySelector('video')!, a = v.videoWidth || 1080, b = v.videoHeight || 1920, e = Math.max(innerWidth / a, innerHeight / b);
    // La cámara principal de un celular abarca ~64° en su lado largo (aproximado: cambia un poco con el modelo).
    return (2 * Math.atan((Math.tan(32 * RAD) / (Math.max(a, b) / 2)) * (innerHeight / e / 2))) / RAD;
  }
  private escena(t: number, live: boolean): Escena {
    const d = this.d!, s = this.astro?.sol ?? { alt: 40, az: 330 }, a = Math.max(s.alt, 4) * RAD, z = s.az * RAD, tapado = this.modo === 'cielo' && !!d.cielo && (arriba(d.cielo)?.tau ?? 0) > 8, c = colores(s.alt, tapado ? 0.8 : 0.15, false);
    const q = d.r.cuadros, f = Math.floor(this.i), hora = q[f].t + (this.i - f) * ((q[f + 1]?.t ?? q[f].t) - q[f].t), fin = (q.at(-1)!.t - d.r.desde) / 1000;
    // En vivo se repiten los últimos minutos, 12 veces más rápido.
    const ahora = live ? fin - 300 + (((t / 1000) * 12) % 300) : (hora - d.r.desde) / 1000, ancho = this.modo === 'nubes' ? 160 : 8, xs: number[] = [], luces = this.luz;
    if (d.rayos.length && (live || this.modo === 'nubes'))
      for (const r of d.rayos) {
        const v = ahora - r.t;
        if (v < 0 || v > ancho) continue;
        // Donde iba la tormenta a la hora que se mira: si no, los de hace un rato quedan atrás.
        const f = ((live ? fin : ahora) - r.t) / 600;
        xs.push(r.x + d.mov[0] * f, r.y + d.mov[1] * f, 5 + ((r.t * 7) % 5), (1 - v / ancho) ** 1.5);
      }
    // La nube se prende de adentro, suave y como mucho dos veces por segundo.
    if (live && t - luces.t > 480) { luces.t = t; luces.l = xs.slice(-24); }
    const k = live ? Math.sin(Math.PI * Math.min(1, (t - luces.t) / 480)) : 0;
    return { i: this.i, mov: f < q.length - 1 && q[f + 1].t > q[f].t ? d.mov : [0, 0], deriva: [d.mov[0] * Math.min(this.i, this.pasosDe(d)), d.mov[1] * Math.min(this.i, this.pasosDe(d))], sol: [Math.sin(z) * Math.cos(a), Math.cos(z) * Math.cos(a), Math.sin(a)], dia: lim((s.alt + 6) / 14, this.modo === 'nubes' ? 0.55 : 0.06, 1), ocaso: lim(1 - Math.abs(s.alt - 2) / 9, 0, 1), color: this.modo === 'nubes' ? this.color * 0.85 : 0, arriba: rgb(c.arriba), abajo: rgb(c.abajo), luces: luces.l.map((v, n) => (n % 4 === 3 ? v * k * 0.1 : v)), rayos: Float32Array.from(xs) };
  }

  // ---------- foto ----------
  private async foto() {
    if (!this.d) return;
    const w = innerWidth, h = innerHeight, e = Math.min(2, devicePixelRatio || 1), c = document.createElement('canvas'), g = c.getContext('2d')!, v = this.el.querySelector('video')!;
    c.width = Math.round(w * e); c.height = Math.round(h * e);
    g.scale(e, e);
    if (this.stream && v.videoWidth) { const k = Math.max(w / v.videoWidth, h / v.videoHeight), a = v.videoWidth * k, b = v.videoHeight * k; g.drawImage(v, (w - a) / 2, (h - b) / 2, a, b); }
    else g.drawImage(this.q('canvas'), 0, 0, w, h);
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
    const n = this.d.r, t = this.modo === 'nubes' ? n.cuadros[Math.round(this.i)].t : (n.nubes?.t ?? n.cuadros.at(-1)!.t);
    g.font = '500 11px "Archivo Variable", system-ui, sans-serif'; g.fillStyle = '#c3d0e6'; g.fillText(`GOES-19 de la NOAA, ${new Date(t).toLocaleDateString('es-AR')} ${hhmm(t)}${this.modo === 'camara' ? '' : ' · Suelo: EOX, © OpenStreetMap'}`, 58, h - 17);
    c.toBlob((b) => b && void deliver(b, `nubento-cielo-${new Date(t).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.jpg`), 'image/jpeg', 0.92);
  }

  // ---------- salir ----------
  private atras = () => { if (!(history.state as { td?: boolean } | null)?.td) this.cerrar(); };
  cerrar() {
    if (!this.el.isConnected) return;
    this.turno++;
    cancelAnimationFrame(this.pedido);
    clearTimeout(this.espera);
    this.apagarCamara();
    this.apagarSensor();
    this.dib?.quitar();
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
