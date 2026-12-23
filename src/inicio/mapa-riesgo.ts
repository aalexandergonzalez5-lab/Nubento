/**
 * Mapa de riesgo de Nubento: dónde y a qué hora puede haber tiempo severo. Color: qué tan probable (cuántos modelos lo
 * muestran). Se mueve y se acerca con los dedos, se toca en cualquier lugar para ver el detalle, se recorre por horas y se
 * comparte. Encima de los colores va lo mínimo: nada los tapa.
 * Diseño y criterio propios; no es un producto oficial (docs/severo-inicio.md).
 */
import type { TormentaSevera } from '../../shared/inicio.ts';
import { CHANCE_TEXT, TORNADO_TEXT, type Chance, type ModelsPointResponse } from '../../shared/modelos.ts';
import type { Tamano } from '../../shared/peligros.ts';
import { CAJA, HORAS, latDe, lonDe, PARTES, partesDe, type RiesgoResponse, type RiesgoVivoResponse } from '../../shared/riesgo.ts';
import { deliver } from '../ui/entregar.ts';
import { markSvg } from '../ui/marca.ts';
import { esc } from '../ui/panel.ts';
import { iconoSvg, type Icono } from '../warnings/iconos.ts';
import { casilla, dichoZona, leer, leerVivo, manchas, nombreZona, resumenZonas, zonasDe, type Datos, type Que } from './riesgo-cuentas.ts';
import { COL, FondoRiesgo, foto, type Marca } from './riesgo-mapa.ts';
import { riesgosDe } from './severo.ts';
import { ZONAS, ZONAS_EN } from './zonas.ts';
import { hora, nombreDia } from './texto.ts';

const QUE: [Que, string, Icono | null][] = [['todo', 'Todo', null], ['granizo', 'Granizo', 'granizo'], ['rafagas', 'Ráfagas', 'viento'], ['supercelda', 'Superceldas', 'tormenta'], ['tornado', 'Tornados', 'tornado'], ['lluvia', 'Lluvia fuerte', 'lluvia']];
const DICHO: Record<Que, string> = { todo: 'Tiempo severo', granizo: 'Granizo grande', rafagas: 'Ráfagas muy fuertes', supercelda: 'Superceldas', tornado: 'Ambiente para tornados', lluvia: 'Lluvia fuerte' };
/** Qué es cada cosa, sin números ni lugares (las cuentas están en como.ts). */
const ES: Record<Exclude<Que, 'todo'>, string> = {
  granizo: 'Piedras de hielo que crecen dentro de la tormenta. Las grandes rompen vidrios, autos y techos.',
  rafagas: 'Viento muy fuerte que baja de golpe de la tormenta. Puede voltear árboles, cables y chapas.',
  supercelda: 'Tormentas que giran y duran horas. Son las que más granizo grande y viento fuerte pueden traer.',
  tornado: 'Una columna de aire que gira y toca el suelo. El color dice qué tan favorable es el ambiente, no dónde va a haber uno.',
  lluvia: 'Mucha agua en el día. Puede inundar calles y zonas bajas.',
};
const LETRA = "'Archivo Variable', system-ui, sans-serif";

const NADA: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const sinAnim = () => document.documentElement.classList.contains('no-anim') || matchMedia('(prefers-reduced-motion: reduce)').matches;
const zonas = zonasDe(ZONAS_EN);

export interface EstadoRiesgo { dia: number; fechas: string[]; lugar: { lon: number; lat: number } | null; severas: TormentaSevera[] }
export interface RiesgoCtx { mirar(l: { lon: number; lat: number; nombre: string }): void; /** Abre la explicación de cómo se calcula. */ como(): void }

export class MapaRiesgo {
  private host: HTMLElement;
  private c: RiesgoCtx;
  private s: EstadoRiesgo = { dia: 0, fechas: [], lugar: null, severas: [] };
  private que: Que = 'todo';
  private parte: number | null = null;
  private grande = false;
  private punto: { lon: number; lat: number } | null = null;
  private fichaHtml = '';
  private datos = new Map<number, { at: number; d: Datos }>();
  private pidiendo = new Set<number>();
  /** Las tormentas de ahora se suman al mapa de hoy; se renuevan seguido porque se mueven. */
  private vivo: { at: number; v: Datos['v'] } = { at: 0, v: null };
  private error = false;
  private reloj = 0;
  /** Las manchas de cada peligro y hora ya armadas. */
  private hechas = new Map<string, GeoJSON.FeatureCollection>();
  private fondo: FondoRiesgo | null = null;
  private sinMapa = false;
  private abierto = false;
  private marcado = '';
  private armando = false;

