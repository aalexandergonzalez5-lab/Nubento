/**
 * «Viaje»: el tiempo en el camino a la hora en que se pasaría por cada parte. Nunca dice que una ruta es segura, y
 * siempre muestra lo que no se sabe. Lo buscado vive solo en esta pantalla.
 */
import './viaje.css';
import { CLASE_TEXTO, SALIDA_MAX_H, sePinta, type QuePeligro, type RutaViaje, type Tramo, type ViajeResponse } from '../../shared/viaje.ts';
import { duracion, hora } from '../inicio/texto.ts';
import { esc } from '../ui/panel.ts';
import { iconoSvg, type Icono } from '../warnings/iconos.ts';
import { fenomenoDe } from '../warnings/fenomeno.ts';

export interface Lugar {
  lon: number;
  lat: number;
  nombre: string;
}
export interface ViajeCtx {
  /** Tu ubicación, si se conoce. */
  user(): { lon: number; lat: number } | null;
  verMapa(v: { r: ViajeResponse; ruta: RutaViaje }): void;
  /** Se armó o se cambió el recorrido. */
  cambio(): void;
}
const HORA = 3600_000;
const ICONO: Partial<Record<QuePeligro, Icono>> = { acp: 'tormenta', tormenta: 'tormenta', ambiente: 'tormenta', lluvia: 'lluvia', viento: 'viento', rayos: 'tormenta' };
const RIO = '<svg class="tt" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8c3-2.6 6-2.6 9 0s6 2.6 9 0M3 13c3-2.6 6-2.6 9 0s6 2.6 9 0M3 18c3-2.6 6-2.6 9 0s6 2.6 9 0" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/></svg>';
const NIEBLA = '<svg class="tt" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h13M7 11h13M4 15h11M8 19h11" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/></svg>';
const icono = (t: Tramo) => (t.que === 'rio' ? RIO : t.que === 'niebla' ? NIEBLA : iconoSvg(ICONO[t.que] ?? fenomenoDe(t.titulo)));
const dia = (t: number) => new Date(t - 3 * HORA).toISOString().slice(0, 10);
const cuando = (iso: string, now = Date.now()) => { const t = Date.parse(iso); return `${dia(t) === dia(now) ? '' : dia(t) === dia(now + 24 * HORA) ? 'mañana ' : 'pasado '}${hora(t)}`; };

export class Viaje {
  abierto = false;
  /** Lo que se dibuja en el mapa. */
  actual: { r: ViajeResponse; ruta: RutaViaje } | null = null;
  private el = document.createElement('div');
  private c: ViajeCtx;
  private de: Lugar | 'yo' | null = null;
  private a: Lugar | null = null;
  private salida: string = 'ya';
  private r: ViajeResponse | null = null;
  private i = 0;
  private error = '';
  private pide = 0;
  private cargando = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private hallados: Lugar[] = [];
  private volver: HTMLElement | null = null;

