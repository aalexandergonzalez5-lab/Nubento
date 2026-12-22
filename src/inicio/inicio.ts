/**
 * Pantalla de inicio: lo primero que se ve al abrir Nubento. Arriba del horizonte, el cielo del lugar; abajo, lo que se
 * mide en tierra, qué viene, qué hay alrededor y los próximos días. La barra de abajo lleva al mapa. El mapa (≈1 MB) no
 * se carga hasta que se lo pide.
 */
import '@fontsource-variable/archivo/wdth.css';
import './inicio.css';
import type { Astro } from './astro.ts';
import type { InicioResponse } from '../../shared/inicio.ts';
import type { WarningsResponse } from '../../shared/warnings.ts';
import type { EstacionMeteo, HistorialEstacion, PuntoHist } from '../../shared/estaciones.ts';
import { rumbo } from '../../shared/estaciones.ts';
import { cosZenith } from '../../shared/sol.ts';
import { CHANCE_TEXT, LEVEL_TEXT, chanceOf, consensusDay, dayLevel, dayTemps, KT_MS, type ModelsPointResponse } from '../../shared/modelos.ts';
import { activeAt, warningsAtPoint } from '../warnings/logic.ts';
import type { ModelsCard } from '../ui/modelos.ts';
import { esc } from '../ui/panel.ts';
import { markSvg } from '../ui/marca.ts';
import { hace } from '../estaciones/ficha.ts';
import { nubiSvg } from '../asistente/personaje.ts';
import { PREGUNTAS, RUTA, animoDe, reconocer, responder, type PreguntaId, type Respuesta } from '../asistente/respuestas.ts';
import { PREGUNTA_MAX, type Contexto } from '../../shared/nubi.ts';
import type { SatStormsResponse } from '../../shared/tormentas-sat.ts';
import { cieloSvg, lunaSvg } from './cielo.ts';
import { alrededorSvg, dichoTormenta, resumen } from './alrededor.ts';
import { aire, cambioLuz, contraAyer, duracion, fecha, hora, lecturaEn, n0, n1, nubes, veredicto, type Veredicto } from './texto.ts';

export type Destino = 'radar' | 'satelite' | 'rayos' | 'tormentas' | 'alertas' | 'acp' | 'rios' | 'estaciones';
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
  abrirRio(id: string): void;
  ubicar(): Promise<unknown>;
  buscar(): void;
  mirar(l: Lugar | null): void;
  campana(): void;
  campanaPrendida(): boolean;
  ajustes(): void;
  comentar(): void;
}

const CADA_MS = 2 * 60_000;
const DIA = 86_400_000;
const LS_RECIENTES = 'nb.lugares';
/** Sin ubicación se muestra el cielo de acá, dicho con todas las letras. */
const CAPITAL = { lon: -58.38, lat: -34.6 };

