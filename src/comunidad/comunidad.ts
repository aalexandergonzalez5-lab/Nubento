/**
 * Comunidad: entrar con el correo, perfil, gente en el mapa y chat. Se baja solo si el servidor la tiene prendida.
 * La ubicación arranca apagada en cada visita: no se recuerda de una vez a la otra.
 */
import './comunidad.css';
import type { IControl, Map as Mapa, Marker } from 'maplibre-gl';
import { MOTIVOS, NOMBRE_MAX, NOMBRE_MIN, REGIONES, TERMINOS_CUENTA, TERMINOS_VERSION, TEXTO_MAX, regionNombre, type Charla, type EnMapa, type EstadoComunidad, type Mensaje, type Persona, type Yo } from '../../shared/comunidad.ts';
import { esc } from '../ui/panel.ts';
import { CON_CUENTA, type Funcion } from '../registro.ts';
import { Recorte, ZOOM_MAX } from './recorte.ts';
import { TERMINOS, TERMINOS_SOLO_CUENTA } from './terminos.ts';

export interface ComunidadCtx {
  user(): { lon: number; lat: number } | null;
  verEn(p: { lon: number; lat: number }): void;
  /** Cambió lo que muestra el botón del inicio. */
  cambio(): void;
}
type Vista = 'puerta' | 'terminos' | 'correo' | 'codigo' | 'perfil' | 'lista' | 'sala' | 'persona' | 'denuncia' | 'ubicar' | 'recorte' | 'nuevos';
const LS_VER = 'nb.comu.ver', LS_AVISADO = 'nb.comu.ubic', GUARDADO = 'Listo, quedó guardado.';