  constructor(c: ViajeCtx) {
    this.c = c;
    this.el.className = 'vj';
    this.el.hidden = true;
    for (const [k, v] of [['role', 'dialog'], ['aria-modal', 'true'], ['aria-label', 'El tiempo en tu viaje']]) this.el.setAttribute(k, v);
    const campo = (k: string, t: string, ph: string) => `<label class="vj-c"><span>${t}</span><input data-c="${k}" type="search" placeholder="${ph}" autocomplete="off"></label><ul class="vj-h" data-h="${k}"></ul>`;
    this.el.innerHTML = `<div class="vj-in"><header><h2>El tiempo en tu viaje</h2><button type="button" class="vj-x" data-v="cerrar" aria-label="Cerrar">✕</button></header>
      <div class="vj-b"><div class="vj-f">${campo('de', 'Salgo de', 'Ciudad o pueblo')}${campo('a', 'Voy a', 'Ciudad o pueblo')}</div>
      <div class="vj-s" role="group" aria-label="Cuándo salís"></div><label class="vj-otra" hidden>Salgo el <input type="datetime-local"></label>
      <div class="vj-r" aria-live="polite"></div></div></div>`;
    document.body.append(this.el);
    this.el.addEventListener('click', (e) => this.click(e.target as HTMLElement));
    this.el.addEventListener('input', (e) => {
      const c = (e.target as HTMLElement).dataset.c as 'de' | 'a' | undefined;
      if (c) {
        this[c] = null;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.buscar(c), 180);
      }
    });
    this.el.addEventListener('focusin', (e) => (e.target as HTMLElement).dataset.c && (e.target as HTMLInputElement).select());
    this.el.querySelector('.vj-otra input')!.addEventListener('change', (e) => {
      this.salida = (e.target as HTMLInputElement).value || 'ya';
      void this.calcular();
    });
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.cerrar();
      const c = (e.target as HTMLElement).dataset.c as 'de' | 'a' | undefined;
      if (e.key === 'Enter' && c && this.hallados[0]) this.elegir(c, this.hallados[0]);
    });
    addEventListener('popstate', () => this.abierto && this.ocultar());
  }

  abrir(a?: Lugar) {
    if (!this.abierto) {
      this.abierto = true;
      this.volver = document.activeElement as HTMLElement | null;
      this.el.hidden = false;
      history.pushState({ ...(history.state as object | null), viaje: true }, '');
    }
    if (!this.de && this.c.user()) this.de = 'yo';
    if (a) {
      this.a = a;
      this.r = null;
    }
    this.campos();
    this.pintar();
    if (this.de && this.a) void this.calcular();
    else if (matchMedia('(pointer: fine)').matches) this.el.querySelector<HTMLElement>(`[data-c="${this.de ? 'a' : 'de'}"]`)!.focus();
    else this.el.querySelector<HTMLElement>('.vj-x')!.focus();
  }
  private cerrar() {
    if ((history.state as { viaje?: boolean } | null)?.viaje) history.back();
    else this.ocultar();
  }
  private ocultar() {
    this.abierto = false;
    this.el.hidden = true;
    this.volver?.focus?.({ preventScroll: true });
  }
  quitar() {
    this.actual = null;
    this.r = null;
    this.a = null;
    this.c.cambio();
  }

  private campos() {
    const v = (l: Lugar | 'yo' | null) => (l === 'yo' ? 'Cerca de tu ubicación' : (l?.nombre ?? ''));
    this.el.querySelector<HTMLInputElement>('[data-c="de"]')!.value = v(this.de);
    this.el.querySelector<HTMLInputElement>('[data-c="a"]')!.value = v(this.a);
    for (const u of this.el.querySelectorAll('.vj-h')) u.innerHTML = '';
    this.hallados = [];
  }

  private async buscar(c: 'de' | 'a') {
    const q = this.el.querySelector<HTMLInputElement>(`[data-c="${c}"]`)!.value.trim();
    const ul = this.el.querySelector(`[data-h="${c}"]`)!;
    if (q.length < 2) {
      ul.innerHTML = '';
      return;
    }
    try {
      const j = (await (await fetch(`/api/buscar?q=${encodeURIComponent(q)}`)).json()) as { lugares: { nombre: string; provincia: string; lat: number; lon: number }[] };
      if (this[c] || this.el.querySelector<HTMLInputElement>(`[data-c="${c}"]`)!.value.trim() !== q) return;
      this.hallados = j.lugares.slice(0, 5).map((l) => ({ lon: l.lon, lat: l.lat, nombre: `${l.nombre}, ${l.provincia}` }));
      ul.innerHTML = this.hallados.map((l, i) => `<li><button type="button" data-e="${c}" data-n="${i}">${esc(l.nombre)}</button></li>`).join('') || '<li class="vj-no">No encontré esa localidad.</li>';
    } catch {
      ul.innerHTML = '<li class="vj-no">Sin conexión. Probá de nuevo.</li>';
    }
  }
  private elegir(c: 'de' | 'a', l: Lugar) {
    this[c] = l;
    this.r = null;
    this.campos();
    (document.activeElement as HTMLElement | null)?.blur();
    void this.calcular();
  }

  private opciones(): [string, string][] {
    const m = dia(Date.now() + 24 * HORA);
    return [['ya', 'Ahora'], ['2', 'En 2 horas'], ['6', 'En 6 horas'], [`${m}T08:00`, 'Mañana a las 8'], ['otra', 'Otra hora']];
  }
  private cuandoSale(): string | undefined {
    if (this.salida === 'ya' || this.salida === 'otra') return undefined;
    return /^\d$/.test(this.salida) ? new Date(Date.now() + Number(this.salida) * HORA).toISOString() : new Date(`${this.salida}:00-03:00`).toISOString();
  }

  private async calcular() {
    const de = this.de === 'yo' ? this.c.user() : this.de;
    if (!de || !this.a) return this.pintar();
    const n = ++this.pide;
    this.error = '';
    this.cargando = true;
    this.pintar();
    const p2 = (p: { lon: number; lat: number }) => ({ lat: +p.lat.toFixed(2), lon: +p.lon.toFixed(2) });
    try {
      const x = await fetch('/api/viaje', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ de: this.de === 'yo' ? p2(de) : { lat: de.lat, lon: de.lon }, a: { lat: this.a.lat, lon: this.a.lon }, salida: this.cuandoSale() }), signal: AbortSignal.timeout(30_000) });
      const j = (await x.json()) as ViajeResponse & { error?: string };
      if (n !== this.pide) return;
      this.r = x.ok ? j : null;
      this.error = x.ok ? '' : (j.error ?? 'No pude armar el viaje.');
    } catch {
      if (n !== this.pide) return;
      this.r = null;
      this.error = 'No me pude conectar. Probá de nuevo.';
    }
    this.cargando = false;
    this.i = 0;
    this.poner();
  }
  private poner() {
    this.actual = this.r ? { r: this.r, ruta: this.r.rutas[this.i] } : null;
    this.c.cambio();
    this.pintar();
  }

  private pintar() {
    const fijas = this.opciones(), otra = !fijas.some(([k]) => k === this.salida);
    this.el.querySelector('.vj-s')!.innerHTML = fijas.map(([k, t]) => `<button type="button" data-s="${k}" aria-pressed="${k === this.salida || (k === 'otra' && otra)}">${t}</button>`).join('');
    const o = this.el.querySelector<HTMLElement>('.vj-otra')!;
    o.hidden = !(this.salida === 'otra' || otra);
    const inp = o.querySelector('input')!, loc = (t: number) => new Date(t - 3 * HORA).toISOString().slice(0, 16);
    inp.min = loc(Date.now());
    inp.max = loc(Date.now() + SALIDA_MAX_H * HORA);
    this.el.querySelector('.vj-r')!.innerHTML = this.cargando ? '<p class="vj-e">Mirando el camino…</p>' : this.error ? `<p class="vj-e">${esc(this.error)}</p><button type="button" class="vj-m" data-v="otra-vez">Probar de nuevo</button>` : this.r ? this.resultado(this.r) : '<p class="vj-e">Elegí a dónde vas y te muestro las tormentas, alertas, lluvia, viento y ríos crecidos que puede haber por donde pasás, a la hora en que pasás.</p>';
  }

  private resultado(r: ViajeResponse) {
    const x = r.rutas[this.i];
    const barra = `<div class="vj-k" role="img" aria-label="${x.tramos.filter(sePinta).length} partes con algo para mirar en ${x.km} km">${x.tramos.filter(sePinta).sort((a, b) => a.nivel - b.nivel).map((t) => `<i class="n${t.nivel}" style="left:${(t.desde / x.km) * 100}%;width:${Math.max(2, ((t.hasta - t.desde) / x.km) * 100)}%"></i>`).join('')}</div><p class="vj-kt"><span>${esc(r.de.nombre.split(',')[0])}</span><span>${esc(r.a.nombre.split(',')[0])}</span></p>`;
    const item = (t: Tramo) => {
      const donde = t.hasta - t.desde > x.km * 0.9 ? 'En todo el camino' : t.lugares.length > 1 ? `De ${t.lugares[0]} a ${t.lugares[1]}` : t.lugares.length ? `Cerca de ${t.lugares[0]}` : `Km ${t.desde}`;
      const h = [cuando(t.entra), cuando(t.sale)];
      return `<li class="n${t.nivel}">${icono(t)}<div><b>${esc(t.titulo)}</b><p>${esc(donde)}. Pasás ${h[0] === h[1] ? `cerca de las ${h[0]}` : `entre las ${h[0]} y las ${h[1]}`}.</p><p class="vj-d"><span>${CLASE_TEXTO[t.clase]}</span> ${esc(t.detalle)}</p></div></li>`;
    };
    return `${r.rutas.length > 1 ? `<div class="vj-rs" role="group" aria-label="Caminos posibles">${r.rutas.map((y, i) => `<button type="button" data-r="${i}" aria-pressed="${i === this.i}"><b>${esc(y.via)}</b><span>${y.km} km · ${duracion(y.min * 60_000)}</span></button>`).join('')}</div>` : ''}
      <div class="vj-t n${x.nivel}"><h3>${esc(x.titulo)}</h3><p>${esc(x.texto)}</p></div>
      <p class="vj-i"><b>${esc(x.via)}</b> · ${x.km} km · ${duracion(x.min * 60_000)} de manejo<br>Salís ${cuando(r.salida)}, llegás cerca de las ${cuando(x.llegada)} sin contar paradas ni tránsito.</p>
      ${barra}<button type="button" class="vj-m" data-v="mapa">Ver en el mapa con el radar</button>
      ${x.tramos.length ? `<h3>Qué puede haber</h3><ul class="vj-l">${x.tramos.map(item).join('')}</ul>` : ''}
      <h3>Lo que no sabemos</h3><ul class="vj-n">${r.faltan.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      <p class="vj-p">Camino: OSRM, servidor de FOSSGIS, con datos de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> (ODbL). <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">¿Un camino está mal? Corregí el mapa</a>. A ese servicio le mandamos solo la localidad de salida y la de llegada, no tu ubicación.</p>`;
  }

  private click(t: HTMLElement) {
    if (t === this.el) return this.cerrar();
    const b = t.closest<HTMLElement>('button');
    if (!b) return;
    const d = b.dataset;
    if (d.e) return this.elegir(d.e as 'de' | 'a', this.hallados[Number(d.n)]);
    if (d.r) {
      this.i = Number(d.r);
      return this.poner();
    }
    if (d.s) {
      this.salida = d.s;
      return d.s === 'otra' ? this.pintar() : void this.calcular();
    }
    if (d.v === 'cerrar') this.cerrar();
    if (d.v === 'otra-vez') void this.calcular();
    if (d.v === 'mapa' && this.actual) {
      const v = this.actual;
      // Primero sale del historial, así «atrás» no pasa dos veces por acá.
      addEventListener('popstate', () => this.c.verMapa(v), { once: true });
      this.cerrar();
    }
  }
}