const ico = (d: string) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICO = {
  radar: ico('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12 18 5.5"/>'),
  satelite: ico('<path d="M7 17.5h9.5a3.8 3.8 0 0 0 .3-7.6 5.6 5.6 0 0 0-10.7 1.3A3.2 3.2 0 0 0 7 17.5z"/>'),
  rayos: ico('<path d="M13 2.5 5.5 13.5H11l-1 8 7.5-11H12z"/>'),
  alertas: ico('<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.2M12 17v.1"/>'),
  rios: ico('<path d="M3 8c3-2.6 6-2.6 9 0s6 2.6 9 0M3 13c3-2.6 6-2.6 9 0s6 2.6 9 0M3 18c3-2.6 6-2.6 9 0s6 2.6 9 0"/>'),
  estaciones: ico('<path d="M9.2 13.6V5.2a2.8 2.8 0 0 1 5.6 0v8.4a5 5 0 1 1-5.6 0Z"/><path d="M12 9v8"/>'),
  pin: ico('<path d="M12 21s6.6-6 6.6-11.4a6.6 6.6 0 0 0-13.2 0C5.4 15 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.3"/>'),
  campana: ico('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.6 2H4.4zM10 20.6a2.2 2.2 0 0 0 4 0"/>'),
  ajustes: ico('<path d="M4 7h8M18 7h2M4 17h2M12 17h8"/><circle cx="15" cy="7" r="2.4"/><circle cx="9" cy="17" r="2.4"/>'),
};
const DOCK: [Destino, string][] = [['radar', 'Radar'], ['satelite', 'Satélite'], ['rayos', 'Rayos'], ['alertas', 'Alertas'], ['rios', 'Ríos'], ['estaciones', 'Estaciones']];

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
  /** Pregunta abierta y tormentas de todo el mapa (se piden solo para «más potencial»). */
  private pregunta: PreguntaId | null = null;
  /** Pregunta escrita: su respuesta (null mientras la piensa). */
  /** Lo último que entendió Nubi, para «¿y mañana?». */
  private ctx: { k: string; c: Contexto } | null = null;
  private libre: { k: string; q: string; r: Respuesta | null } | null = null;
  private torm: { at: number; d: SatStormsResponse } | null = null;
  private en: { lon: number; lat: number } | undefined;

  constructor(host: HTMLElement, c: InicioCtx) {
    this.host = host;
    this.c = c;
    host.innerHTML = `
      <div class="ini-cielo"><svg class="ci" role="img"></svg>
        <header class="ini-top"><span class="ini-marca" aria-hidden="true">${markSvg('ini-mark')}</span>
          <button type="button" class="ini-lugar" data-i="buscar"></button>
          <button type="button" class="ini-b" data-i="campana" aria-label="Avisos al celu">${ICO.campana}<i></i></button>
          <button type="button" class="ini-b" data-i="ajustes" aria-label="Ajustes">${ICO.ajustes}</button></header>
      </div>
      <main class="ini-suelo">
        <div data-s="lugares"></div>
        <div data-s="ahora" class="ini-ahora"></div>
        <div data-s="veredicto"></div>
        <div data-s="rio"></div>
        <section class="nb-as" aria-label="Preguntale a Nubi"><div data-s="nubi"></div>
          <form class="nb-as-f" hidden><input name="q" maxlength="${PREGUNTA_MAX}" placeholder="¿Llueve el sábado?" aria-label="Tu pregunta para Nubi" autocomplete="off" enterkeyhint="send"><button type="submit">Preguntar</button><small>Si no la sé, la contesta una IA externa: no pongas datos personales.</small></form>
          <div data-s="nubi-r" aria-live="polite"></div></section>
        <div data-s="medido"></div>
        <div class="ini-cols"><div>
          <section data-s="alrededor" class="ini-sec"></section>
          <section data-s="pais" class="ini-sec"></section>
          <section data-s="dia" class="ini-sec"></section>
          <section data-s="noche" class="ini-sec"></section>
        </div><div>
          <section data-s="dias" class="ini-sec"></section>
          <section data-s="sol" class="ini-sec"></section>
          <section data-s="luna" class="ini-sec"></section>
        </div></div>
        <footer data-s="pie" class="ini-pie"></footer>
      </main>
      <nav class="ini-dock" aria-label="Ir al mapa">${DOCK.map(([d, t]) => `<button type="button" data-ir="${d}">${ICO[d as keyof typeof ICO]}<span>${t}</span></button>`).join('')}</nav>`;
    host.addEventListener('click', (e) => this.click(e));
    host.querySelector('.nb-as-f')!.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.escribir(String(new FormData(e.target as HTMLFormElement).get('q') ?? '').trim());
    });
    for (const ev of ['pointerdown', 'pointermove'] as const)
      host.addEventListener(ev, (e) => {
        const svg = (e.target as Element).closest<SVGSVGElement>('.di-svg');
        if (svg) this.leer(svg, e.clientX);
      });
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
    if (!this.visible) return;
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
  private get puntos(): PuntoHist[] {
    return this.hist && this.hist.id === this.dato?.estacion?.id ? (this.hist.h?.puntos ?? []) : [];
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
    if (!this.visible) return;
    const p = this.lugar;
    const now = Date.now();
    const q = p ?? CAPITAL;
    if (this.motor && (!this.astro || this.astro.lat !== q.lat || this.astro.lon !== q.lon || now - this.astro.at > 50_000)) this.astro = this.motor.calcular(q.lat, q.lon, now);
    const d = this.dato;
    const modelos = p ? (this.c.modelos.punto(p.lon, p.lat)?.data ?? null) : null;
    this.pintarCielo();
    const otro = this.c.otro();
    const nombre = p ? (otro?.nombre ?? this.c.nombre(p) ?? (otro ? 'Punto elegido' : 'Tu ubicación')) : 'Elegí tu lugar';
    this.host.querySelector('.ini-lugar')!.innerHTML = `${ICO.pin}<span>${esc(nombre)}</span>`;
    this.host.querySelector('.ini-lugar')!.setAttribute('aria-label', `${nombre}. Cambiar de lugar`);
    this.host.querySelector('[data-i="campana"]')!.classList.toggle('on', this.c.campanaPrendida());
    this.poner('lugares', this.lugaresHtml());
    this.poner('ahora', p ? this.ahoraHtml(d) : this.sinLugarHtml());
    this.poner('medido', p && d?.estacion ? this.medidoHtml(d.estacion, now) : '');
    const v = p ? veredicto({ now, p, inicio: d, avisos: this.c.avisos()?.data.features ?? null, modelos }) : null;
    this.poner('veredicto', v ? this.veredictoHtml(v) : '');
    this.poner('rio', p ? this.c.rio(p) : '');
    this.host.querySelector<HTMLElement>('.nb-as')!.hidden = !p;
    if (p) this.pintarNubi(p, d, modelos, v, now);
    this.poner('alrededor', p && d ? this.alrededorHtml(d, p, now) : '');
    this.poner('pais', this.paisHtml(d, now));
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

  private pintarCielo() {
    const box = this.host.querySelector<HTMLElement>('.ini-cielo')!;
    const svg = box.querySelector<SVGSVGElement>('.ci')!;
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    const q = this.lugar ?? CAPITAL;
    const d = this.dato;
    const alt = this.astro?.sol.alt ?? Math.asin(cosZenith(q.lat, q.lon, Date.now())) * (180 / Math.PI);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const html = cieloSvg({ w, h, alt, astro: this.astro, nubes: nubes(d?.estacion?.cielo ?? null) ?? 0, tormenta: !!d?.rayos?.within, viento: d?.estacion?.viento ?? null });
    if (svg.dataset.k === html) return;
    svg.dataset.k = html;
    svg.innerHTML = html;
    const s = this.astro?.sol, l = this.astro?.luna;
    svg.setAttribute('aria-label', `El cielo mirando al norte${s && l ? `: Sol ${s.alt > 0 ? `a ${Math.round(s.alt)}° de altura` : 'debajo del horizonte'}, Luna ${l.alt > 0 ? `a ${Math.round(l.alt)}°` : 'debajo del horizonte'}` : ''}`);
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
    const e = d?.estacion;
    if (!e) return `<p class="ini-esp">${d ? 'No hay una estación oficial con datos recientes a menos de 120 km.' : this.error ? 'No pudimos conectarnos. Probamos de nuevo en un minuto.' : 'Buscando la estación más cercana…'}</p>`;
    const ay = contraAyer(e.temp!, Date.parse(e.t), this.puntos);
    const st = e.st !== null && Math.abs(e.st - e.temp!) >= 1 ? `Se sienten ${n0(e.st)}°` : '';
    return `<div class="ini-temp"><p class="ini-num">${n0(e.temp!)}<sup>°</sup></p>
        <div><p class="ini-cie">${esc(e.cielo ? e.cielo.charAt(0).toUpperCase() + e.cielo.slice(1).toLowerCase() : st || 'Temperatura medida')}</p>${e.cielo && st ? `<p>${st}</p>` : ''}${ay ? `<p>${ay}</p>` : ''}</div></div>`;
  }

  private pintarNubi(p: Lugar, d: InicioResponse | null, modelos: ModelsPointResponse | null, v: Veredicto | null, now: number) {
    const dia = cosZenith(p.lat, p.lon, now) > 0;
    const q = this.pregunta;
    const r = q ? responder(q, { now, p, inicio: d, avisos: this.c.avisos()?.data.features ?? null, modelos, tormentas: this.torm?.d ?? null, dia }) : null;
    const l = !q && this.libre?.k === clave(p) ? this.libre : null;
    this.en = (l ? l.r : r)?.en;
    const esperando = l ? !l.r : !!r && !r.fuente;
    const chips = (g: 'dia' | 'obs') => PREGUNTAS.filter((x) => x.grupo === g).map((x) => `<button type="button" data-q="${x.id}" aria-pressed="${x.id === q}">${x.texto}</button>`).join('');
    this.host.querySelector<HTMLElement>('.nb-as-f')!.hidden = !d;
    this.host.querySelector<HTMLElement>('.nb-as-f small')!.hidden = !d?.ia;
    this.poner('nubi', `<div class="nb-as-c">${nubiSvg(esperando ? 'pensar' : animoDe(v?.tono ?? null, dia))}<div><h2>Preguntale a Nubi</h2><p>Tu zona u otra ciudad, hoy o los próximos días. También explica palabras de meteorología.</p></div></div>
      <div class="nb-as-q">${chips('dia')}</div><p class="nb-as-t">Para observadores de tormentas</p><div class="nb-as-q">${chips('obs')}</div>`);
    this.poner('nubi-r', l && !l.r ? '<div class="nb-as-r"><h3>Pensando…</h3></div>' : this.respuestaHtml(l ? l.r : r, l?.q));
  }

  private respuestaHtml(r: Respuesta | null, q?: string) {
    return r ? `<div class="nb-as-r">${q ? `<p class="nb-as-t">${esc(r.entendi ? `Entendí: ${r.entendi}` : q)}</p>` : ''}<h3>${esc(r.titulo)}</h3>${r.texto ? `<p>${esc(r.texto)}</p>` : ''}${r.puntos?.length ? `<ul>${r.puntos.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${r.links?.length ? `<p>${r.links.map((k) => `<a class="ini-link" href="${esc(k.url)}" target="_blank" rel="noopener">${esc(k.texto)}</a>`).join(' ')}</p>` : ''}${r.ir ? `<button type="button" class="ini-link" data-nubi-ir="${r.ir}">Ver en el mapa</button>` : ''}${r.seguir?.length ? `<div class="nb-as-q">${r.seguir.map((x) => `<button type="button" data-nubi-s="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}${r.fuente ? `<p class="ini-fte">${esc(r.fuente)}</p>` : ''}</div>` : '';
  }

  /** Pregunta escrita. Si la sabe un botón, contesta el botón; si no, la IA del servidor. */
  private async escribir(q: string) {
    const p = this.lugar;
    if (!p || q.length < 3) return;
    const id = reconocer(q);
    if (id && id !== 'ruta') {
      this.pregunta = null;
      return this.preguntar(id);
    }
    this.pregunta = null;
    const l = (this.libre = { k: clave(p), q, r: id ? RUTA : (null as Respuesta | null) });
    this.pintar();
    if (l.r) return;
    try {
      const x = await fetch('/api/nubi', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pregunta: q, antes: this.ctx?.k === l.k ? this.ctx.c : undefined, lat: +p.lat.toFixed(2), lon: +p.lon.toFixed(2) }), signal: AbortSignal.timeout(75_000) });
      const j = (await x.json()) as Respuesta & { error?: string };
      if (x.ok && j.ctx) this.ctx = { k: l.k, c: j.ctx };
      l.r = x.ok ? j : { titulo: 'No pude contestar', texto: j.error ?? 'Probá de nuevo en un rato.', fuente: '' };
    } catch {
      l.r = { titulo: 'No pude contestar', texto: 'No me pude conectar. Probá de nuevo en un rato.', fuente: '' };
    }
    if (this.libre === l) this.pintar();
  }

  /** Abre o cierra una pregunta de Nubi. */
  private preguntar(q: PreguntaId) {
    this.libre = null;
    this.pregunta = this.pregunta === q ? null : q;
    if (this.pregunta === 'potencial' && (!this.torm || Date.now() - this.torm.at > CADA_MS)) {
      this.torm = null;
      const listo = (d: SatStormsResponse) => {
        // Si no había imagen, la próxima vez que se toque se vuelve a pedir.
        this.torm = { at: d.time ? Date.now() : 0, d };
        this.pintar();
      };
      fetch('/api/satelite/tormentas')
        .then(async (x) => (x.ok ? ((await x.json()) as SatStormsResponse) : Promise.reject(new Error(String(x.status)))))
        .then(listo)
        .catch(() => listo({ generatedAt: '', frame: null, time: null, flashesFrom: null, storms: [], reason: 'No pude conectarme. Probá de nuevo en unos minutos.' }));
    }
    this.pintar();
    this.host.querySelector<HTMLElement>(`[data-q="${q}"]`)?.focus({ preventScroll: true });
  }

  private medidoHtml(e: NonNullable<InicioResponse['estacion']>, now: number) {
    const p3 = e.presion !== null ? lecturaEn(this.puntos, Date.parse(e.t) - 3 * 3600_000, 6, 50 * 60_000) : null;
    const dp = p3 !== null ? e.presion! - p3 : null;
    const fila = (k: string, v: string, x = '') => `<div><dt>${k}</dt><dd><b>${v}</b>${x ? ` <span>${x}</span>` : ''}</dd></div>`;
    const ll = e.lluvia24 ?? (e.lluvia?.que === 'dia' ? e.lluvia.mm : null);
    return `<dl class="ini-med">
        ${e.viento !== null ? fila('Viento', e.viento === 0 ? 'Calma' : `${n0(e.viento)} km/h`, e.viento && e.dir !== null ? `del ${rumbo(e.dir)}${e.rafaga && e.rafaga > e.viento ? `, ráfagas de ${n0(e.rafaga)}` : ''}` : '') : ''}
        ${e.hum !== null ? fila('Humedad', `${n0(e.hum)} %`) : ''}
        ${e.rocio !== null ? fila('Punto de rocío', `${n0(e.rocio)}°`, aire(e.rocio)) : ''}
        ${e.presion !== null ? fila('Presión', `${n0(e.presion)} hPa`, dp === null ? '' : Math.abs(dp) < 0.5 ? 'sin cambios en 3 h' : `${dp > 0 ? 'subió' : 'bajó'} ${n1(Math.abs(dp))} en 3 h`) : ''}
        ${ll !== null && ll !== undefined ? fila('Lluvia', `${n1(ll)} mm`, e.lluvia24 !== null && e.lluvia24 !== undefined ? 'en 24 h' : 'en el día') : ''}
      </dl>
      <p class="ini-fte">Medido ${hace(e.t, now)} en ${esc(e.nombre)}, a ${n0(e.km)} km. <button type="button" class="ini-link" data-i="estacion">Ver su historial</button></p>`;
  }

  private veredictoHtml(v: Veredicto) {
    const t = `<h2>${esc(v.titulo)}</h2><p>${esc(v.texto)}</p>`;
    return v.ir ? `<button type="button" class="ini-ver t-${v.tono}" data-ir="${v.ir}">${t}<span class="ini-ir">${v.ir === 'acp' || v.ir === 'alertas' ? 'Ver el aviso' : 'Ver en el mapa'}</span></button>` : `<div class="ini-ver t-${v.tono}">${t}</div>`;
  }

  private alrededorHtml(d: InicioResponse, p: Lugar, now: number) {
    const ts = d.tormentas?.lista ?? [];
    return `<h2>A tu alrededor</h2><p class="ini-sub">${resumen(d)}${d.tormentas ? `. Satélite de las ${hora(Date.parse(d.tormentas.hora))}` : ''}.</p>
      <button type="button" class="al-b" data-ir="tormentas" aria-label="Ver las tormentas en el mapa">${alrededorSvg(d, p)}</button>
      <p class="al-ley"><span><i class="t"></i>Nube de tormenta</span><span><i class="y"></i>Rayo</span>${ts.some((t) => t.mov && t.mov.kmh >= 10) ? '<span><i class="m"></i>Adónde va en 30 min</span>' : ''}<span><b>24°</b> Estaciones</span></p>
      ${ts.length ? `<ul class="al-l">${ts.slice(0, 4).map((t) => { const x = dichoTormenta(t, now); return `<li><b>${x.que}</b><span>${x.como}</span></li>`; }).join('')}</ul>` : ''}`;
  }

  private paisHtml(d: InicioResponse | null, now: number) {
    const fs = this.c.avisos()?.data.features ?? null;
    const acp = fs ? new Set(fs.filter((f) => f.properties.kind === 'acp' && activeAt(f, now)).map((f) => f.properties.capId.split('#')[0])).size : null;
    const b = (ir: Destino, n: number | null | undefined, uno: string, varios: string) => (n === null || n === undefined ? '' : `<button type="button" data-ir="${ir}"><b>${n0(n)}</b><span>${n === 1 ? uno : varios}</span></button>`);
    const x = [
      b('tormentas', d?.total.tormentas, 'tormenta con rayos', 'tormentas con rayos'),
      b('rayos', d?.total.rayos, 'rayo en 30 min', 'rayos en 30 min'),
      b('acp', acp, 'aviso a corto plazo', 'avisos a corto plazo'),
      b('rios', d?.total.riosAltos, 'río en alerta', 'puntos de ríos en alerta'),
      b('estaciones', d?.total.estaciones || null, 'estación midiendo', 'estaciones midiendo'),
    ].join('');
    return x ? `<h2>En todo el mapa, ahora</h2><div class="pa">${x}</div>` : '';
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
      const L = dayLevel(ds), cd = consensusDay(ds), t = ts[i];
      const dia = i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : new Date(`${f}T12:00:00-03:00`).toLocaleDateString('es-AR', { weekday: 'long', timeZone: 'America/Argentina/Buenos_Aires' }).replace(/^./, (x) => x.toUpperCase());
      const ext = [
        L.level ? `Probabilidad ${CHANCE_TEXT[chanceOf(L.wet, L.of)].toLowerCase()} (${L.wet} de ${L.of} modelos)${cd.peakHour !== null ? `, más cerca de las ${cd.peakHour} h` : ''}` : '',
        cd.precip !== null && cd.precip >= 1 ? `Lluvia: unos ${n0(cd.precip)} mm` : L.level ? '' : 'Sin lluvia importante',
        L.level >= 2 && (cd.windex ?? 0) > 0 ? `Una tormenta podría dar ráfagas de hasta ${n0(cd.windex! * KT_MS * 3.6)} km/h` : cd.gust !== null && cd.gust * 3.6 >= 40 ? `Ráfagas de ${n0(cd.gust * 3.6)} km/h` : '',
      ].filter(Boolean);
      const bar = t.tmin !== null && t.tmax !== null ? `<span class="pd-t"><i>${n0(t.tmin)}°</i><s><u style="left:${(((t.tmin - lo) / (hi - lo)) * 100).toFixed(0)}%;right:${(((hi - t.tmax) / (hi - lo)) * 100).toFixed(0)}%"></u></s><b>${n0(t.tmax)}°</b></span>` : '';
      return `<li><div class="pd-c"><strong>${dia}</strong>${bar}</div><p class="pd-n l${L.level}">${LEVEL_TEXT[L.level]}</p><p>${ext.join('. ')}.</p></li>`;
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
    return `<button type="button" class="ini-sg" data-i="comentar">¿Algo anda mal o tenés una idea? Contanos</button>
      <p>Datos: SMN, INA, INUMET, DMH, aeropuertos (METAR), GOES-19 (NOAA), OHMC, ECMWF, GFS e ICON. Horas de Argentina. Nubento no reemplaza los avisos oficiales.</p>`;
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

  private click(e: Event) {
    const t = e.target as HTMLElement;
    if (this.c.modelos.click(t)) return;
    const rio = t.closest<HTMLElement>('[data-rio]')?.dataset.rio;
    if (rio) return this.c.abrirRio(rio);
    const ir = t.closest<HTMLElement>('[data-ir]')?.dataset.ir as Destino | undefined;
    if (ir) return this.c.abrir(ir);
    const q = t.closest<HTMLElement>('[data-q]')?.dataset.q as PreguntaId | undefined;
    if (q) return this.preguntar(q);
    const sig = t.closest<HTMLElement>('[data-nubi-s]')?.dataset.nubiS;
    if (sig) return void this.escribir(sig);
    const nir = t.closest<HTMLElement>('[data-nubi-ir]')?.dataset.nubiIr as Destino | undefined;
    if (nir) return this.c.abrir(nir, this.en);
    const l = t.closest<HTMLElement>('[data-l]')?.dataset.l;
    if (l !== undefined) return this.c.mirar(l === '-1' ? null : (this.recientes()[Number(l)] ?? null));
    const b = t.closest<HTMLElement>('[data-i]');
    switch (b?.dataset.i) {
      case 'buscar': return this.c.buscar();
      case 'campana': return this.c.campana();
      case 'ajustes': return this.c.ajustes();
      case 'comentar': return this.c.comentar();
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