const svg = (d: string, n = 21) => `<svg viewBox="0 0 24 24" width="${n}" height="${n}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const GENTE = '<circle cx="9" cy="8.5" r="3.4"/><path d="M2.8 19.5c.4-3.6 3-5.6 6.2-5.6s5.8 2 6.2 5.6"/><path d="M15.6 5.4a3.2 3.2 0 0 1 0 6.2M18 14.4c1.9.8 3 2.6 3.2 5.1"/>';
const YO = '<circle cx="12" cy="8.300" r="3.700"/><path d="M4.800 20c.5-4 3.400-6.200 7.200-6.200s6.700 2.200 7.200 6.200"/>';
const PIN = '<path d="M12 21.5s-6.8-6-6.8-11.2a6.8 6.8 0 0 1 13.6 0c0 5.2-6.8 11.2-6.8 11.2Z"/><circle cx="12" cy="10.2" r="2.5"/>';
const ENVIAR = '<svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="M4 12 20 4l-5 16-3.4-6.4z" fill="currentColor"/></svg>';

export function cara(p: Persona, clase = ''): string {
  if (p.foto) return `<img class="com-cara ${clase}" src="/api/comunidad/foto/${encodeURIComponent(p.id)}?v=${p.foto}" alt="" width="44" height="44">`;
  let h = 0;
  for (const c of p.id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `<span class="com-cara ${clase}" style="background:hsl(${h} 48% 36%)" aria-hidden="true">${esc([...(p.nombre || '?')][0].toUpperCase())}</span>`;
}
const HORA = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const DIA = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
const cuando = (t: number) => (new Date(t).toDateString() === new Date().toDateString() ? HORA.format(t) : new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'numeric' }).format(t));
const km = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => Math.hypot((a.lon - b.lon) * 111.3 * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * 111.3);

/** Lo que falla en el servidor, con su código. */
class Falla extends Error {
  readonly codigo: number;
  constructor(m: string, codigo: number) {
    super(m);
    this.codigo = codigo;
  }
}

export class Comunidad {
  /** Con chat y mapa; si no, solo la cuenta. */
  readonly social: boolean;
  yo: Yo | null;
  enVivo = false;
  private c: ComunidadCtx;
  private el = document.createElement('div');
  private vista: Vista = 'puerta';
  /** Adónde vuelve la flecha. */
  private atras: Vista[] = [];
  private volver: HTMLElement | null = null;
  private msg = '';
  private ocupado = false;
  private mail = '';
  private charlas: Charla[] | null = null;
  private gente: EnMapa[] = [];
  private sala: { id: string; con: Persona | null } | null = null;
  private ms: Mensaje[] | null = null;
  private hayMas = false;
  private quien: { p: Persona; m: Mensaje | null } | null = null;
  private es: EventSource | null = null;
  private cable = '';
  private pos: { lat: number; lon: number } | null = null;
  private gps = 0;
  private latido = 0;
  private enviado = 0;
  /** Tocó «aparecer» antes de tener cuenta. */
  private quiere = false;
  /** Llegó queriendo usar una función con cuenta: al cerrar se le contesta si puede. */
  private espera: { f: Funcion; r: (ok: boolean) => void } | null = null;
  /** No le pudimos mandar el código: no se le traba nada en esta visita. */
  private pase = false;
  private rec: Recorte | null = null;
  private mapa: Mapa | null = null;
  private ml: typeof import('maplibre-gl') | null = null;
  private marcas = new Map<string, { m: Marker; firma: string }>();
  private ctrl = document.createElement('div');

  constructor(c: ComunidadCtx, e: EstadoComunidad) {
    this.c = c;
    this.yo = e.yo;
    this.social = !!e.social;
    this.el.className = 'com';
    this.el.hidden = true;
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', this.social ? 'Comunidad de Nubento' : 'Tu cuenta de Nubento');
    document.body.append(this.el);
    this.el.addEventListener('click', (ev) => {
      if (ev.target === this.el) return this.cerrar();
      const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-c]');
      if (b && !this.ocupado) void this.accion(b.dataset.c!, b.dataset);
    });
    this.el.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (!this.ocupado) void this.enviar(new FormData(ev.target as HTMLFormElement));
    });
    this.el.addEventListener('change', (ev) => {
      const t = ev.target as HTMLInputElement;
      if (t.type === 'file' && t.files?.[0]) void this.subirFoto(t.files[0]);
    });
    this.el.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') return this.cerrar();
      if (ev.key !== 'Tab') return;
      const fs = [...this.el.querySelectorAll<HTMLElement>('button, input:not([type=file]), select, a[href], [tabindex="0"]')].filter((x) => x.offsetParent), i = ev.shiftKey ? 0 : fs.length - 1;
      if (document.activeElement === fs[i] || !this.el.contains(document.activeElement)) {
        ev.preventDefault();
        fs[fs.length - 1 - i]?.focus();
      }
    });
    addEventListener('popstate', () => {
      if (this.el.hidden) return;
      // «Atrás» del celu: primero vuelve a la pantalla anterior; en la primera, cierra.
      if (this.atras.length) {
        history.pushState({ ...(history.state as object | null), comu: true }, '');
        this.retroceder();
      } else this.ocultar();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      this.conectar();
      this.mandarPos(true);
    });
    this.ctrl.className = 'maplibregl-ctrl maplibregl-ctrl-group com-ctrl';
    this.ctrl.innerHTML = `<button type="button" data-g="abrir" title="Comunidad" aria-label="Comunidad: gente y chat">${svg(GENTE, 20)}<i hidden></i></button><button type="button" data-g="aparecer">${svg(PIN, 20)}<span hidden>Te ven</span></button>`;
    this.ctrl.addEventListener('click', (ev) => {
      const g = (ev.target as HTMLElement).closest<HTMLElement>('[data-g]')?.dataset.g;
      if (g === 'abrir') this.abrir();
      else if (g === 'aparecer') this.alternar();
    });
    this.conectar();
    this.sync();
  }

  get sinLeer() {
    return (this.charlas ?? []).reduce((s, c) => s + c.sinLeer, 0);
  }
  private get completo() {
    return !!this.yo?.nombre && (!this.social || !!this.yo.region);
  }

  // ---------- servidor ----------
  private async api<T>(que: string, body?: unknown): Promise<T> {
    let r: Response;
    try {
      r = await fetch(`/api/comunidad/${que}`, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    } catch {
      throw new Error('Sin conexión. Probá de nuevo.');
    }
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    if (r.status === 401 && this.yo) this.afuera();
    if (!r.ok) throw new Falla(j.error ?? `Error ${r.status}`, r.status);
    return j;
  }
  /** Se terminó la sesión: nada queda en pantalla ni en el mapa. */
  private afuera() {
    this.apagar(false);
    this.yo = null;
    this.es?.close();
    this.es = null;
    this.cable = '';
    this.charlas = this.ms = this.sala = this.quien = null;
    this.gente = [];
    this.atras = [];
    this.pintarGente();
    if (!this.el.hidden) this.ir('puerta', true);
    this.sync();
  }
  private conectar() {
    if (!this.social || !this.completo || (this.es && this.es.readyState !== EventSource.CLOSED)) return;
    const es = (this.es = new EventSource('/api/comunidad/vivo'));
    const oir = <T>(n: string, f: (x: T) => void) => es.addEventListener(n, (e) => f(JSON.parse((e as MessageEvent<string>).data) as T));
    oir<{ cable: string }>('hola', (x) => {
      this.cable = x.cable;
      this.mandarPos(true);
      void this.traerCharlas();
      if (this.vista === 'sala' && this.sala && this.ms) void this.traerMensajes();
    });
    oir<EnMapa[]>('gente', (l) => {
      this.gente = l;
      this.pintarGente();
      if (this.vista === 'lista') this.pintar();
    });
    oir<Mensaje>('msg', (m) => this.llego(m));
    oir<{ id: number; sala: string }>('quitar', (x) => {
      if (this.ms && this.sala?.id === x.sala) {
        this.ms = this.ms.filter((m) => m.id !== x.id);
        this.pintarMs();
      }
      void this.traerCharlas();
    });
    oir<boolean>('limitado', (si) => {
      if (this.yo) this.yo.limitado = si;
      if (si) this.apagar(false);
      if (this.vista === 'sala') this.pintarMs();
      else this.pintar();
    });
    oir('charlas', () => void this.traerCharlas());
    es.onerror = () => {
      this.cable = '';
      // Con la sesión vencida el navegador no reintenta solo.
      if (es.readyState === EventSource.CLOSED) setTimeout(() => void this.api<EstadoComunidad>('estado').then((e) => (e.yo ? !document.hidden && this.conectar() : this.yo && this.afuera())).catch(() => {}), 5000);
    };
  }
  private async traerCharlas() {
    if (!this.social) return;
    try {
      this.charlas = (await this.api<{ charlas: Charla[] }>('charlas')).charlas;
    } catch {
      return;
    }
    if (this.vista === 'lista') this.pintar();
    if (this.vista === 'sala') this.pintarMs();
    this.sync();
  }
  private async traerMensajes(antes?: number) {
    const id = this.sala!.id;
    try {
      const l = (await this.api<{ mensajes: Mensaje[] }>(`mensajes?sala=${encodeURIComponent(id)}${antes ? `&antes=${antes}` : ''}`)).mensajes;
      if (this.sala?.id !== id) return;
      this.hayMas = l.length >= 50;
      this.ms = antes ? [...l, ...(this.ms ?? [])] : l;
      this.msg = '';
    } catch (e) {
      this.ms ??= [];
      this.msg = (e as Error).message;
    }
    this.pintarMs(!!antes);
    this.leido();
  }
  private leido() {
    const c = this.charlas?.find((x) => x.sala === this.sala?.id);
    if (!c?.sinLeer || document.hidden) return;
    c.sinLeer = 0;
    this.sync();
    void this.api('leido', { sala: c.sala }).catch(() => {});
  }
  private llego(m: Mensaje) {
    const aca = !this.el.hidden && this.vista === 'sala' && this.sala?.id === m.sala;
    if (aca && this.ms && !this.ms.some((x) => x.id === m.id)) {
      this.ms.push(m);
      this.pintarMs();
    }
    const c = this.charlas?.find((x) => x.sala === m.sala);
    if (!c || c.estado === 'esperando') return void this.traerCharlas().then(() => aca && this.leido());
    c.ultimo = { txt: m.txt.slice(0, 90), t: m.t, mio: m.de.id === this.yo?.id };
    if (!c.ultimo.mio) c.sinLeer++;
    if (aca) this.leido();
    if (this.vista === 'lista') this.pintar();
    this.sync();
  }

  // ---------- aparecer en el mapa ----------
  alternar() {
    if (this.enVivo) return this.apagar();
    if (!this.completo) {
      this.quiere = true;
      return this.abrir();
    }
    if (this.yo!.limitado) return this.avisar('No podés usar la ubicación: juntaste 10 mensajes frenados.');
    if (localStorage.getItem(LS_AVISADO)) return this.prender();
    this.abrir('ubicar');
  }
  private prender() {
    if (!navigator.geolocation) return this.avisar('Este navegador no deja saber tu ubicación.');
    localStorage.setItem(LS_AVISADO, '1');
    this.enVivo = true;
    this.pos = null;
    this.gps = navigator.geolocation.watchPosition(
      (p) => {
        const era = this.pos;
        this.pos = { lat: p.coords.latitude, lon: p.coords.longitude };
        this.mandarPos(!era);
        this.sync();
      },
      (e) => {
        if (e.code !== e.PERMISSION_DENIED && this.pos) return;
        this.apagar();
        this.avisar(e.code === e.PERMISSION_DENIED ? 'El navegador no tiene permiso para ver tu ubicación. Dáselo desde el candado de la barra de direcciones y probá otra vez.' : 'No pudimos saber dónde estás. Fijate que el GPS esté prendido.');
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
    this.latido = window.setInterval(() => this.mandarPos(true), 25_000);
    this.sync();
    if (this.vista === 'lista') this.pintar();
  }
  private apagar(decir = true) {
    if (this.gps) navigator.geolocation.clearWatch(this.gps);
    clearInterval(this.latido);
    const estaba = this.enVivo;
    this.gps = 0;
    this.enVivo = false;
    this.pos = null;
    // Si este pedido se pierde, el servidor lo saca igual cuando deja de tener noticias.
    if (estaba && decir) void this.api('ubicacion', { apagar: true }).catch(() => {});
    this.gente = this.gente.filter((p) => p.id !== this.yo?.id);
    this.pintarGente();
    this.sync();
    if (this.vista === 'lista') this.pintar();
  }
  private mandarPos(ya = false) {
    if (!this.enVivo || !this.pos || !this.cable || document.hidden || (!ya && Date.now() - this.enviado < 4000)) return;
    this.enviado = Date.now();
    void this.api('ubicacion', { ...this.pos, cable: this.cable }).catch(() => {});
  }
  private avisar(t: string) {
    if (this.el.hidden) this.abrir();
    this.msg = t;
    this.pintar();
  }

  // ---------- mapa ----------
  enMapa(mapa: Mapa, ml: typeof import('maplibre-gl')) {
    if (this.mapa || !this.social) return;
    this.mapa = mapa;
    this.ml = ml;
    const el = this.ctrl;
    mapa.addControl({ onAdd: () => el, onRemove: () => el.remove() } satisfies IControl, 'bottom-right');
    const zoom = () => mapa.getContainer().classList.toggle('com-lejos', mapa.getZoom() < 7);
    mapa.on('zoom', zoom);
    zoom();
    this.pintarGente();
  }
  private get ver() {
    return localStorage.getItem(LS_VER) !== '0';
  }
  private pintarGente() {
    if (!this.mapa || !this.ml) return;
    const l = this.ver ? this.gente : [], ids = new Set(l.map((p) => p.id));
    for (const [id, x] of this.marcas)
      if (!ids.has(id)) {
        x.m.remove();
        this.marcas.delete(id);
      }
    for (const p of l) {
      let x = this.marcas.get(p.id);
      if (!x) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `com-pin${p.id === this.yo?.id ? ' yo' : ''}`;
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          if (p.id === this.yo?.id) this.abrir();
          else {
            this.quien = { p: this.gente.find((g) => g.id === p.id) ?? p, m: null };
            this.abrir('persona');
          }
        });
        x = { m: new this.ml.Marker({ element: b }).setLngLat([p.lon, p.lat]).addTo(this.mapa), firma: '' };
        this.marcas.set(p.id, x);
      }
      x.m.setLngLat([p.lon, p.lat]);
      if (x.firma !== `${p.nombre}|${p.foto}`) {
        x.firma = `${p.nombre}|${p.foto}`;
        const b = x.m.getElement();
        b.innerHTML = `${cara(p)}<span>${esc(p.id === this.yo?.id ? 'Vos' : p.nombre)}</span>`;
        b.setAttribute('aria-label', p.id === this.yo?.id ? 'Vos, en el mapa' : `${p.nombre}, en el mapa`);
      }
    }
  }
  private sync() {
    const n = this.sinLeer, i = this.ctrl.querySelector('i')!, b = this.ctrl.querySelector<HTMLElement>('[data-g="aparecer"]')!;
    i.hidden = !n;
    i.textContent = n > 99 ? '99+' : String(n);
    b.setAttribute('aria-pressed', String(this.enVivo));
    b.title = this.enVivo ? 'Dejar de aparecer en el mapa' : 'Aparecer en el mapa';
    b.setAttribute('aria-label', b.title);
    b.querySelector('span')!.hidden = !this.enVivo;
    b.classList.toggle('cargando', this.enVivo && !this.pos);
    this.c.cambio();
  }

  // ---------- pantalla ----------
  abrir(v?: Vista) {
    if (this.el.hidden) {
      this.volver = document.activeElement as HTMLElement | null;
      this.el.hidden = false;
      history.pushState({ ...(history.state as object | null), comu: true }, '');
    }
    this.atras = [];
    this.msg = '';
    if (this.completo && v && v !== 'lista') this.atras = ['lista'];
    this.ir(!this.yo ? 'puerta' : this.yo.nuevos ? 'nuevos' : !this.completo || !this.social ? 'perfil' : (v ?? 'lista'), true);
    if (this.completo) void this.traerCharlas();
  }
  /** Una función para quien tiene cuenta. */
  pedir(f: Funcion): Promise<boolean> {
    if ((this.completo && !this.yo!.nuevos) || this.pase) return Promise.resolve(true);
    return new Promise((r) => {
      this.espera?.r(false);
      this.espera = { f, r };
      this.abrir();
    });
  }
  cerrar() {
    this.atras = [];
    if ((history.state as { comu?: boolean } | null)?.comu) history.back();
    else this.ocultar();
  }
  private ocultar() {
    this.el.hidden = true;
    this.sala = this.ms = null;
    this.quiere = false;
    this.rec = null;
    this.volver?.focus?.({ preventScroll: true });
    const e = this.espera, ok = (this.completo && !this.yo!.nuevos) || this.pase;
    this.espera = null;
    // El «atrás» que cierra la pantalla tiene que terminar antes de abrir otra.
    if (e) setTimeout(() => e.r(ok), 60);
  }
  private ir(v: Vista, reemplaza = false) {
    if (!reemplaza) this.atras.push(this.vista);
    this.vista = v;
    this.msg = '';
    if (v === 'perfil' && this.social && !this.yo?.region) void this.proponerRegion();
    this.pintar();
    const fino = matchMedia('(pointer: fine)').matches;
    (this.el.querySelector<HTMLElement>(fino || v === 'correo' || v === 'codigo' ? 'form input:not([type=file])' : '.com-cuerpo') ?? this.el.querySelector<HTMLElement>('.com-cuerpo'))?.focus({ preventScroll: true });
  }
  private retroceder() {
    const v = this.atras.pop() ?? 'lista';
    if (v !== 'sala' && this.vista === 'sala') this.sala = this.ms = null;
    this.vista = v;
    this.msg = '';
    this.pintar();
    if (v === 'sala' && this.sala) void this.traerMensajes();
  }
  private async proponerRegion() {
    const u = this.c.user();
    if (!u) return;
    const r = await this.api<{ region: string | null }>(`region?lon=${u.lon.toFixed(1)}&lat=${u.lat.toFixed(1)}`).catch(() => null);
    const s = this.el.querySelector<HTMLSelectElement>('select[name="region"]');
    if (r?.region && s && !s.value) s.value = r.region;
  }

  private pintar() {
    if (this.el.hidden) return;
    const [tit, cuerpo, pie] = this.html();
    const arriba = this.el.querySelector('.com-cuerpo')?.scrollTop ?? 0, misma = this.el.dataset.v === this.vista;
    // Si está escribiendo en un formulario, lo escrito no se pierde al redibujar.
    const escrito = misma ? [...this.el.querySelectorAll<HTMLInputElement>('form [name]')].map((x) => [x.name, x.value] as const) : [];
    const foco = misma ? (document.activeElement as HTMLInputElement | null)?.name : '';
    this.el.dataset.v = this.vista;
    this.el.innerHTML = `<div class="com-in"><header>${this.atras.length ? `<button type="button" class="com-x" data-c="atras" aria-label="Volver">${svg('<path d="M15 5 8 12l7 7"/>')}</button>` : ''}${tit}<button type="button" class="com-x" data-c="cerrar" aria-label="Cerrar">✕</button></header>
      <div class="com-cuerpo" tabindex="0">${cuerpo}${this.msg && this.vista !== 'sala' ? `<p class="com-mal${this.msg === GUARDADO ? ' bien' : ''}" role="alert">${esc(this.msg)}</p>` : ''}</div>${pie}</div>`;
    for (const [n, v] of escrito) {
      const x = this.el.querySelector<HTMLInputElement>(`form [name="${n}"]`);
      if (x) x.value = v;
    }
    if (foco) this.el.querySelector<HTMLInputElement>(`form [name="${foco}"]`)?.focus({ preventScroll: true });
    if (this.vista === 'recorte') this.rec?.poner(this.el.querySelector<HTMLElement>('.com-rec')!);
    if (this.vista === 'sala') this.pintarMs();
    else if (misma) this.el.querySelector('.com-cuerpo')!.scrollTop = arriba;
  }

  private html(): [string, string, string] {
    const h = (t: string, s = '') => `<div><h2>${t}</h2>${s ? `<small>${s}</small>` : ''}</div>`;
    const yo = this.yo, dis = this.ocupado ? ' disabled' : '';
    switch (this.vista) {
      case 'puerta':
        if (!this.social) return [h('Tu cuenta'), `<div class="com-hola">${svg(YO, 46)}<h3>${this.espera ? `Para ${CON_CUENTA[this.espera.f]} necesitás una cuenta` : 'Creá tu cuenta de Nubento'}</h3><p>${this.espera ? 'Es gratis y se hace en un minuto, ' : 'Es gratis, '}solo con tu correo y sin contraseña. Si ya tenés una, entrás por acá también.</p></div>
          <button type="button" class="com-b" data-c="acepto">Seguir con mi correo</button>
          <p class="com-nota">Al seguir aceptás los términos y cómo cuidamos tus datos.</p><button type="button" class="com-link" data-c="terminos">Leer los términos</button>
          <p class="com-nota">Con cuenta podés dibujar y medir en el mapa, ver las nubes en 3D y guardar fotos y animaciones. El tiempo, los mapas, las alertas y los avisos son para todos, sin cuenta.</p>`, ''];
        return [h('Comunidad'), `<div class="com-hola">${svg(GENTE, 46)}<h3>Gente que mira el cielo como vos</h3><p>Chateá con los de tu región y, si querés, aparecé en el mapa en tiempo real.</p></div>
          <div class="com-caja"><p><b>Antes de entrar</b></p><p>Es solo para mayores de 18. Al aceptar, declarás que tenés 18 años o más y que leíste los términos y cómo cuidamos tus datos.</p><button type="button" class="com-link" data-c="terminos">Leer los términos</button></div>
          <button type="button" class="com-b" data-c="acepto">Tengo 18 o más y acepto</button><button type="button" class="com-b dos" data-c="cerrar">No acepto</button>
          <p class="com-nota">Si no aceptás, Nubento sigue funcionando igual que siempre, sin cuenta.</p>`, ''];
      case 'nuevos':
        return [h('Cambiaron los términos'), `<p>Los escribimos más completos: ahora cuentan cómo cuidamos tus datos, qué podés esperar de Nubento y qué puede venir más adelante.</p><a class="com-link com-a" href="/terminos/" target="_blank" rel="noopener">Leer los términos completos</a>
          <button type="button" class="com-b" data-c="aceptar-nuevos"${dis}>Acepto</button><button type="button" class="com-b dos" data-c="cerrar">Ahora no</button>
          <p class="com-nota">Sin aceptar podés seguir usando todo lo que no necesita cuenta.</p><div class="com-pie"><button type="button" class="com-link" data-c="salir">Cerrar sesión</button><button type="button" class="com-link rojo" data-c="borrar-cuenta">Borrar mi cuenta</button></div>`, ''];
      case 'terminos':
        return [h('Términos y privacidad'), '<a class="com-link com-a" href="/terminos/" target="_blank" rel="noopener">Leer los términos completos</a>' + (this.social ? TERMINOS : TERMINOS_SOLO_CUENTA).map(([t, ps]) => `<section class="com-ter"><h3>${esc(t)}</h3><ul>${ps.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></section>`).join(''), ''];
      case 'correo':
        return [h('Entrar'), `<form class="com-form"><label>Tu correo<input name="mail" type="email" autocomplete="email" inputmode="email" required maxlength="120" value="${esc(this.mail)}" placeholder="nombre@correo.com"></label>
          <button class="com-b"${dis}>${this.ocupado ? 'Mandando…' : 'Mandame el código'}</button><p class="com-nota">Sin contraseña: te llega un código de 6 números. Sirve para crear la cuenta y para volver a entrar. Nadie ve tu correo.</p></form>`, ''];
      case 'codigo':
        return [h('Tu código'), `<form class="com-form"><p>Lo mandamos a <b>${esc(this.mail)}</b>. Vence en 10 minutos.</p><label>Los 6 números<input name="codigo" class="com-cod" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" maxlength="7" required></label>
          <button class="com-b"${dis}>${this.ocupado ? 'Entrando…' : 'Entrar'}</button><p class="com-nota">¿No llegó? Mirá en correo no deseado.</p><button type="button" class="com-link" data-c="otro-codigo">Mandar otro código</button></form>`, ''];
      case 'perfil': {
        const p = yo!, paises = [...new Set(REGIONES.map((r) => r[1]))];
        return [h(!this.social ? 'Tu cuenta' : this.completo ? 'Tu perfil' : 'Armá tu perfil'), `<div class="com-foto">${cara({ ...p, nombre: p.nombre || '?' }, 'xl')}<div><label class="com-b dos">${p.foto ? 'Cambiar foto' : 'Poner una foto'}<input type="file" accept="image/*"></label>${p.foto ? '<button type="button" class="com-link" data-c="sin-foto">Sacar la foto</button>' : '<small>Es opcional</small>'}</div></div>
          <form class="com-form"><label>${this.social ? 'Nombre que ven los demás' : 'Tu nombre'}<input name="nombre" required minlength="${NOMBRE_MIN}" maxlength="${NOMBRE_MAX}" autocomplete="nickname" value="${esc(this.escribiendo || p.nombre)}"></label>
          ${!this.social ? `<button class="com-b"${dis}>${this.completo ? 'Guardar' : 'Listo'}</button></form>` : `<label>Tu región<select name="region" required><option value="">Elegí…</option>${paises.map((x) => `<optgroup label="${x}">${REGIONES.filter((r) => r[1] === x).map((r) => `<option value="${r[0]}"${r[0] === p.region ? ' selected' : ''}>${r[2]}</option>`).join('')}</optgroup>`).join('')}</select></label>
          <p class="com-nota">Es el grupo donde vas a chatear.</p><button class="com-b"${dis}>${this.completo ? 'Guardar' : 'Listo'}</button></form>`}
          ${this.social && this.completo && p.bloqueados.length ? `<h3 class="com-sec">Personas bloqueadas</h3>${p.bloqueados.map((b) => `<div class="com-fila">${cara(b)}<span><b>${esc(b.nombre)}</b></span><button type="button" class="com-link" data-c="desbloquear" data-id="${esc(b.id)}">Desbloquear</button></div>`).join('')}` : ''}
          <div class="com-pie"><button type="button" class="com-link" data-c="terminos">Términos y privacidad</button><button type="button" class="com-link" data-c="salir">Cerrar sesión</button><button type="button" class="com-link rojo" data-c="borrar-cuenta">Borrar mi cuenta</button></div>`, ''];
      }
      case 'recorte':
        return [h('Acomodá tu foto'), `<div class="com-rec"><div class="com-marco"><canvas tabindex="0" role="img" aria-label="Tu foto. Con las flechas la movés."></canvas></div>
          <label>Acercar<input type="range" min="1" max="${ZOOM_MAX}" step="0.01" value="1"></label></div><p class="com-nota">Movela con el dedo. También podés acercarla con dos.</p>
          <button type="button" class="com-b dos" data-c="girar"${dis}>Girar</button><button type="button" class="com-b" data-c="usar-foto"${dis}>${this.ocupado ? 'Guardando…' : 'Usar esta foto'}</button>`, ''];
      case 'ubicar':
        return [h('Aparecer en el mapa'), `<div class="com-hola">${svg(PIN, 46)}<h3>Te van a ver con tu ubicación exacta</h3></div><ul class="com-puntos"><li>La ve cualquier persona con cuenta, mientras tengas Nubento abierto y con conexión.</li><li>Con el mismo botón dejás de aparecer, al instante.</li><li>Cada vez que entrás arranca apagado, y no guardamos por dónde anduviste.</li><li>Si estás en tu casa, pensá que también se va a ver dónde es.</li></ul>
          <button type="button" class="com-b" data-c="prender">Aparecer ahora</button><button type="button" class="com-b dos" data-c="atras">Mejor no</button>`, ''];
      case 'lista': {
        const otros = this.gente.filter((p) => p.id !== yo!.id), u = this.pos ?? this.c.user();
        const dist = new Map(otros.map((p) => [p.id, u ? km(u, p) : 0]));
        otros.sort((a, b) => dist.get(a.id)! - dist.get(b.id)!);
        const fila = (c: Charla) => `<button type="button" class="com-fila" data-c="sala" data-sala="${esc(c.sala)}">${c.con ? cara(c.con) : `<span class="com-cara grupo">${svg(GENTE, 24)}</span>`}<span><b>${esc(c.con?.nombre ?? regionNombre(c.sala.slice(2)))}</b><small>${c.estado === 'pedido' ? 'Quiere escribirte' : c.ultimo ? `${c.ultimo.mio ? 'Vos: ' : ''}${esc(c.ultimo.txt)}` : 'Todavía no hay mensajes'}</small></span><em>${c.ultimo ? cuando(c.ultimo.t) : ''}${c.sinLeer ? `<i>${c.sinLeer}</i>` : ''}</em></button>`;
        const lim = yo!.limitado, cs = this.charlas, priv = cs?.filter((c) => c.con) ?? [];
        return [`<button type="button" class="com-yo" data-c="perfil" aria-label="Tu perfil">${cara(yo!)}<span><b>${esc(yo!.nombre)}</b><small>Ver mi perfil</small></span></button>`, `
          ${lim ? '<div class="com-caja"><p><b>Tu cuenta está limitada</b></p><p>Te frenamos 10 mensajes que no cumplían las reglas. Podés leer, pero no escribir, aparecer en el mapa ni ver a los demás. Si creés que es un error, escribinos desde Ajustes → Mandar un comentario, con tu nombre de acá.</p></div>' : `<button type="button" class="com-aparecer" data-c="alternar" aria-pressed="${this.enVivo}">${svg(PIN, 26)}<span><b>${this.enVivo ? (this.pos ? 'Te están viendo en el mapa' : 'Buscando tu ubicación…') : 'Aparecer en el mapa'}</b><small>${this.enVivo ? 'Tocá para dejar de aparecer' : 'Con tu ubicación exacta, mientras estés acá'}</small></span></button>`}
          <h3 class="com-sec">Tu grupo</h3>${cs ? cs.filter((c) => !c.con).map(fila).join('') : '<p class="com-nota">Cargando…</p>'}
          <h3 class="com-sec">Privados</h3>${priv.length ? priv.map(fila).join('') : '<p class="com-nota">Tocá a alguien en el mapa o en el grupo para escribirle.</p>'}
          ${lim ? '' : `<h3 class="com-sec">En el mapa ahora${otros.length ? ` · ${otros.length}` : ''}</h3>${otros.length ? otros.slice(0, 40).map((p) => `<button type="button" class="com-fila" data-c="persona" data-id="${esc(p.id)}">${cara(p)}<span><b>${esc(p.nombre)}</b>${u ? `<small>A ${dist.get(p.id)! < 1 ? 'menos de 1' : Math.round(dist.get(p.id)!)} km</small>` : ''}</span></button>`).join('') : '<p class="com-nota">No hay nadie más en este momento.</p>'}
          <button type="button" class="com-link" data-c="ver">${this.ver ? 'No mostrarme gente en el mapa' : 'Mostrarme la gente en el mapa'}</button>`}`, ''];
      }
      case 'sala': {
        const s = this.sala!;
        return [s.con ? `<button type="button" class="com-yo" data-c="persona" data-id="${esc(s.con.id)}" aria-label="Ver a ${esc(s.con.nombre)}">${cara(s.con)}<span><b>${esc(s.con.nombre)}</b><small>Privado</small></span></button>` : h(esc(regionNombre(yo!.region!)), 'Grupo de tu región'), '<div class="com-ms" role="log" aria-live="polite"></div>', `<div class="com-abajo"></div>`];
      }
      case 'persona': {
        const { p, m } = this.quien!, g = this.gente.find((x) => x.id === p.id);
        return [h('Perfil'), `<div class="com-hola">${cara(p, 'xl')}<h3>${esc(p.nombre)}</h3>${g ? '<p>Está en el mapa ahora</p>' : ''}</div>${m ? `<blockquote>${esc(m.txt)}</blockquote>` : ''}
          <button type="button" class="com-b" data-c="escribir">Escribirle en privado</button>${g ? '<button type="button" class="com-b dos" data-c="en-mapa">Ver en el mapa</button>' : ''}
          <div class="com-pie"><button type="button" class="com-link rojo" data-c="denuncia">${m ? 'Denunciar este mensaje' : 'Denunciar'}</button><button type="button" class="com-link rojo" data-c="bloquear">Bloquear</button></div>`, ''];
      }
      case 'denuncia':
        return [h(`Denunciar a ${esc(this.quien!.p.nombre)}`), `<p>¿Qué pasó?</p>${MOTIVOS.map((x) => `<button type="button" class="com-b dos" data-c="denunciar" data-m="${esc(x)}">${esc(x)}</button>`).join('')}<p class="com-nota">La otra persona no se entera de quién denunció. Si corrés peligro, llamá al número de emergencias de tu país.</p>`, ''];
    }
  }

  private pintarMs(arriba = false) {
    const host = this.el.querySelector<HTMLElement>('.com-ms'), pie = this.el.querySelector<HTMLElement>('.com-abajo'), caja = this.el.querySelector<HTMLElement>('.com-cuerpo');
    if (!host || !pie || !caja || !this.sala) return;
    const alto = caja.scrollHeight, abajo = alto - caja.scrollTop - caja.clientHeight < 90 || !host.childElementCount;
    let dia = '', de = '';
    host.innerHTML = !this.ms
      ? '<p class="com-nota">Cargando…</p>'
      : `${(this.ms = this.ms.filter((m) => m.t > Date.now() - 86_400_000)) && this.hayMas ? '<button type="button" class="com-link" data-c="mas">Ver mensajes anteriores</button>' : `<p class="com-nota">${this.sala.con ? 'No se pueden pasar teléfonos, direcciones, redes ni links. Nunca des claves ni códigos. Los mensajes se borran a las 24 horas.' : 'No se pueden pasar teléfonos, direcciones, redes ni links. Los mensajes se borran a las 24 horas y no son avisos oficiales.'}</p>`}${this.ms
          .map((m) => {
            const d = DIA.format(m.t), nuevo = d !== dia, mio = m.de.id === this.yo!.id, sigue = !nuevo && de === m.de.id;
            dia = d;
            de = m.de.id;
            return `${nuevo ? `<p class="com-dia">${d}</p>` : ''}<div class="com-m${mio ? ' mio' : ''}${sigue ? ' sigue' : ''}">${mio || this.sala!.con ? '' : sigue ? '<span class="com-hueco"></span>' : `<button type="button" class="com-q" data-c="persona" data-id="${esc(m.de.id)}" data-mid="${m.id}" aria-label="Ver a ${esc(m.de.nombre)}">${cara(m.de)}</button>`}<button type="button" class="com-g" data-c="${mio ? 'mio' : 'persona'}" data-id="${esc(m.de.id)}" data-mid="${m.id}">${mio || sigue || this.sala!.con ? '' : `<b>${esc(m.de.nombre)}</b>`}<span>${esc(m.txt)}</span><small>${HORA.format(m.t)}</small></button></div>`;
          })
          .join('')}`;
    const e = this.charlas?.find((c) => c.sala === this.sala!.id)?.estado;
    const modo = this.yo!.limitado ? 'limitado' : e === 'pedido' ? 'pedido' : e === 'esperando' ? 'espera' : 'chat';
    if (pie.dataset.m !== modo) {
      pie.dataset.m = modo;
      pie.innerHTML = modo === 'pedido'
        ? `<div class="com-pedido"><p>${esc(this.sala.con!.nombre)} quiere escribirte.</p><button type="button" class="com-b" data-c="aceptar">Aceptar</button><button type="button" class="com-b dos" data-c="rechazar">No, gracias</button></div>`
        : modo === 'limitado' ? '<p class="com-nota">No podés escribir: juntaste 10 mensajes frenados. Si fue un error, escribinos desde Ajustes → Mandar un comentario.</p>'
        : modo === 'espera' ? '<p class="com-nota">Le llegó tu mensaje. Cuando lo acepte van a poder seguir charlando.</p>'
          : `<form class="com-esc"><input name="txt" maxlength="${TEXTO_MAX}" placeholder="Escribí un mensaje…" aria-label="Tu mensaje" autocomplete="off" enterkeyhint="send"><button type="submit" aria-label="Enviar">${ENVIAR}</button></form>`;
    }
    pie.querySelector('.com-mal')?.remove();
    if (this.msg) pie.insertAdjacentHTML('afterbegin', `<p class="com-mal" role="alert">${esc(this.msg)}</p>`);
    if (arriba) caja.scrollTop += caja.scrollHeight - alto;
    else if (abajo) caja.scrollTop = caja.scrollHeight;
  }

  // ---------- acciones ----------
  /** Hace algo contra el servidor mostrando que está en eso y, si falla, por qué. */
  private async con(f: () => Promise<void>) {
    this.ocupado = true;
    this.msg = '';
    if (this.vista !== 'sala') this.pintar();
    try {
      await f();
    } catch (e) {
      this.msg = (e as Error).message;
      if (this.espera && this.vista === 'correo' && e instanceof Falla && e.codigo >= 502) {
        this.pase = true;
        this.msg += ' Mientras tanto usalo sin cuenta: cerrá esta pantalla y listo.';
      }
    }
    this.ocupado = false;
    if (this.vista === 'sala') this.pintarMs();
    else this.pintar();
  }
  private abrirSala(id: string, con: Persona | null) {
    this.sala = { id, con };
    this.ms = null;
    this.hayMas = false;
    this.ir('sala');
    // Una charla que todavía no empezó no tiene nada para traer.
    if (id.startsWith('p:') && !this.charlas?.some((c) => c.sala === id)) {
      this.ms = [];
      this.pintarMs();
    } else void this.traerMensajes();
  }
  private get acepta() {
    return { acepto: true, terminos: this.social ? TERMINOS_VERSION : TERMINOS_CUENTA };
  }
  private async enviar(d: FormData) {
    const v = (k: string) => String(d.get(k) ?? '').trim();
    const ok = this.acepta;
    if (this.vista === 'correo') {
      this.mail = v('mail');
      await this.con(async () => {
        await this.api('codigo', { ...ok, mail: this.mail });
        this.ocupado = false;
        this.ir('codigo');
      });
    } else if (this.vista === 'codigo')
      await this.con(async () => {
        this.yo = (await this.api<{ yo: Yo }>('entrar', { ...ok, mail: this.mail, codigo: v('codigo') })).yo;
        this.atras = [];
        this.adentro();
      });
    else if (this.vista === 'perfil')
      await this.con(async () => {
        const era = this.completo;
        this.yo = (await this.api<{ yo: Yo }>('perfil', { nombre: v('nombre'), region: v('region') })).yo;
        this.escribiendo = '';
        if (!this.social) {
          if (this.espera) return this.sync(), this.cerrar();
          this.msg = GUARDADO;
          return this.sync();
        }
        if (era) {
          await this.traerCharlas();
          this.retroceder();
        } else this.adentro();
      });
    else if (this.vista === 'sala') {
      const i = this.el.querySelector<HTMLInputElement>('.com-esc input')!, txt = i.value.trim(), s = this.sala!;
      if (!txt) return;
      i.value = '';
      i.focus();
      await this.con(async () => {
        try {
          const { m } = await this.api<{ m: Mensaje }>('mensaje', { txt, con: s.con?.id });
          if (this.sala?.id === s.id) this.llego(m);
        } catch (e) {
          // No salió: el texto vuelve a la caja, si no empezó a escribir otra cosa.
          if (this.sala?.id === s.id && !i.value) i.value = txt;
          throw e;
        }
      });
    }
  }
  /** Ya entró: si le falta el perfil, a completarlo; si no, adentro. */
  private adentro() {
    this.ocupado = false;
    if (this.completo && this.espera) return this.conectar(), this.sync(), this.cerrar();
    if (!this.completo || !this.social) return this.sync(), this.ir('perfil', true);
    this.conectar();
    const q = this.quiere;
    this.quiere = false;
    this.vista = 'lista';
    this.ir(q ? 'ubicar' : 'lista', !q);
    this.sync();
  }
  private escribiendo = '';
  private async subirFoto(f: File) {
    try {
      this.rec = await Recorte.abrir(f);
    } catch {
      this.msg = 'No pudimos abrir esa foto. Probá con otra.';
      return this.pintar();
    }
    // Lo que ya había escrito en el nombre no se pierde al ir y volver.
    this.escribiendo = this.el.querySelector<HTMLInputElement>('[name="nombre"]')?.value ?? '';
    this.ir('recorte');
  }
  private async accion(a: string, d: DOMStringMap) {
    const buscar = (id: string): Persona | undefined => this.ms?.find((m) => m.de.id === id)?.de ?? this.gente.find((p) => p.id === id) ?? this.charlas?.find((c) => c.con?.id === id)?.con ?? undefined;
    switch (a) {
      case 'cerrar': return this.cerrar();
      case 'atras': return this.atras.length ? this.retroceder() : this.cerrar();
      case 'terminos': return this.ir('terminos');
      case 'acepto': return this.ir('correo');
      case 'aceptar-nuevos': return this.con(async () => {
        this.yo = (await this.api<{ yo: Yo }>('aceptar-terminos', this.acepta)).yo;
        this.sync();
        if (this.espera && this.completo) this.cerrar();
        else this.ir('perfil', true);
      });
      case 'perfil': return this.ir('perfil');
      case 'alternar': return this.alternar();
      case 'prender':
        this.prender();
        return this.enVivo ? this.cerrar() : undefined;
      case 'otro-codigo': return this.con(async () => {
        await this.api('codigo', { mail: this.mail, ...this.acepta });
        this.msg = 'Listo, te mandamos otro. El anterior ya no sirve.';
      });
      case 'girar': return this.rec?.girar();
      case 'usar-foto': return this.con(async () => {
        this.yo = (await this.api<{ yo: Yo }>('foto', { foto: this.rec!.resultado() })).yo;
        this.rec = null;
        this.retroceder();
        this.sync();
      });
      case 'sin-foto': return this.con(async () => void (this.yo = (await this.api<{ yo: Yo }>('foto', { foto: null })).yo));
      case 'ver':
        localStorage.setItem(LS_VER, this.ver ? '0' : '1');
        this.pintarGente();
        return this.pintar();
      case 'sala': {
        const c = this.charlas!.find((x) => x.sala === d.sala)!;
        return this.abrirSala(c.sala, c.con);
      }
      case 'mas': return this.traerMensajes(this.ms![0]?.id);
      case 'persona': {
        const p = buscar(d.id!);
        if (!p) return;
        this.quien = { p, m: this.ms?.find((m) => m.id === Number(d.mid)) ?? null };
        return this.ir('persona');
      }
      case 'mio':
        if (confirm('¿Borrar este mensaje para todos?')) await this.con(async () => void (await this.api('borrar-mensaje', { id: Number(d.mid) })));
        return;
      case 'escribir': {
        const p = this.quien!.p, x = this.yo!.id;
        this.atras = [];
        this.vista = 'lista';
        return this.abrirSala(`p:${x < p.id ? `${x}:${p.id}` : `${p.id}:${x}`}`, p);
      }
      case 'en-mapa': {
        const g = this.gente.find((p) => p.id === this.quien!.p.id);
        if (!this.ver) localStorage.setItem(LS_VER, '1');
        this.cerrar();
        // El «atrás» que cierra la pantalla tiene que terminar antes de pasar al mapa.
        if (g) setTimeout(() => (this.pintarGente(), this.c.verEn(g)), 60);
        return;
      }
      case 'aceptar':
      case 'rechazar': return this.con(async () => {
        await this.api('charla', { sala: this.sala!.id, aceptar: a === 'aceptar' });
        await this.traerCharlas();
        if (a === 'rechazar') this.retroceder();
      });
      case 'denuncia': return this.ir('denuncia');
      case 'denunciar': return this.con(async () => {
        await this.api('denunciar', { id: this.quien!.p.id, mid: this.quien!.m?.id, motivo: d.m });
        this.retroceder();
        this.msg = 'Gracias, la vamos a revisar. Si no querés que te vea ni te escriba, bloqueá a esta persona.';
      });
      case 'bloquear': {
        const p = this.quien!.p;
        if (!confirm(`¿Bloquear a ${p.nombre}? No se van a ver en el mapa ni se van a poder escribir.`)) return;
        return this.con(async () => {
          this.yo = (await this.api<{ yo: Yo }>('bloquear', { id: p.id })).yo;
          this.atras = [];
          this.sala = this.ms = null;
          this.vista = 'lista';
          await this.traerCharlas();
        });
      }
      case 'desbloquear': return this.con(async () => {
        this.yo = (await this.api<{ yo: Yo }>('bloquear', { id: d.id, si: false })).yo;
        void this.traerCharlas();
      });
      case 'salir': return this.con(async () => {
        await this.api('salir', {});
        this.afuera();
      });
      case 'borrar-cuenta':
        if (!confirm(`¿Borrar tu cuenta para siempre? Se van tu nombre${this.social ? ', tu foto, tus mensajes y tus charlas privadas' : ' y tu foto'}.`)) return;
        return this.con(async () => {
          await this.api('borrar-cuenta', {});
          this.afuera();
        });
    }
  }
}