  constructor(host: HTMLElement, c: RiesgoCtx) {
    this.host = host;
    this.c = c;
    host.innerHTML = '<h2>Mapa de riesgo</h2><p class="ini-sub" data-r="sub"></p><div class="mr-todo"><div data-r="dias"></div><div data-r="que"></div><div class="mr-caja"><div class="mr-map" role="img"></div><span class="mr-no">Estimación no oficial</span><span class="mr-osm"><a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>, datos de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></span><div class="mr-bot"><button type="button" data-rc="mas" aria-label="Acercar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg></button><button type="button" data-rc="menos" aria-label="Alejar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/></svg></button><button type="button" data-rc="yo" aria-label="Ir a mi zona"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg></button><button type="button" data-rc="grande"></button></div></div><div data-r="ficha" aria-live="polite"></div><div data-r="horas"></div><p class="sv-ley" data-r="ley"></p></div><div data-r="zonas"></div>';
    host.addEventListener('click', (e) => this.click(e));
    host.addEventListener('toggle', (e) => { const x = e.target as HTMLDetailsElement; if (x.classList.contains('mr-que-es')) this.abierto = x.open; }, true);
    addEventListener('popstate', () => this.agrandar(false));
    addEventListener('keydown', (e) => e.key === 'Escape' && this.agrandar(false));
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
    if (s.dia === 0) void this.pedirVivo();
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
      this.hechas.clear();
      this.error = false;
    } catch {
      this.error = true;
    } finally {
      this.pidiendo.delete(dia);
      this.pintar();
    }
  }

  private async pedirVivo() {
    if (Date.now() - this.vivo.at < 3 * 60_000) return;
    this.vivo.at = Date.now();
    const v = await fetch('/api/riesgo/vivo').then((r) => (r.ok ? (r.json() as Promise<RiesgoVivoResponse>) : null)).then((r) => r && leerVivo(r)).catch(() => null);
    this.vivo.v = v;
    this.hechas.clear();
    this.pintar();
  }

  private get d(): Datos | null {
    const x = this.datos.get(this.s.dia)?.d;
    // Las de hace mucho ya no están donde dice.
    if (x) x.v = this.s.dia === 0 && this.vivo.v && Date.now() - this.vivo.v.hora < 30 * 60_000 ? this.vivo.v : null;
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
    this.poner('sub', d ? `Tocá cualquier lugar para ver qué puede pasar ahí. Con dos dedos lo movés y lo acercás.${d.v ? ` Suma las tormentas de las ${hora(d.v.hora)}.` : ''}` : this.error ? 'No se pudo cargar el mapa. Se vuelve a intentar solo.' : 'Armando el mapa…');
    this.poner('dias', `<div class="sv-seg" role="group" aria-label="Día">${this.s.fechas.map((f, k) => `<button type="button" data-sd="${k}" aria-pressed="${k === this.s.dia}">${nombreDia(f, k)}</button>`).join('')}</div>`);
    this.poner('que', `<div class="mr-que" role="group" aria-label="Qué peligro mirar">${QUE.map(([q, n, i]) => `<button type="button" data-rq="${q}" aria-pressed="${q === this.que}">${i ? iconoSvg(i) : ''}${n}</button>`).join('')}</div>`);
    const b = this.host.querySelector<HTMLElement>('[data-rc="grande"]')!;
    b.setAttribute('aria-label', this.grande ? 'Salir de pantalla completa' : 'Ver en pantalla completa');
    b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${this.grande ? 'M6 6l12 12M18 6 6 18' : 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5'}"/></svg>`;
    this.host.querySelector<HTMLElement>('[data-rc="yo"]')!.hidden = !this.s.lugar;
    const hay = !!d?.partes.some(Boolean);
    this.poner('horas', hay ? `<div class="mr-horas" role="group" aria-label="Hora del día"><button type="button" class="mr-play" data-rp aria-label="${this.reloj ? 'Parar' : 'Ver cómo cambia en el día'}">${this.reloj ? '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>'}</button><button type="button" data-rh="-1" aria-pressed="${this.parte === null}"><b>Todo</b>el día</button>${PARTES.map((n, k) => `<button type="button" data-rh="${k}" aria-pressed="${this.parte === k}"${d!.partes[k] && !this.pasada(k) ? '' : ' disabled'}><b>${n}</b>${this.pasada(k) ? 'ya pasó' : `${HORAS[k]} h`}</button>`).join('')}</div>` : '');
    this.poner('ley', `<b>${this.que === 'tornado' ? 'Ambiente' : 'Probabilidad'}</b>${([3, 2, 1] as const).map((c) => `<span class="p${c}"><i></i>${(this.que === 'tornado' ? TORNADO_TEXT : CHANCE_TEXT)[c]}</span>`).join('')}<span><i class="co"></i>Tormentas comunes</span>${this.s.dia === 0 && this.s.severas.length ? '<span><i class="to"></i>Severa ahora</span>' : ''}<button type="button" class="ini-link" data-como>¿Qué quiere decir?</button>`);
    this.poner('ficha', this.fichaHtml);
    this.poner('zonas', d ? this.zonasHtml(d) : '');
    this.mapa();
  }

  private zonasHtml(d: Datos): string {
    const zs = resumenZonas(d, this.que, this.parte, zonas, ZONAS), max = 6;
    const fila = (z: (typeof zs)[number]) => `<button type="button" class="sv-t p${z.c}" data-rz="${lonDe(z.k % CAJA.ni)},${latDe(Math.floor(z.k / CAJA.ni))}"><b>${esc(nombreZona(z))}</b><span>${this.que === 'todo' ? `${CHANCE_TEXT[z.c]}: ${dichoZona(z)}` : this.que === 'tornado' ? `Ambiente ${TORNADO_TEXT[z.c].toLowerCase()}` : `Probabilidad ${CHANCE_TEXT[z.c].toLowerCase()}`}${z.cuando ? `, más que nada ${z.cuando}` : ''}.</span></button>`;
    const hoy = this.s.dia === 0 ? `<button type="button" class="ini-sg" data-pel="${this.que === 'todo' ? 'granizo' : this.que === 'lluvia' ? 'intensa' : this.que}">Ver con el satélite</button>` : '';
    return `<h3>${this.que === 'todo' ? 'Las zonas más comprometidas' : this.que === 'tornado' ? 'Dónde el ambiente ayuda a los tornados' : `Dónde es más probable: ${DICHO[this.que].toLowerCase()}`}</h3>${
      zs.length ? zs.slice(0, max).map(fila).join('') + (zs.length > max ? `<details><summary>Ver ${zs.length - max} más</summary>${zs.slice(max).map(fila).join('')}</details>` : '') : `<p class="ini-sub">${this.que === 'tornado' ? 'Ninguna zona tiene ambiente favorable' : 'Ninguna zona llega a probabilidad media'}${this.parte === null ? ' este día' : ' en esas horas'}.</p>`
    }<div class="ini-acc">${this.que === 'tornado' ? '' : '<button type="button" class="ini-pri" data-rs>Compartir el mapa</button>'}${hoy}</div>${this.esHtml()}
    <p class="ini-fte">Hecho con ${d.modelos.map((m) => m.nombre).join(', ')}${d.v ? ', más las tormentas de ahora (satélite y rayos)' : ''}. Es una estimación de Nubento, no un aviso oficial: para eso está el SMN.</p>`;
  }

  /** Qué es lo que se está mirando y qué dice cada color, plegado para no tapar las zonas. */
  private esHtml(): string {
    const tor = this.que === 'tornado', fila = (i: string, n: string, t: string, c = '') => `<li${c}>${i}<span><b>${n}</b>${t}</span></li>`;
    const color = (c: number, n: string, t: string) => fila('<i></i>', n, t, ` class="${c ? `p${c}` : 'co'}"`);
    return `<details class="mr-que-es"${this.abierto ? ' open' : ''}><summary>Qué es cada cosa</summary><ul class="mr-es">${QUE.filter(([q]) => (this.que === 'todo' ? q !== 'todo' && q !== 'tornado' : q === this.que)).map(([q, n, i]) => fila(iconoSvg(i!), n, ES[q as keyof typeof ES])).join('')}${
      tor ? color(3, TORNADO_TEXT[3], 'El ambiente más favorable.') + color(2, TORNADO_TEXT[2], 'El ambiente ayuda.') + color(1, TORNADO_TEXT[1], 'El ambiente ayuda poco.')
      : color(3, CHANCE_TEXT[3], 'Todos los modelos lo muestran, o hay una tormenta que lo puede traer.') + color(2, CHANCE_TEXT[2], 'La mayoría lo muestra.') + color(1, CHANCE_TEXT[1], 'Lo muestra uno solo.')
    }${color(0, 'Tormentas comunes', 'Puede haber tormenta, sin nada severo.')}</ul></details>`;
  }

  /** Lo que se ve al entrar: las tormentas fuertes son del centro y el norte; el sur entra solo si la persona está ahí. */
  private get inicial(): [number, number, number, number] {
    const l = this.s.lugar;
    return [-75.4, l && l.lat < -42 ? -55.6 : -43.2, -47, -20.8];
  }
  private armar(): FondoRiesgo | null {
    if (this.fondo || this.sinMapa) return this.fondo;
    const el = this.host.querySelector<HTMLElement>('.mr-map')!;
    if (!el.clientWidth) return null;
    // Primero se ve la pestaña, después se arma el mapa: el toque responde en el acto.
    if (!this.armando) {
      this.armando = true;
      requestAnimationFrame(() => setTimeout(() => this.mapa()));
      return null;
    }
    try {
      this.fondo = new FondoRiesgo(el, this.inicial, sinAnim() ? 0 : 320);
    } catch {
      this.sinMapa = true;
      el.innerHTML = '<p>Este navegador no puede mostrar el mapa. Abajo están las zonas.</p>';
      return null;
    }
    this.fondo.map.on('click', (e) => {
      this.parar();
      void this.tocar({ lon: e.lngLat.lng, lat: e.lngLat.lat });
    });
    return this.fondo;
  }

  private agrandar(si: boolean) {
    if (si === this.grande) return;
    this.grande = si;
    this.host.querySelector('.mr-todo')!.classList.toggle('grande', si);
    document.documentElement.classList.toggle('mr-abierto', si);
    const g = this.fondo?.map.cooperativeGestures;
    if (si) g?.disable();
    else g?.enable();
    // El botón «atrás» del celu cierra la pantalla completa en vez de irse de la página.
    if (si) history.pushState({ mr: 1 }, '');
    else if (history.state?.mr) history.back();
    this.pintar();
  }

  private de(d: Datos, que: Que, parte: number | null) {
    const k = `${d.fecha}|${que}|${parte}|${d.v?.hora ?? ''}`;
    return this.hechas.get(k) ?? (this.hechas.set(k, manchas(d, que, parte)), this.hechas.get(k)!);
  }
  private mapa() {
    const f = this.armar(), d = this.d;
    this.host.querySelector('.mr-map')!.setAttribute('aria-label', d ? `${DICHO[this.que]}, ${nombreDia(d.fecha, this.s.dia).toLowerCase()}. Las zonas están en la lista de abajo.` : 'Mapa cargando');
    if (!f) return;
    f.poner(d ? this.de(d, this.que, this.parte) : NADA);
    const { lugar: l } = this.s, ts = this.s.dia === 0 && this.parte === null ? this.s.severas : [];
    const ms: Marca[] = [...ts.map((t) => ({ q: 'to' as const, lon: t.lon, lat: t.lat })), ...(l ? [{ q: 'yo' as const, lon: l.lon, lat: l.lat }] : []), ...(this.punto ? [{ q: 'punto' as const, ...this.punto }] : [])];
    const k = JSON.stringify(ms);
    if (k !== this.marcado) f.marcas(ms);
    this.marcado = k;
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
        const g = dia === 0 && k >= 0 ? this.d?.v?.g : null;
        const vivo = g && g.tormenta[k] ? { granizo: { c: g.granizo[k] as Chance, tam: g.tam[k] as Tamano }, rafagas: { c: g.rafagas[k] as Chance }, supercelda: { c: g.supercelda[k] as Chance }, lluvia: g.lluvia[k] as Chance } : null;
        const ps = partesDe(ds), top = Math.max(0, ...ps.map((q) => q?.c ?? 0)), hs = top ? ps.flatMap((q, i) => (q?.c === top ? [PARTES[i].toLowerCase()] : [])) : [];
        html = `<div class="mr-f"><button type="button" class="mr-x" data-rx aria-label="Cerrar">×</button><b>${esc(nombre || 'Mar o fuera de la zona')}</b><p>${nombreDia(f, dia)}${hs.length && hs.length < 4 ? `, con más chance de tormenta a la ${hs.join(' y la ')}` : ''}</p>${vivo && Math.max(vivo.granizo.c, vivo.rafagas.c, vivo.supercelda.c) >= 2 ? '<p>Hay una tormenta que ya está ahí o puede pasar en las próximas 2 horas.</p>' : ''}<ul>${riesgosDe(ds, this.que === 'tornado', vivo)
          .map((x) => `<li class="p${x.c}">${iconoSvg(x.ico)}<span><b>${x.nombre}</b>${x.texto}</span><em>${x.pal}</em></li>`)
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
    const c = de('rc');
    if (c === 'grande') return this.agrandar(!this.grande);
    if (c === 'yo' && this.s.lugar) return void this.fondo?.map.easeTo({ center: [this.s.lugar.lon, this.s.lugar.lat], zoom: 5.6, duration: sinAnim() ? 0 : 500 });
    if (c) return void this.fondo?.map.easeTo({ zoom: this.fondo.map.getZoom() + (c === 'mas' ? 1 : -1), duration: sinAnim() ? 0 : 280 });
    const q = de('rq') as Que | undefined, h = de('rh'), z = de('rz'), m = de('rm');
    if (q) {
      const cambia = (q === 'tornado') !== (this.que === 'tornado');
      this.que = q;
      // La ficha nombra el tornado solo en su mapa.
      if (cambia && this.punto) return void this.tocar(this.punto);
    }
    else if (h !== undefined) { this.parar(); this.parte = h === '-1' ? null : Number(h); }
    else if (de('rp') !== undefined) return this.play();
    else if (de('rx') !== undefined) { this.punto = null; this.fichaHtml = ''; }
    else if (z) {
      const [lon, lat] = z.split(',').map(Number);
      void this.tocar({ lon, lat });
      return this.host.querySelector('.mr-caja')!.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } else if (m) { this.agrandar(false); const [lon, lat, nombre] = m.split('|'); return this.c.mirar({ lon: +lon, lat: +lat, nombre }); }
    else if (de('como') !== undefined) { this.agrandar(false); return this.c.como(); }
    else if (de('rs') !== undefined) return void this.compartir(t.closest('button')!);
    else return;
    this.pintar();
  }

  /** Imagen vertical para redes: el mapa como está, con título, colores y fuente, sin nombrar zonas. Sin la ubicación de la persona. El de tornado no se comparte: una captura suelta se malinterpreta. */
  private async compartir(b: HTMLButtonElement) {
    const d = this.d;
    if (!d || this.que === 'tornado') return;
    b.disabled = true;
    try {
      const cv = document.createElement('canvas'), g = cv.getContext('2d')!, W = 1080, H = 1350, alto = 1020;
      cv.width = W;
      cv.height = H;
      await Promise.all(['600', '700', '800'].map((p) => document.fonts.load(`${p} 40px ${LETRA}`)));
      g.fillStyle = '#0b1538';
      g.fillRect(0, 0, W, H);
      const b0 = this.fondo?.map.getBounds();
      g.drawImage(await foto(W, alto, b0 ? [b0.getWest(), b0.getSouth(), b0.getEast(), b0.getNorth()] : this.inicial, this.de(d, this.que, this.parte)), 0, 170);
      const logo = new Image();
      logo.src = `data:image/svg+xml,${encodeURIComponent(markSvg().replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" '))}`;
      await logo.decode();
      g.drawImage(logo, 40, 34, 104, 104);
      const txt = (s: string, x: number, y: number, t: number, p = 600, c = '#fff', max = W) => { g.font = `${p} ${t}px ${LETRA}`; g.fillStyle = c; g.textBaseline = 'alphabetic'; g.fillText(s, x, y, max); return g.measureText(s).width; };
      const dia = new Date(`${d.fecha}T12:00:00Z`).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
      txt(DICHO[this.que], 168, 84, 50, 800, '#fff', W - 200);
      txt(`${dia[0].toUpperCase()}${dia.slice(1)}${this.parte === null ? '' : `, ${PARTES[this.parte].toLowerCase()} (${HORAS[this.parte]} h)`}`, 168, 130, 32, 600, '#b9c6ea', W - 200);
      let x = 40;
      for (const [n, c] of [...([3, 2, 1] as const).map((c) => [CHANCE_TEXT[c], c] as const), ['Comunes', 0]] as [string, number][]) {
        g.fillStyle = COL[c];
        g.beginPath();
        g.roundRect(x, 1214, 28, 28, 8);
        g.fill();
        x += 40 + txt(n, x + 40, 1238, 29) + 34;
      }
      txt('nubento.online', 40, 1312, 38, 800);
      g.textAlign = 'right';
      txt(`Estimación con ${d.modelos.map((m) => m.nombre).join(', ')}${d.v ? ' y satélite' : ''}.`, W - 40, 1290, 24, 600, '#b9c6ea');
      txt('No oficial: seguí siempre al SMN. Mapa © OpenStreetMap', W - 40, 1322, 24, 600, '#b9c6ea');
      const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png'));
      if (blob) await deliver(blob, `nubento-riesgo-${d.fecha}.png`);
    } finally {
      b.disabled = false;
    }
  }
}
