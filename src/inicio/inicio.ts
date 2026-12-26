/**
 * Pantalla de inicio: lo primero que se ve al abrir Nubento. Arriba del horizonte, el cielo del lugar; abajo, lo que se
 * mide en tierra, qué viene, qué hay alrededor y los próximos días. La barra de abajo lleva al mapa. El mapa (≈1 MB) no
 * se carga hasta que se lo pide.
 */
import '@fontsource-variable/archivo/wdth.css';
import './inicio.css';
import { trazo } from '../ui/salida.ts';
import type { Astro } from './astro.ts';
import type { InicioResponse } from '../../shared/inicio.ts';
import type { WarningsResponse } from '../../shared/warnings.ts';
import type { EstacionMeteo, HistorialEstacion, PuntoHist } from '../../shared/estaciones.ts';
import { rumbo } from '../../shared/estaciones.ts';
import { cosZenith } from '../../shared/sol.ts';
import { CHANCE_TEXT, nivelTexto, chanceOf, consensusDay, dayLevel, dayProbs, dayTemps, type ModelsPointResponse } from '../../shared/modelos.ts';
import { activeAt, groupWarnings, warningsAtPoint } from '../warnings/logic.ts';
import type { ModelsCard } from '../ui/modelos.ts';
import { esc } from '../ui/panel.ts';
import { markSvg } from '../ui/marca.ts';
import { nubiSvg } from '../asistente/personaje.ts';
import { animoDe, type Entrada } from '../asistente/respuestas.ts';
import type { Chat } from '../asistente/chat.ts';
import { iconoSvg, type Icono } from '../warnings/iconos.ts';
import type { PeligroId } from '../../shared/peligros.ts';
import { comoHtml } from './como.ts';
import { uso } from '../estadisticas.ts';
import { fuentesHtml } from './fuentes-mapas.ts';
import { consejosHtml, diaSevero, fechasDe, ingredientesHtml, severasHtml, tiraHtml } from './severo.ts';
import type { MapaRiesgo } from './mapa-riesgo.ts';
import { cieloCapas, molinoSvg, lunaSvg } from './cielo.ts';
import { ahoraDatos, cercanasHtml, cieloAhora, estacionHtml, porModeloHtml, proximasHtml, SIN_ESTACION } from './numeros.ts';
import { alrededorSvg, dichoTormenta, paraMirar, resumen } from './alrededor.ts';
import { cambioLuz, contraAyer, duracion, fecha, hora, n0, n1, nombreDia, rayoCerca, veredicto, type Veredicto } from './texto.ts';

export type Destino = 'satelite' | 'lluvia' | 'rayos' | 'tormentas' | 'alertas' | 'acp' | 'rios' | 'estaciones' | 'sondeos' | 'sinoptica';
export interface Lugar {
  lon: number;
  lat: number;
  nombre?: string | null;
}
export interface InicioCtx {
  /** Tu ubicación, si se conoce. */
  user(): { lon: number; lat: number } | null;
  /** Otro lugar que se está mirando. */
  otro(): Lugar | null;
  nombre(p: { lon: number; lat: number }): string | null;
  avisos(): WarningsResponse | null;
  modelos: ModelsCard;
  /** Botón de río crecido cerca, si hay. */
  rio(p: { lon: number; lat: number }): string;
  /** `en`: centrar ahí en vez de en tu lugar. */
  abrir(d: Destino, en?: { lon: number; lat: number }): void;
  abrirEstacion(e: EstacionMeteo): void;
  /** Una estación del ranking: el mapa va ahí y la ficha se abre cuando llegan los datos. */
  abrirTop(f: { id: string; lon: number; lat: number }): void;
  /** El mapa con un peligro marcado; `en`: centrado en esa tormenta. */
  abrirPeligro(q: PeligroId, en?: { lon: number; lat: number }): void;
  abrirRio(id: string): void;
  ubicar(): Promise<unknown>;
  buscar(): void;
  mirar(l: Lugar | null): void;
  campana(): void;
  campanaPrendida(): boolean;
  ajustes(): void;
  comentar(): void;
  comunidad(): void;
  /** El cielo en 3D: desde tu lugar o para girar. */
  tresD(m: 'cielo' | 'nubes', p: { lon: number; lat: number }, hacia?: number): void;
}

const CADA_MS = 2 * 60_000;
const DIA = 86_400_000;
const LS_RECIENTES = 'nb.lugares';
/** Sin ubicación se muestra el cielo de acá, dicho con todas las letras. */
const CAPITAL = { lon: -58.38, lat: -34.6 };

const ico = (d: string) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICO = {
  lluvia: ico('<circle cx="7" cy="16" r="3.4"/><path d="M9.600 13.600 18.500 5M12.700 4.800h6v6"/>'),
  satelite: ico('<path d="M7 17.5h9.5a3.8 3.8 0 0 0 .3-7.6 5.6 5.6 0 0 0-10.7 1.3A3.2 3.2 0 0 0 7 17.5z"/>'),
  rayos: ico('<path d="M13 2.5 5.5 13.5H11l-1 8 7.5-11H12z"/>'),
  alertas: ico('<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.2M12 17v.1"/>'),
  rios: ico('<path d="M3 8c3-2.6 6-2.6 9 0s6 2.6 9 0M3 13c3-2.6 6-2.6 9 0s6 2.6 9 0M3 18c3-2.6 6-2.6 9 0s6 2.6 9 0"/>'),
  sinoptica: ico('<path d="M3 15.5c5-6.500 12-7.500 18-4.500"/><path d="m6.500 11.500 1.300-5 3.700 3zM14 9l2.600-4.300 2.400 4.900z" fill="currentColor"/>'),
  estaciones: ico('<path d="M9.2 13.6V5.2a2.8 2.8 0 0 1 5.6 0v8.4a5 5 0 1 1-5.6 0Z"/><path d="M12 9v8"/>'),
  sondeos: ico('<path d="M12 2.8a5.4 5.4 0 0 1 5.4 5.6c0 3.2-2.6 5.4-4.3 7h-2.2c-1.7-1.6-4.3-3.8-4.3-7A5.4 5.4 0 0 1 12 2.8z"/><path d="M12 15.4v3M10 18.4h4v3h-4z"/>'),
  yo: ico('<circle cx="12" cy="8.300" r="3.700"/><path d="M4.800 20c.5-4 3.400-6.200 7.200-6.200s6.700 2.200 7.200 6.200"/>'),
  gente: ico('<circle cx="9" cy="8.5" r="3.4"/><path d="M2.8 19.5c.4-3.6 3-5.600 6.200-5.600s5.800 2 6.200 5.600M15.600 5.400a3.200 3.200 0 0 1 0 6.200M18 14.400c1.900.8 3 2.600 3.200 5.100"/>'),
  pin: ico('<path d="M12 21s6.6-6 6.6-11.4a6.6 6.6 0 0 0-13.2 0C5.4 15 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.3"/>'),
  campana: ico('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.6 2H4.4zM10 20.6a2.2 2.2 0 0 0 4 0"/>'),
  ajustes: ico('<path d="M4 7h8M18 7h2M4 17h2M12 17h8"/><circle cx="15" cy="7" r="2.4"/><circle cx="9" cy="17" r="2.4"/>'),
};
type Vista = 'ahora' | 'severo' | 'dias' | 'fuego' | 'agro' | 'tops' | 'cielo' | 'clima';
/** Las que no necesitan un lugar elegido. */
const SIN_LUGAR: Vista[] = ['fuego', 'agro', 'tops', 'cielo', 'clima'];
const VISTAS: [Vista, string][] = [['ahora', 'Ahora'], ['severo', 'Severo'], ['dias', 'Días'], ['fuego', 'Incendios y sequía'], ['agro', 'Agro'], ['tops', 'Tops'], ['cielo', 'Sol y Luna'], ['clima', 'Climatología']];
const LEVEL_CORTO = ['', 'Tormentas posibles', 'Pueden ser fuertes', 'Pueden ser severas'];
const DOCK: [Destino, string][] = [['satelite', 'Satélite'], ['lluvia', 'Seguimiento'], ['rayos', 'Rayos'], ['alertas', 'Alertas'], ['sinoptica', 'Frentes'], ['rios', 'Ríos'], ['estaciones', 'Estaciones'], ['sondeos', 'Sondeos']];

const clave = (p: { lon: number; lat: number }) => `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;

export class Inicio {
  visible = false;
  private host: HTMLElement;
  private c: InicioCtx;
  private datos: { k: string; at: number; d: InicioResponse } | null = null;
  private hist: { id: string; at: number; h: HistorialEstacion | null } | null = null;
  private astro: Astro | null = null;
  private motor: typeof import('./astro.ts') | null = null;
  private error = false;
  private timer: number | undefined;
  private pidiendo = '';
  private intentos = 0;
  private vista: Vista = 'ahora';
  /** Pestaña «Severo»: día elegido, y el mapa de riesgo (se carga recién al entrar). */
  private dia = 0;
  private riesgo: MapaRiesgo | null = null;
  private cargandoRiesgo = false;
  private chat: Promise<Chat> | null = null;
  private charla: Chat | null = null;

  constructor(host: HTMLElement, c: InicioCtx) {
    this.host = host;
    this.c = c;
    host.innerHTML = `
      <div class="ini-cielo"><svg class="ci" data-c="fondo" role="img"></svg><div class="ci-mov" aria-hidden="true"><svg class="ci ci-lejos" data-c="lejos"></svg><svg class="ci ci-lejos b" data-c="lejos"></svg><svg class="ci ci-cerca" data-c="cerca"></svg><svg class="ci ci-cae" data-c="lluvia"></svg></div><svg class="ci" data-c="frente" aria-hidden="true"></svg>${molinoSvg()}
        <header class="ini-top"><span class="ini-marca" aria-hidden="true">${markSvg('ini-mark')}</span>
          <button type="button" class="ini-lugar" data-i="buscar"></button>
          <button type="button" class="ini-b" data-i="campana" aria-label="Avisos al celu">${ICO.campana}<i></i></button>
          <button type="button" class="ini-b" data-i="ajustes" aria-label="Ajustes">${ICO.ajustes}</button></header>
        <div class="ini-aire"><div class="ini-carteles"><div data-s="mirar"></div><div class="ini-fcs"><a class="ini-fc" href="/fuentes/">${trazo('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.500M12 7.500v.1"/>', 16)}Fuentes y créditos</a><button type="button" class="ini-fc ini-ent" data-i="comu" hidden></button></div></div><button type="button" class="ini-b" data-i="vuelta">${trazo('<circle cx="12" cy="12" r="9"/><path d="M12 5.500l3 6.500H9z" fill="currentColor"/><path d="M9 12l3 6.500 3-6.500"/>', 23)}</button></div>
      </div>
      <main class="ini-suelo">
        <div data-s="lugares"></div>
        <div data-s="ahora" class="ini-ahora"></div>
        <div data-s="veredicto"></div>
        <div data-s="rayo"></div>
        <div data-s="tira"></div>
        <div data-s="rio"></div>
        <section class="nb-in" data-s="nubi" aria-label="Preguntale a Nubi"></section>
        <button type="button" class="ini-com" data-i="comu" hidden></button>
        <div class="ini-tabs" role="tablist" aria-label="Qué ver">${VISTAS.map(([v, t]) => `<button type="button" role="tab" data-v="${v}">${t}</button>`).join('')}</div>
        <div class="ini-cols" data-vista="ahora" role="tabpanel"><div><section data-s="tres"></section><section data-s="proximas" class="ini-sec"></section><section data-s="medido" class="ini-sec"></section><section data-s="dia" class="ini-sec"></section></div><div><section data-s="alrededor" class="ini-sec"></section><section data-s="cercanas" class="ini-sec"></section></div></div>
        <div class="ini-cols sv-orden" data-vista="severo" role="tabpanel"><div><section data-s="sevdia" class="ini-sec"></section><section data-s="sevfuentes" class="ini-sec">${fuentesHtml()}</section><section data-s="sevque" class="ini-sec"></section></div><div><section data-s="sevmapa" class="ini-sec"></section><section data-s="sevahora" class="ini-sec"></section><section data-s="sevcomo" class="ini-sec">${comoHtml()}</section></div></div>
        <div class="ini-cols" data-vista="dias" role="tabpanel"><section data-s="dias" class="ini-sec"></section><section data-s="modelos" class="ini-sec"></section></div>
        <section class="ini-sec cl" data-vista="fuego" data-s="fuego" role="tabpanel"></section>
        <section class="ini-sec cl" data-vista="agro" data-s="agro" role="tabpanel"></section>
        <section class="ini-sec tp" data-vista="tops" data-s="tops" role="tabpanel"></section>
        <div class="ini-cols" data-vista="cielo" role="tabpanel"><div><section data-s="sol" class="ini-sec"></section><section data-s="noche" class="ini-sec"></section></div><section data-s="luna" class="ini-sec"></section></div>
        <section class="ini-sec cl" data-vista="clima" data-s="clima" role="tabpanel"></section>
        <footer data-s="pie" class="ini-pie"></footer>
      </main>
      <nav class="ini-dock" aria-label="Ir al mapa">${DOCK.map(([d, t]) => `<button type="button" data-ir="${d}">${ICO[d as keyof typeof ICO]}<span>${t}</span></button>`).join('')}</nav>`;
    host.addEventListener('click', (e) => this.click(e));
    // La barra de abajo se desliza en el celu: el borde se desvanece mientras queden botones para ese lado.
    const dock = host.querySelector<HTMLElement>('.ini-dock')!;
    const bordes = () => {
      dock.classList.toggle('izq', dock.scrollLeft > 4);
      dock.classList.toggle('der', dock.scrollLeft + dock.clientWidth < dock.scrollWidth - 4);
    };
    dock.addEventListener('scroll', bordes, { passive: true });
    new ResizeObserver(bordes).observe(dock);
    host.querySelector<HTMLElement>('.ini-tabs')!.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      const i = VISTAS.findIndex(([v]) => v === this.vista);
      this.verTab(VISTAS[(i + d + VISTAS.length) % VISTAS.length][0]);
      host.querySelector<HTMLElement>('.ini-tabs [aria-selected="true"]')!.focus({ preventScroll: true });
    });
    for (const ev of ['pointerdown', 'pointermove'] as const)
      host.addEventListener(ev, (e) => {
        const svg = (e.target as Element).closest<SVGSVGElement>('.di-svg');
        if (svg) this.leer(svg, e.clientX);
      });
    // Lo que no se ve no se anima: así no gasta batería ni traba el celular.
    const ojo = new IntersectionObserver((xs) => { for (const x of xs) x.target.classList.toggle('fuera', !x.isIntersecting); }, { root: host });
    for (const x of host.querySelectorAll('.ini-cielo, [data-s=nubi]')) ojo.observe(x);
    new ResizeObserver(() => this.visible && this.pintarCielo()).observe(host.querySelector('.ini-cielo')!);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.visible) this.actualizar();
    });
  }

  mostrar(on: boolean) {
    this.visible = on;
    this.host.hidden = !on;
    document.documentElement.classList.toggle('en-inicio', on);
    clearInterval(this.timer);
    if (!on) return;
    this.timer = window.setInterval(() => {
      if (!document.hidden) this.actualizar();
    }, 60_000);
    this.actualizar();
    if (!this.motor)
      void import('./astro.ts').then((m) => {
        this.motor = m;
        this.pintar();
      }).catch(() => {});
  }

  private get lugar(): Lugar | null {
    return this.c.otro() ?? this.c.user();
  }

  /** Pide lo que haga falta para el lugar y dibuja. */
  actualizar() {
    if (!this.visible && !this.charla?.abierto) return;
    const p = this.lugar;
    if (p && (this.datos?.k !== clave(p) || Date.now() - this.datos.at > CADA_MS)) void this.pedir(p);
    this.pintar();
  }

  private async pedir(p: Lugar) {
    const k = clave(p);
    if (this.pidiendo === k) return;
    this.pidiendo = k;
    try {
      const r = await fetch(`/api/inicio?lat=${p.lat.toFixed(2)}&lon=${p.lon.toFixed(2)}`);
      if (!r.ok) throw new Error(String(r.status));
      const d = (await r.json()) as InicioResponse;
      const act = this.lugar;
      if (!act || clave(act) !== k) return;
      this.datos = { k, at: Date.now(), d };
      this.error = false;
      // Servidor recién prendido: faltan fuentes. Se vuelve a pedir pronto, sin insistir para siempre.
      const falta = !d.estacion || !d.tormentas || !d.rayos?.complete;
      this.intentos = falta ? this.intentos + 1 : 0;
      if (falta && this.intentos <= 6) {
        this.datos.at = Date.now() - CADA_MS;
        setTimeout(() => this.actualizar(), 12_000);
      }
      if (d.estacion) void this.historial(d.estacion.id);
    } catch {
      this.error = true;
    } finally {
      if (this.pidiendo === k) this.pidiendo = '';
      this.pintar();
    }
  }

  private async historial(id: string) {
    if (this.hist?.id === id && Date.now() - this.hist.at < 10 * 60_000) return;
    const antes = this.hist?.id === id ? this.hist.h : null;
    this.hist = { id, at: Date.now(), h: antes };
    try {
      const r = await fetch(`/api/estaciones/historial?id=${encodeURIComponent(id)}&dias=1`);
      if (r.ok && this.hist.id === id) this.hist.h = (await r.json()) as HistorialEstacion;
    } catch {
      this.hist.at = Date.now() - 9 * 60_000;
    }
    this.pintar();
  }

  private get dato(): InicioResponse | null {
    const p = this.lugar;
    return p && this.datos?.k === clave(p) ? this.datos.d : null;
  }
  /** Las últimas 24 h de la estación del lugar. */
  private get historia(): HistorialEstacion | null {
    return this.hist && this.hist.id === this.dato?.estacion?.id ? this.hist.h : null;
  }
  private get puntos(): PuntoHist[] {
    return this.historia?.puntos ?? [];
  }

  // ---------- dibujo ----------
  private poner(s: string, html: string) {
    const el = this.host.querySelector<HTMLElement>(`[data-s="${s}"]`)!;
    // Solo si cambió: así no se cierra lo que está abierto ni salta la lectura del gráfico.
    if ((el as HTMLElement & { _h?: string })._h === html) return;
    const abierto = el.querySelector('details')?.open ?? false;
    (el as HTMLElement & { _h?: string })._h = html;
    el.innerHTML = html;
    if (abierto) el.querySelector('details')?.setAttribute('open', '');
  }

  pintar() {
    this.charla?.pintar();
    if (!this.visible) return;
    const p = this.lugar;
    const now = Date.now();
    const q = p ?? CAPITAL;
    if (this.motor && (!this.astro || this.astro.lat !== q.lat || this.astro.lon !== q.lon || now - this.astro.at > 50_000)) this.astro = this.motor.calcular(q.lat, q.lon, now);
    const d = this.dato;
    const modelos = p ? (this.c.modelos.punto(p.lon, p.lat)?.data ?? null) : null;
    this.pintarCielo();
    const nombre = this.nombreLugar();
    this.host.querySelector('.ini-lugar')!.innerHTML = `${ICO.pin}<span>${esc(nombre)}</span>`;
    this.host.querySelector('.ini-lugar')!.setAttribute('aria-label', `${nombre}. Cambiar de lugar`);
    this.host.querySelector('[data-i="campana"]')!.classList.toggle('on', this.c.campanaPrendida());
    this.poner('lugares', this.lugaresHtml());
    this.poner('ahora', p ? this.ahoraHtml(d) : this.sinLugarHtml());
    this.poner('medido', p && d?.estacion ? estacionHtml(d.estacion, d.modelo ?? null, this.historia, now) : '');
    this.poner('cercanas', p && d ? cercanasHtml(d.cercanas ?? []) : '');
    const v = p ? veredicto({ now, p, inicio: d, avisos: this.c.avisos()?.data.features ?? null, modelos, sinRayo: true }) : null;
    this.poner('mirar', p ? this.mirarHtml(d) : '');
    this.poner('veredicto', v ? this.veredictoHtml(v) : '');
    const ra = p && d ? rayoCerca(d.rayos, this.datos!.at, now) : null;
    this.poner('rayo', ra ? `<button type="button" class="ini-ray${ra.cerca ? ' cerca' : ''}" data-ir="rayos">${ICO.rayos}<span><b>${ra.titulo}</b><small>${ra.texto}</small></span><i aria-hidden="true">›</i></button>` : '');
    this.poner('rio', p ? this.c.rio(p) : '');
    this.poner('nubi', p ? this.nubiHtml(v, cosZenith(p.lat, p.lon, now) > 0) : '');
    this.poner('tres', this.tresHtml(modelos));
    const fechas = fechasDe(modelos);
    if (this.dia >= fechas.length) this.dia = 0;
    this.poner('proximas', p ? proximasHtml(modelos, fechas, now) : '');
    this.poner('modelos', p ? porModeloHtml(modelos, fechas) : '');
    this.poner('tira', p && fechas.length ? tiraHtml(modelos!, fechas[0], d?.vivo, now) : '');
    this.poner('sevdia', p ? diaSevero(modelos, fechas, this.dia, now, d?.vivo) : '');
    this.poner('sevque', p && fechas.length ? ingredientesHtml(modelos!, fechas[this.dia], this.dia === 0 ? (d?.sondeo ?? null) : null, now) + consejosHtml(modelos!, fechas[this.dia], this.dia === 0 ? d?.vivo : null, this.dia === 0 ? now : undefined) : '');
    this.poner('sevahora', p && d ? severasHtml(d, now, this.acps(now)) : '');
    this.verVista();
    this.poner('alrededor', p && d ? this.alrededorHtml(d, p, now) : '');
    this.poner('dia', d?.estacion ? this.diaHtml(q) : '');
    this.poner('dias', p ? this.diasHtml(modelos, p) : '');
    const a = this.astro;
    this.poner('sol', a ? this.solHtml(a) : '');
    this.poner('luna', a ? this.lunaHtml(a) : '');
    this.poner('noche', a ? this.nocheHtml(a) : '');
    this.poner('pie', this.pieHtml());
    // Un punto en la barra solo cuando algo toca el lugar.
    const fs = this.c.avisos()?.data.features ?? [];
    const aviso = p ? warningsAtPoint(fs, p.lon, p.lat).some((f) => activeAt(f, now)) : false;
    this.host.querySelector('.ini-dock [data-ir="alertas"]')!.classList.toggle('hay', aviso);
    this.host.querySelector('.ini-dock [data-ir="rayos"]')!.classList.toggle('hay', !!d?.rayos?.within);
  }

  /** Avisos a muy corto plazo del SMN vigentes en todo el país; null: todavía no se sabe. */
  private acps(now: number): number | null {
    const fs = this.c.avisos()?.data.features;
    return fs ? groupWarnings(fs.filter((f) => f.properties.kind === 'acp' && activeAt(f, now))).length : null;
  }

  private verVista() {
    // Sin lugar se pueden ver los tops y el cielo.
    const v = this.lugar || SIN_LUGAR.includes(this.vista) ? this.vista : 'cielo';
    for (const b of this.host.querySelectorAll<HTMLElement>('.ini-tabs button')) {
      b.hidden = !this.lugar && !SIN_LUGAR.includes(b.dataset.v as Vista);
      b.setAttribute('aria-selected', String(b.dataset.v === v));
      b.tabIndex = b.dataset.v === v ? 0 : -1;
    }
    // Con seis pestañas no entran todas en un celular angosto: la elegida queda a la vista.
    const ts = this.host.querySelector<HTMLElement>('.ini-tabs')!, b = ts.querySelector<HTMLElement>('[aria-selected="true"]');
    if (b && ts.scrollWidth > ts.clientWidth) ts.scrollTo({ left: b.offsetLeft - ts.offsetLeft - (ts.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' });
    for (const x of this.host.querySelectorAll<HTMLElement>('[data-vista]')) x.hidden = x.dataset.vista !== v;
    if (v === 'severo') this.verRiesgo();
    if (v === 'tops') this.verTops();
    if (v === 'clima') this.verClima();
    if (v === 'agro') this.verAgro();
    if (v === 'fuego') this.verFuego();
    else void this.fuego?.then((f) => f.soltar());
  }
  private fuego: Promise<import('./incendios.ts').Incendios> | null = null;
  private verFuego() {
    this.fuego ??= import('./incendios.ts').then((m) => new m.Incendios(this.host.querySelector<HTMLElement>('[data-s="fuego"]')!, () => this.lugar));
    void this.fuego.then((f) => this.vista === 'fuego' && f.ver()).catch(() => (this.fuego = null));
  }
  private agro: Promise<import('./agro.ts').Agro> | null = null;
  private verAgro() {
    this.agro ??= import('./agro.ts').then((m) => new m.Agro(this.host.querySelector<HTMLElement>('[data-s="agro"]')!, () => this.lugar));
    void this.agro.then((a) => this.vista === 'agro' && a.ver()).catch(() => (this.agro = null));
  }
  private clima: Promise<import('./corredor.ts').Climatologia> | null = null;
  private verClima() {
    this.clima ??= import('./corredor.ts').then((m) => new m.Climatologia(this.host.querySelector<HTMLElement>('[data-s="clima"]')!, () => this.lugar));
    void this.clima.then((c) => this.vista === 'clima' && c.ver()).catch(() => (this.clima = null));
  }
  private tops: Promise<import('./tops.ts').Tops> | null = null;
  private verTops() {
    this.tops ??= import('./tops.ts').then((m) => new m.Tops(this.host.querySelector<HTMLElement>('[data-s="tops"]')!, { lugar: () => this.lugar, abrirEstacion: (f) => this.c.abrirTop(f), abrirRio: (id) => this.c.abrirRio(id) }));
    void this.tops.then((t) => t.ver()).catch(() => (this.tops = null));
  }
  private verRiesgo() {
    const p = this.lugar, fechas = p ? fechasDe(this.c.modelos.punto(p.lon, p.lat)?.data ?? null) : [];
    if (!fechas.length) return;
    if (this.riesgo) return this.riesgo.estado({ dia: this.dia, fechas, lugar: p, severas: this.dato?.severas?.lista ?? [], modelos: this.c.modelos.punto(p!.lon, p!.lat)?.data ?? null, vivo: this.dato?.vivo ?? null });
    if (this.cargandoRiesgo) return;
    this.cargandoRiesgo = true;
    void import('./mapa-riesgo.ts').then((m) => {
      this.riesgo = new m.MapaRiesgo(this.host.querySelector<HTMLElement>('[data-s="sevmapa"]')!, { mirar: (l) => { this.c.mirar(l); this.verTab('ahora'); this.host.scrollTo({ top: 0 }); }, como: () => this.verComo(), elige: (q) => this.verFuentes(q) });
      this.verRiesgo();
    }).catch(() => (this.cargandoRiesgo = false));
  }
  /** Las fuentes del mapa elegido quedan abiertas y las demás, cerradas. */
  private verFuentes(q: string) {
    for (const x of this.host.querySelectorAll<HTMLDetailsElement>('[data-s="sevfuentes"] details')) x.open = x.dataset.fq === q;
  }
  /** La explicación de los colores y las cuentas, con lo primero ya abierto. */
  private verComo() {
    const h = this.host.querySelector<HTMLElement>('[data-s="sevcomo"]')!;
    h.querySelector('details')!.open = true;
    h.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  private verTab(v: Vista) {
    uso(v);
    this.vista = v;
    this.verVista();
    const t = this.host.querySelector<HTMLElement>('.ini-tabs')!;
    if (t.getBoundingClientRect().top < 0) this.host.scrollTo({ top: this.host.scrollTop + t.getBoundingClientRect().top - 6 });
  }

  /** Para dónde eligió mirar; null: lo decide el dibujo. */
  private lado: 'N' | 'S' | null = null;
  private pintarCielo() {
    const box = this.host.querySelector<HTMLElement>('.ini-cielo')!;
    const svg = box.querySelector<SVGSVGElement>('.ci')!;
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    const q = this.lugar ?? CAPITAL;
    const d = this.dato;
    const alt = this.astro?.sol.alt ?? Math.asin(cosZenith(q.lat, q.lon, Date.now())) * (180 / Math.PI);
    // Si hay una tormenta para mirar, se mira hacia ella; si no, al norte, por donde pasa el Sol.
    const tm = paraMirar(d?.tormentas?.lista ?? []), lado = this.lado ?? (tm && tm.km > 0 && Math.cos((tm.hacia * Math.PI) / 180) < -0.05 ? 'S' : 'N');
    const vuelta = box.querySelector<HTMLElement>('[data-i=vuelta]')!;
    vuelta.dataset.lado = lado;
    vuelta.title = `Mirar al ${lado === 'N' ? 'sur' : 'norte'}`;
    vuelta.setAttribute('aria-label', vuelta.title);
    const cub = d ? (cieloAhora(d, Date.now())?.cubierto ?? 0) : 0;
    const vi = d?.estacion?.viento != null && d.estacion.dir !== null ? d.estacion : d?.modelo;
    const cs = cieloCapas({ mov: vi?.viento && vi.dir !== null ? { kmh: vi.viento, hacia: (vi.dir + 180) % 360 } : null, w, h, lado, sat: d?.cielo ?? null, tormentas: d?.tormentas?.lista ?? [], alt, astro: this.astro, nubes: d?.cielo ? d.cielo.tapa : cub, cubierto: cub, tormenta: !!d?.rayos?.within, viento: d?.estacion?.viento ?? d?.modelo?.viento ?? null });
    // Cada capa se vuelve a dibujar solo si cambió: lo que se está moviendo no salta.
    for (const e of box.querySelectorAll<SVGSVGElement & { visto?: string }>('[data-c]')) {
      const c = e.dataset.c as 'fondo' | 'lejos' | 'cerca' | 'lluvia' | 'frente', k = `${w},${h},${cs[c]}`;
      if (e.visto === k) continue;
      e.visto = k;
      e.setAttribute('viewBox', `0 0 ${c === 'cerca' ? 2 * w : w} ${c === 'lluvia' ? 2 * h : h}`);
      e.innerHTML = cs[c];
    }
    const mv = box.querySelector<HTMLElement>('.ci-mov')!, px = Math.abs(cs.paso);
    const mo = box.querySelector<SVGSVGElement>('.ci-molino')!;
    mo.classList.toggle('quieto', !cs.giro);
    mo.style.setProperty('--v', `${cs.giro.toFixed(1)}s`);
    mv.classList.toggle('va', px > 0);
    mv.style.setProperty('--t', px ? `${(w / px).toFixed(1)}s` : '0s');
    mv.style.setProperty('--d', `${(cs.paso * 2.5).toFixed(0)}px`);
    mv.style.setProperty('--s', cs.paso < 0 ? 'normal' : 'reverse');
    const s = this.astro?.sol, l = this.astro?.luna;
    svg.setAttribute('aria-label', `El cielo mirando al ${lado === 'N' ? 'norte' : 'sur'}${s && l ? `: Sol ${s.alt > 0 ? `a ${Math.round(s.alt)}° de altura` : 'debajo del horizonte'}, Luna ${l.alt > 0 ? `a ${Math.round(l.alt)}°` : 'debajo del horizonte'}` : ''}`);
  }

  private lugaresHtml() {
    const rec = this.recientes();
    if (!rec.length || (rec.length === 1 && !this.c.user())) return '';
    const act = this.c.otro();
    return `<div class="ini-chips" role="group" aria-label="Tus lugares">${this.c.user() ? `<button type="button" data-l="-1" aria-pressed="${!act}">Mi zona</button>` : ''}${rec
      .map((l, i) => `<button type="button" data-l="${i}" aria-pressed="${!!act && clave(act) === clave(l)}">${esc((l.nombre ?? '').split(',')[0])}</button>`)
      .join('')}</div>`;
  }

  private sinLugarHtml() {
    return `<div class="ini-sin"><h1>¿Cómo está el cielo donde estás?</h1><p>Decinos tu lugar y te mostramos qué se mide ahí, si viene algo y qué va a pasar. Mientras tanto, arriba está el cielo de Buenos Aires.</p>
      <div class="ini-acc"><button type="button" class="ini-pri" data-i="ubicar">Usar mi ubicación</button><button type="button" class="ini-sg" data-i="buscar">Buscar localidad</button></div></div>`;
  }

  private ahoraHtml(d: InicioResponse | null) {
    const e = d?.estacion, m = d?.modelo ?? null;
    if (!e && !m) return `<p class="ini-esp">${d ? 'No hay una estación oficial con datos recientes a menos de 120 km.' : this.error ? 'No pudimos conectarnos. Probamos de nuevo en un minuto.' : 'Buscando la estación más cercana…'}</p>`;
    const ay = e ? contraAyer(e.temp!, Date.parse(e.t), this.puntos) : '', c = cieloAhora(d!, Date.now());
    const st = e && e.st !== null && Math.abs(e.st - e.temp!) >= 1 ? `Se sienten ${n0(e.st)}°` : '';
    return `<div class="ini-temp"><p class="ini-num">${n0(e ? e.temp! : m!.temp)}<sup>°</sup></p>
        <div><p class="ini-cie">${esc(c?.txt ?? (st || 'Temperatura medida'))}</p>${c && st ? `<p>${st}</p>` : ''}${ay ? `<p>${ay}</p>` : ''}${e ? '' : `<p>Temperatura del modelo ${m!.nombre}</p>`}${c?.de ? `<p class="ini-de">${c.de}</p>` : ''}</div></div>${c?.luego ? `<p class="ini-luego">${c.luego}</p>` : ''}${ahoraDatos(e ?? SIN_ESTACION, m, e ? this.historia : null, this.astro?.sol ?? null, Date.now())}`;
  }

  private nubiHtml(v: Veredicto | null, dia: boolean) {
    const qs = v && (v.tono === 'rojo' || v.tono === 'naranja' || v.tono === 'amarillo') ? ['¿Viene una tormenta?', '¿Hay rayos cerca?', '¿Y mañana?'] : ['¿Hoy se come asado?', '¿Va a llover?', '¿Cuelgo la ropa?', '¿Llevo campera?'];
    return `<button type="button" class="nb-in-a" data-nubi>${nubiSvg(animoDe(v?.tono ?? null, dia))}<span><b>Preguntale a Nubi</b><i>Escribile lo que quieras saber…</i></span></button>
      <div class="nb-in-q">${qs.map((q) => `<button type="button" data-nubi="${q}">${q}</button>`).join('')}</div>`;
  }

  /** Abre el chat (se carga recién la primera vez) y, si viene una pregunta, la hace. */
  async charlar(q?: string, sondeo?: Parameters<import('../asistente/chat.ts').Chat['abrir']>[1]) {
    this.chat ??= import('../asistente/chat.ts').then(
      (m) =>
        new m.Chat({
          entrada: () => this.entrada(),
          nombre: () => this.nombreLugar(),
          ia: () => !!this.dato?.ia,
          abrir: (d, en) => this.c.abrir(d, en),
          buscar: () => this.c.buscar(),
          alAbrir: () => this.actualizar(),
        }),
    );
    try {
      this.charla = await this.chat;
      this.charla.abrir(q, sondeo);
    } catch {
      this.chat = null; // sin conexión: se puede volver a tocar
    }
  }

  private entrada(): Entrada | null {
    const p = this.lugar;
    if (!p) return null;
    const now = Date.now();
    return { now, p, inicio: this.dato, avisos: this.c.avisos()?.data.features ?? null, modelos: this.c.modelos.punto(p.lon, p.lat)?.data ?? null, tormentas: null, dia: cosZenith(p.lat, p.lon, now) > 0 };
  }

  private nombreLugar() {
    const p = this.lugar, otro = this.c.otro();
    return p ? (otro?.nombre ?? this.c.nombre(p) ?? (otro ? 'Punto elegido' : 'Tu ubicación')) : 'Elegí tu lugar';
  }

  /** Los tres días de un vistazo; tocar lleva al detalle. */
  private tresHtml(r: ModelsPointResponse | null) {
    const ok = r?.models.filter((m) => m.days.length) ?? [];
    if (!r || !ok.length) return '';
    const fs = [...new Set(ok.flatMap((m) => m.days.map((d) => d.date)))].sort().slice(0, 3);
    return `<button type="button" class="tr" data-v="dias" aria-label="Ver los próximos días">${fs
      .map((f, i) => {
        const ds = r.models.flatMap((m) => m.days.filter((d) => d.date === f));
        const L = dayLevel(ds), mm = consensusDay(ds).precip ?? 0, t = dayTemps(r.models, f);
        const pocas = L.level === 1 && chanceOf(L.wet, L.of) === 1, que = pocas ? 'Pocas chances de tormenta' : L.level ? LEVEL_CORTO[L.level] : mm >= 1 ? 'Lluvia' : 'Sin lluvia';
        return `<span class="tr-d"><b>${nombreDia(f, i)}</b>${iconoSvg(L.level && !pocas ? 'tormenta' : mm >= 1 ? 'lluvia' : 'sol', `l${L.level}`)}<span class="tr-t">${t.tmax !== null ? `<b>${n0(t.tmax)}°</b> ` : ''}${t.tmin !== null ? `${n0(t.tmin)}°` : ''}</span><i>${que}</i></span>`;
      })
      .join('')}</button>`;
  }

  private veredictoHtml(v: Veredicto) {
    const t = `<h2>${esc(v.titulo)}</h2><p>${esc(v.texto)}</p>`;
    return v.ir ? `<button type="button" class="ini-ver t-${v.tono}" data-ir="${v.ir}">${t}<span class="ini-ir">${v.ir === 'acp' || v.ir === 'alertas' ? 'Ver el aviso' : 'Ver en el mapa'}</span></button>` : `<div class="ini-ver t-${v.tono}">${t}</div>`;
  }

  /** La tormenta se puede buscar en el cielo dibujado. Solo si se está mirando el lugar propio. */
  private mirarHtml(d: InicioResponse | null) {
    const t = this.c.otro() ? null : paraMirar(d?.tormentas?.lista ?? []);
    if (!t) return '';
    const r = rumbo(t.hacia), que = t.km === 0 ? 'Tormenta sobre tu zona' : t.eta !== null && !t.baja ? `${t.firme === false ? 'Puede venir' : 'Se acerca'} una tormenta del ${r}` : `Tormenta al ${r}, a ${n0(t.km)} km`;
    // Con la tormenta encima no se invita a salir a apuntar: se abre el mapa en 3D.
    const con = t.km > 0;
    return `<button type="button" class="ini-mirar" data-tresd="${con ? 'cielo' : 'nubes'}" data-hacia="${Math.round(t.hacia)}">${trazo('<path d="M8 17.500h8.500a3.500 3.500 0 0 0 .4-7 5.300 5.300 0 0 0-10.200-.7A3.900 3.900 0 0 0 8 17.500z"/>', 24)}<span><b>${que}</b><small>${con ? 'Mirá dónde está en tu cielo' : 'Podés verla en Nubes 3D'}</small></span></button>`;
  }

  private alrededorHtml(d: InicioResponse, p: Lugar, now: number) {
    const ts = d.tormentas?.lista ?? [];
    return `<h2>A tu alrededor</h2><p class="ini-sub">${resumen(d)}${d.tormentas ? `. Satélite de las ${hora(Date.parse(d.tormentas.hora))}` : ''}.</p>
      <button type="button" class="al-b" data-ir="tormentas" aria-label="Ver las tormentas en el mapa">${alrededorSvg(d, p)}</button>
      <p class="al-ley"><span><i class="t"></i>Nube de tormenta</span><span><i class="y"></i>Rayo</span>${ts.some((t) => t.mov && t.mov.kmh >= 10) ? '<span><i class="m"></i>Adónde va en 30 min</span>' : ''}<span><b>24°</b> Estaciones</span></p>
      ${ts.length ? `<ul class="al-l">${ts.slice(0, 4).map((t) => { const x = dichoTormenta(t, now); return `<li><b>${x.que}</b><span>${x.como}</span></li>`; }).join('')}</ul>` : ''}
      <div class="ini-3d"><button type="button" data-tresd="cielo">${trazo('<path d="M8 17.500h8.500a3.500 3.500 0 0 0 .4-7 5.300 5.300 0 0 0-10.200-.7A3.900 3.900 0 0 0 8 17.500z"/>', 25)}<span><b>Tu cielo</b><small>Qué nubes tenés cerca</small></span></button><button type="button" data-tresd="nubes">${trazo('<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z"/><path d="M4 7.500l8 4.500 8-4.500M12 12v9"/>', 25)}<span><b>Nubes 3D</b><small>Girá y acercate a las tormentas</small></span></button></div>`;
  }

  /** Últimas 24 h de temperatura de la estación, con la noche sombreada. */
  private diaHtml(q: { lon: number; lat: number }) {
    const ps = this.puntos.filter((x) => x[1] !== null);
    if (ps.length < 6) return '';
    const g = this.escalaDia(ps);
    const f = (x: number) => x.toFixed(1);
    let noche = '', ini: number | null = null;
    for (let t = g.t0; t <= g.t1 + 1; t += 10 * 60_000) {
      const osc = cosZenith(q.lat, q.lon, t) < -0.0145;
      if (osc && ini === null) ini = t;
      if (ini !== null && (!osc || t + 10 * 60_000 > g.t1)) {
        noche += `<rect x="${f(g.x(ini))}" width="${f(g.x(Math.min(t, g.t1)) - g.x(ini))}" y="0" height="${g.H - 20}" class="di-n"/>`;
        ini = null;
      }
    }
    const max = ps.reduce((a, b) => (b[1]! > a[1]! ? b : a)), min = ps.reduce((a, b) => (b[1]! < a[1]! ? b : a));
    let d = '', prev = 0;
    for (const x of ps) {
      d += `${d && x[0] - prev < 3.2 * 3600_000 ? 'L' : 'M'}${f(g.x(x[0]))} ${f(g.y(x[1]!))}`;
      prev = x[0];
    }
    const marca = (x: PuntoHist, arriba: boolean) => `<circle cx="${f(g.x(x[0]))}" cy="${f(g.y(x[1]!))}" r="4" class="di-p"/><text x="${f(Math.max(16, Math.min(g.W - 16, g.x(x[0]))))}" y="${f(g.y(x[1]!) + (arriba ? -10 : 19))}" text-anchor="middle" class="di-v">${n0(x[1]!)}°</text>`;
    let hs = '';
    for (let t = Math.ceil((g.t0 - 3 * 3600_000) / (6 * 3600_000)) * 6 * 3600_000 + 3 * 3600_000; t <= g.t1; t += 6 * 3600_000) if (g.x(t) > 14 && g.x(t) < g.W - 14) hs += `<text x="${f(g.x(t))}" y="${g.H - 4}" text-anchor="middle">${hora(t)}</text>`;
    const mm = this.hist?.h?.extremos.mm;
    const rf = this.hist?.h?.extremos.rafaga;
    return `<h2>Tus últimas 24 horas</h2><p class="ini-sub" data-lee>Máxima ${n0(max[1]!)}° a las ${hora(max[0])}, mínima ${n0(min[1]!)}° a las ${hora(min[0])}${rf ? `. Ráfaga más fuerte: ${n0(rf[0])} km/h` : ''}${mm ? `. Lluvia: ${n1(mm)} mm` : ''}.</p>
      <svg viewBox="0 0 ${g.W} ${g.H}" class="di-svg" role="img" aria-label="Temperatura medida en las últimas 24 horas">${noche}<path d="${d}" class="di-l"/>${marca(max, true)}${max === min ? '' : marca(min, false)}${hs}<g class="di-c" hidden><line y1="0" y2="${g.H - 20}"/><circle r="5"/></g></svg>
      <p class="ini-fte">${ps.some((x, i) => i && x[0] - ps[i - 1][0] > 3.2 * 3600_000) ? 'La estación no informó todas las horas: la máxima y la mínima son de lo que hay. ' : 'Medido por la estación. '}Lo sombreado es la noche. Deslizá el dedo para ver cada hora.</p>`;
  }
  private escalaDia(ps: PuntoHist[]) {
    const W = 360, H = 150;
    const t0 = ps[0][0], t1 = ps[ps.length - 1][0];
    const vs = ps.map((x) => x[1]!);
    const a = Math.min(...vs), b = Math.max(...vs, a + 4);
    return { W, H, t0, t1, x: (t: number) => ((t - t0) / (t1 - t0)) * W, y: (v: number) => 26 + (1 - (v - a) / (b - a)) * (H - 20 - 26 - 24) };
  }
  private leer(svg: SVGSVGElement, clientX: number) {
    const ps = this.puntos.filter((x) => x[1] !== null);
    if (ps.length < 6) return;
    const g = this.escalaDia(ps);
    const r = svg.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * g.W;
    const b = ps.reduce((a, p) => (Math.abs(g.x(p[0]) - x) < Math.abs(g.x(a[0]) - x) ? p : a));
    const c = svg.querySelector('.di-c')!;
    c.removeAttribute('hidden');
    c.setAttribute('transform', `translate(${g.x(b[0])} 0)`);
    c.querySelector('circle')!.setAttribute('cy', String(g.y(b[1]!)));
    svg.parentElement!.querySelector('[data-lee]')!.innerHTML = `<b>${hora(b[0])}: ${n1(b[1]!)} °C</b>${b[2] !== null ? `, humedad ${n0(b[2])} %` : ''}${b[3] !== null ? `, viento ${n0(b[3])} km/h` : ''}`;
  }

  private diasHtml(r: ModelsPointResponse | null, p: Lugar) {
    const ok = r?.models.filter((m) => m.days.length) ?? [];
    if (!r || !ok.length) return `<h2>Próximos días</h2><p class="ini-sub">${r ? 'Los modelos se están calculando: tarda unos minutos.' : 'Cargando el pronóstico…'}</p>`;
    const fechas = [...new Set(ok.flatMap((m) => m.days.map((d) => d.date)))].sort().slice(0, 3);
    const ts = fechas.map((f) => dayTemps(r.models, f));
    const lo = Math.min(...ts.map((t) => t.tmin ?? 99)), hi = Math.max(...ts.map((t) => t.tmax ?? -99), lo + 1);
    const filas = fechas.map((f, i) => {
      const ds = r.models.flatMap((m) => m.days.filter((d) => d.date === f));
      const L = dayLevel(ds), cd = consensusDay(ds), t = ts[i], rf = dayProbs(ds).sgust.c;
      const dia = nombreDia(f, i);
      const ext = [
        L.level ? ['tormenta', `Probabilidad ${CHANCE_TEXT[chanceOf(L.wet, L.of)].toLowerCase()}${cd.peakHour !== null ? `, cerca de las ${cd.peakHour} h` : ''}`] : null,
        cd.precip !== null && cd.precip >= 1 ? ['lluvia', `Unos ${n0(cd.precip)} mm`] : null,
        L.level >= 2 && rf >= 2 ? ['viento', `Probabilidad ${CHANCE_TEXT[rf].toLowerCase()} de ráfagas con las tormentas`] : cd.gust !== null && cd.gust * 3.6 >= 40 ? ['viento', `Ráfagas de ${n0(cd.gust * 3.6)} km/h`] : null,
      ].filter((x): x is [Icono, string] => !!x);
      const bar = t.tmin !== null && t.tmax !== null ? `<span class="pd-t"><i>${n0(t.tmin)}°</i><s><u style="left:${(((t.tmin - lo) / (hi - lo)) * 100).toFixed(0)}%;right:${(((hi - t.tmax) / (hi - lo)) * 100).toFixed(0)}%"></u></s><b>${n0(t.tmax)}°</b></span>` : '';
      return `<li><div class="pd-c"><strong>${dia}</strong>${bar}</div><p class="pd-n l${L.level}">${L.level || ext.length ? nivelTexto(L) : 'Sin tormentas ni lluvia importante'}</p>${ext.length ? `<ul class="pd-x">${ext.map(([i, x]) => `<li>${iconoSvg(i)}${x}</li>`).join('')}</ul>` : ''}</li>`;
    });
    return `<h2>Próximos días</h2><ul class="pd">${filas.join('')}</ul>
      <details class="pd-d"><summary>Ver granizo, ráfagas y superceldas por modelo</summary>${this.c.modelos.homeHtml(p.lon, p.lat)}</details>
      <p class="ini-fte">Acuerdo entre ECMWF, GFS e ICON; temperaturas del ECMWF. Es pronóstico: puede cambiar.</p>`;
  }

  private solHtml(a: Astro) {
    const s = a.sol;
    const x = (t: number | null) => (t === null ? null : ((t - a.dia) / DIA) * 100);
    // La barra del día: cada tramo con su luz real.
    const [am, pm] = [0, 1].map((i) => [s.astro[i], s.nautico[i], s.civil[i], i ? s.sePone : s.sale].map(x));
    const cortes = am.every((v) => v !== null) && pm.every((v) => v !== null);
    const C = ['var(--n0)', 'var(--n1)', 'var(--n2)', 'var(--n3)', 'var(--n4)'];
    let bg = '';
    if (cortes) {
      const st: string[] = [];
      let d = 0;
      [...(am as number[]), ...([...pm].reverse() as number[]), 100].forEach((v, i) => {
        st.push(`${C[i <= 4 ? i : 8 - i]} ${d.toFixed(2)}% ${v.toFixed(2)}%`);
        d = v;
      });
      bg = `linear-gradient(90deg,${st.join(',')})`;
    }
    const falta = s.alt > -0.8 && s.sePone && s.sePone > a.at ? `Quedan ${duracion(s.sePone - a.at)} de sol` : s.sale && s.sale > a.at ? `Faltan ${duracion(s.sale - a.at)} para que salga` : 'El Sol ya se puso';
    const h = (t: number | null) => (t === null ? '—' : hora(t));
    return `<h2>El Sol, hoy</h2><p class="ini-sub">${falta}.</p>
      ${bg ? `<div class="so-b" style="background:${bg}" role="img" aria-label="Noche, crepúsculo y día en 24 horas"><i style="left:${x(a.at)!.toFixed(2)}%"></i></div><p class="so-h"><span>0 h</span><span>6 h</span><span>12 h</span><span>18 h</span><span>24 h</span></p>` : ''}
      <dl class="ini-med">
        <div><dt>Sale</dt><dd><b>${h(s.sale)}</b> <span>aclara desde las ${h(s.civil[0])}</span></dd></div>
        <div><dt>Se pone</dt><dd><b>${h(s.sePone)}</b> <span>oscurece a las ${h(s.civil[1])}</span></dd></div>
        <div><dt>Más alto</dt><dd><b>${h(s.medio.t)}</b> <span>a ${Math.round(s.medio.alt)}° del horizonte</span></dd></div>
        ${s.luz !== null ? `<div><dt>Horas de luz</dt><dd><b>${duracion(s.luz)}</b> <span>${s.cambio !== null ? cambioLuz(s.cambio) : ''}</span></dd></div>` : ''}
        <div><dt>Luz dorada</dt><dd><b>${h(s.dorada[1])}</b> <span>hasta que se pone, para fotos</span></dd></div>
        <div><dt>Noche cerrada</dt><dd><b>${h(s.astro[1])}</b> <span>para ver estrellas</span></dd></div>
      </dl>`;
  }

  private lunaHtml(a: Astro) {
    const l = a.luna;
    const Q = ['Nueva', 'Creciente', 'Llena', 'Menguante'];
    const mini = (q: number) => `<svg viewBox="-13 -13 26 26" width="26" height="26" aria-hidden="true">${lunaSvg({ ilum: q === 0 ? 0 : q === 2 ? 1 : 0.5, limbo: q === 1 ? 270 : 90, giro: 180 }, 12, `lm${q}`)}</svg>`;
    // En qué momento es cada cosa: hoy, o con la fecha.
    const cu = (t: number | null) => (t === null ? '—' : `${t < a.dia + DIA ? '' : t < a.dia + 2 * DIA ? 'mañana ' : `${fecha(t)}, `}${hora(t)}`);
    return `<h2>La Luna</h2><div class="lu"><svg viewBox="-104 -104 208 208" class="lu-g" role="img" aria-label="${l.nombre}, ${Math.round(l.ilum * 100)} % iluminada">${lunaSvg(l, 100, 'lg', true)}</svg>
      <div><p class="lu-n">${l.nombre}</p><p class="lu-p"><b>${Math.round(l.ilum * 100)} %</b> iluminada</p><p>${l.alt > 0 ? `Se la ve ahora, al ${rumbo(l.az)}` : `Vuelve a salir: ${cu(l.sale)}`}</p></div></div>
      <dl class="ini-med">
        <div><dt>Sale</dt><dd><b>${cu(l.sale)}</b></dd></div><div><dt>Se pone</dt><dd><b>${cu(l.sePone)}</b></dd></div>
        <div><dt>Edad</dt><dd><b>${n1(l.edad)} días</b> <span>desde la nueva</span></dd></div><div><dt>Distancia</dt><dd><b>${n0(Math.round(l.km / 100) * 100)} km</b></dd></div>
      </dl>
      <ol class="lu-f">${l.fases.map((f) => `<li>${mini(f.q)}<b>${Q[f.q]}</b><span>${fecha(f.t)}</span>${f.super ? '<span>superluna</span>' : ''}</li>`).join('')}</ol>
      <p class="ini-fte">Dibujada como se la ve desde tu lugar: en el hemisferio sur, al revés que en las fotos del norte.</p>`;
  }

  private nocheHtml(a: Astro) {
    const pl = a.planetas.map((p) => {
      const cuando = p.todaLaNoche ? 'Toda la noche' : p.desde! < a.at + 15 * 60_000 && a.sol.alt < -6 ? `Ahora, hasta las ${hora(p.hasta!)}` : `De ${hora(p.desde!)} a ${hora(p.hasta!)}`;
      return `<li><b>${p.nombre}</b><span>${cuando}, al ${rumbo(p.hacia)}${p.mag < -3.5 ? '. Lo más brillante después de la Luna' : p.mag < -1 ? '. Muy brillante' : ''}</span></li>`;
    });
    const ec = a.eclipses.map((e) => {
      const d = Math.ceil((e.t - a.at) / DIA);
      const cuando = new Date(e.t).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' });
      return `<li><b>Eclipse de ${e.que === 'sol' ? 'Sol' : 'Luna'} ${e.tipo}</b><span>${cuando}, ${e.t > a.at ? `en ${n0(d)} ${d === 1 ? 'día' : 'días'}` : 'ahora'}. De ${hora(e.desde)} a ${hora(e.hasta)}; a las ${hora(e.t)} se tapa ${e.tapa > 0.995 ? 'por completo' : `el ${Math.round(e.tapa * 100)} %`}.${e.que === 'sol' ? ' Nunca lo mires sin filtro para eclipses.' : ''}</span></li>`;
    });
    const ds = Math.max(1, Math.ceil((a.estacion.t - a.at) / DIA));
    return `<h2>Esta noche, a simple vista</h2>${pl.length ? `<ul class="al-l">${pl.join('')}</ul>` : '<p class="ini-sub">Esta noche no hay planetas altos para ver a simple vista.</p>'}
      <h2>Lo que viene en el cielo</h2><ul class="al-l">${ec.join('')}<li><b>Empieza ${a.estacion.nombre}</b><span>${fecha(a.estacion.t)} a las ${hora(a.estacion.t)}, en ${ds} ${ds === 1 ? 'día' : 'días'}</span></li></ul>
      <p class="ini-fte">Sol, Luna, planetas y eclipses: calculados para tu lugar con Astronomy Engine. Suponen horizonte despejado: sierras y edificios cambian las horas.</p>`;
  }

  private pieHtml() {
    return `<a class="ini-fp" href="/fuentes/"><b>Fuentes y créditos</b><span>De dónde sale cada dato. ¿Algo es tuyo? Escribinos</span></a>
      <button type="button" class="ini-sg" data-i="comentar">¿Algo anda mal o tenés una idea? Contanos</button>
      <a class="ini-sg" href="/terminos/">Términos y privacidad</a>
      <p>Datos: SMN, INA, INUMET, DMH, aeropuertos (METAR), GOES-19 (NOAA), ECMWF, GFS e ICON. Horas de Argentina. Nubento no reemplaza los avisos oficiales.</p>
      <p class="ini-autor">Desarrollado por <b>Alexander Gonzalez / Stratos Weather</b><br>Contacto: <a href="mailto:aalexandergonzalez5@gmail.com">aalexandergonzalez5@gmail.com</a></p>`;
  }

  // ---------- lugares recientes ----------
  private recientes(): Lugar[] {
    try {
      const v = JSON.parse(localStorage.getItem(LS_RECIENTES) ?? '[]');
      return Array.isArray(v) ? v.filter((l) => Number.isFinite(l?.lon) && Number.isFinite(l?.lat) && typeof l.nombre === 'string').slice(0, 4) : [];
    } catch {
      return [];
    }
  }
  recordar(l: Lugar) {
    const x = [{ lon: +l.lon.toFixed(2), lat: +l.lat.toFixed(2), nombre: l.nombre }, ...this.recientes().filter((r) => clave(r) !== clave(l))].slice(0, 4);
    localStorage.setItem(LS_RECIENTES, JSON.stringify(x));
  }

  /** Botón de la cuenta: aparece solo si el servidor puede mandar códigos. null: sin cuenta. El de abajo es de la comunidad. */
  comunidad(yo: { nombre: string; sinLeer: number; enVivo: boolean } | null, social: boolean) {
    const b = this.host.querySelector<HTMLElement>('.ini-com')!;
    b.hidden = !social;
    // Lo mismo, arriba de todo: abajo no lo encontraba nadie.
    const e = this.host.querySelector<HTMLElement>('.ini-ent')!;
    e.hidden = false;
    e.innerHTML = `${social ? ICO.gente : ICO.yo}${yo ? (social ? 'Comunidad' : 'Mi cuenta') : 'Registrarme'}${yo?.sinLeer ? `<i>${yo.sinLeer}</i>` : ''}`;
    b.innerHTML = `${ICO.gente}<span><b>Comunidad</b><small>${yo ? (yo.enVivo ? 'Te están viendo en el mapa' : 'Tu grupo, tus privados y quién está en el mapa') : 'Chateá con gente de tu región y aparecé en el mapa'}</small></span>${yo?.sinLeer ? `<i>${yo.sinLeer}</i>` : ''}`;
  }

  private click(e: Event) {
    const t = e.target as HTMLElement;
    if (this.c.modelos.click(t)) return;
    const rio = t.closest<HTMLElement>('[data-rio]')?.dataset.rio;
    if (rio) return this.c.abrirRio(rio);
    if (t.closest('[data-s="sevdia"] [data-como]')) return this.verComo();
    const ir = t.closest<HTMLElement>('[data-ir]')?.dataset.ir as Destino | undefined;
    if (ir) return this.c.abrir(ir);
    const b3 = t.closest<HTMLElement>('[data-tresd]')?.dataset, tr = b3?.tresd as 'cielo' | 'nubes' | undefined, aca = this.c.otro() ?? this.c.user();
    if (tr) return void (aca && this.c.tresD(tr, aca, b3?.hacia === undefined ? undefined : Number(b3.hacia)));
    const nubi = t.closest<HTMLElement>('[data-nubi]')?.dataset.nubi;
    if (nubi !== undefined) return void this.charlar(nubi || undefined);
    const sd = t.closest<HTMLElement>('[data-sd]')?.dataset.sd;
    if (sd) return void ((this.dia = Number(sd)), this.pintar());
    const pel = t.closest<HTMLElement>('[data-pel]');
    if (pel) return this.c.abrirPeligro(pel.dataset.pel as PeligroId, pel.dataset.en ? { lon: Number(pel.dataset.en.split(',')[0]), lat: Number(pel.dataset.en.split(',')[1]) } : undefined);
    const v = t.closest<HTMLElement>('[data-v]')?.dataset.v as Vista | undefined;
    if (v) return this.verTab(v);
    const l = t.closest<HTMLElement>('[data-l]')?.dataset.l;
    if (l !== undefined) return this.c.mirar(l === '-1' ? null : (this.recientes()[Number(l)] ?? null));
    const es = t.closest<HTMLElement>('[data-est]')?.dataset.est, ec = es && this.dato?.cercanas?.find((x) => x.id === es);
    if (ec) return this.c.abrirEstacion(ec);
    const b = t.closest<HTMLElement>('[data-i]');
    switch (b?.dataset.i) {
      case 'vuelta': this.lado = b.dataset.lado === 'N' ? 'S' : 'N'; return this.pintarCielo();
      case 'buscar': return this.c.buscar();
      case 'campana': return this.c.campana();
      case 'ajustes': return this.c.ajustes();
      case 'comentar': return this.c.comentar();
      case 'comu': return this.c.comunidad();
      case 'estacion': return void (this.dato?.estacion && this.c.abrirEstacion(this.dato.estacion));
      case 'ubicar': {
        b.textContent = 'Buscando…';
        void this.c.ubicar().then(() => {
          (this.host.querySelector('[data-s="ahora"]') as HTMLElement & { _h?: string })._h = '';
          this.actualizar();
        });
      }
    }
  }
}
