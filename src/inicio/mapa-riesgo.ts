/**
 * Mapa de riesgo de Nubento: dónde y a qué hora puede haber tiempo severo. Color: seis niveles que juntan
 * cuántos modelos lo muestran y qué tan fuerte es. Se mueve y se acerca con los dedos, se toca en cualquier lugar para ver el detalle, se recorre por horas y se
 * comparte. Encima de los colores va lo mínimo: nada los tapa.
 * Diseño y criterio propios; no es un producto oficial (docs/severo-inicio.md).
 */
import type { TormentaSevera } from '../../shared/inicio.ts';
import { CHANCE_TEXT, GRADO_TEXT, GRADOS, TORNADO_GRADO, type Chance, type Grado, type ModelsPointResponse } from '../../shared/modelos.ts';
import { CLASE_TEXT, type Tamano } from '../../shared/peligros.ts';
import { AYUDA_TEXT, type Potencial } from '../../shared/potencial.ts';
import { rumbo } from '../../shared/estaciones.ts';
import { CAJA, CERCA_KM, HORAS, latDe, lonDe, PARTES, parteDe, partesDe, peligrosEn, potencialDe, quedan, type CercaResponse, type RiesgoAyerResponse, type RiesgoResponse, type RiesgoVivoResponse, type SeveraVista } from '../../shared/riesgo.ts';
import { deliver } from '../ui/entregar.ts';
import { markSvg } from '../ui/marca.ts';
import { esc } from '../ui/panel.ts';
import { iconoSvg, type Icono } from '../warnings/iconos.ts';
import { acertadas, casilla, dichoZona, leer, leerVivo, manchas, nombreZona, resumenZonas, zonasDe, type Datos, type Que } from './riesgo-cuentas.ts';
import { COL, FondoRiesgo, foto, type Marca } from './riesgo-mapa.ts';
import { riesgosDe, type RiesgoAhora } from './severo.ts';
import { ZONAS, ZONAS_EN } from './zonas.ts';
import { hora, nombreDia } from './texto.ts';

const QUE: [Que, string, Icono | null][] = [['todo', 'Todo', null], ['granizo', 'Granizo', 'granizo'], ['rafagas', 'Ráfagas', 'viento'], ['supercelda', 'Superceldas', 'tormenta'], ['tornado', 'Tornados', 'tornado'], ['lluvia', 'Lluvia fuerte', 'lluvia'], ['potencial', 'Potencial', 'potencial']];
const DICHO: Record<Que, string> = { todo: 'Tiempo severo', granizo: 'Granizo grande', rafagas: 'Ráfagas muy fuertes', supercelda: 'Superceldas', tornado: 'Ambiente para tornados', lluvia: 'Lluvia fuerte', potencial: 'Potencial de tormenta severa' };
/** Qué es cada cosa, sin números ni lugares (las cuentas están en como.ts). */
const ES: Record<Exclude<Que, 'todo'>, string> = {
  granizo: 'Piedras de hielo que crecen dentro de la tormenta. Las grandes rompen vidrios, autos y techos.',
  rafagas: 'Viento muy fuerte que baja de golpe de la tormenta. Puede voltear árboles, cables y chapas.',
  supercelda: 'Tormentas que giran y duran horas. Son las que más granizo grande y viento fuerte pueden traer.',
  tornado: 'Una columna de aire que gira y toca el suelo. El color dice qué tan favorable es el ambiente donde puede haber tormenta, no dónde va a haber uno.',
  lluvia: 'Mucha agua en el día. Puede inundar calles y zonas bajas.',
  potencial: 'Qué tan fuerte podría ser una tormenta si se forma ahí, por la energía, la humedad, el viento en altura y los frentes. No dice que vaya a haber una.',
};
/** Qué quiere decir cada nivel, del más bajo al más alto. */
const COLOR: Record<'todo' | 'potencial' | 'tornado', string[]> = {
  todo: [
    'Lo muestra un solo modelo y apenas.', 'Lo muestra uno solo con ganas, o varios muy justo.', 'La mayoría coincide, sin valores grandes.',
    'Coinciden todos y es claro, o ya hay una tormenta que lo puede traer.', 'Coinciden todos y es muy fuerte.', 'Coinciden todos con valores enormes. Sale muy pocas veces.',
  ],
  potencial: [
    'Falta casi todo.', 'Falta energía, viento en altura o algo que la dispare.', 'Alcanza para una tormenta fuerte.', 'Alcanza para una tormenta severa.', 'Hay mucho de todo y algo que la dispare.', 'Energía y viento enormes a la vez. Sale muy pocas veces.',
  ],
  tornado: [
    'Es común: lo tiene un cuarto del área con tormentas.', 'Hay algo de giro, pero falta.', 'Parecido al de más de la mitad de los tornados registrados acá.', 'Pasa pocas veces. Igual, la mayoría de esas tormentas no da ninguno.', 'Lo tuvo uno de cada cinco tornados registrados acá.', 'De lo más alto que se vio en los tornados de acá.',
  ],
};
/** Qué dice cada color, según lo que se mira. */
const nivel = (q: Que) => (q === 'tornado' ? TORNADO_GRADO : GRADO_TEXT);
const colores = (q: Que) => GRADOS.map((c) => `<span class="g${c}"><i></i>${nivel(q)[c]}</span>`).join('');
const LETRA = "'Archivo Variable', system-ui, sans-serif";

const NADA: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const sinAnim = () => document.documentElement.classList.contains('no-anim') || matchMedia('(prefers-reduced-motion: reduce)').matches;
const zonas = zonasDe(ZONAS_EN);

export interface EstadoRiesgo { dia: number; fechas: string[]; lugar: { lon: number; lat: number } | null; severas: TormentaSevera[]; /** Los modelos en ese lugar, para decir lo de la zona sin tocar nada. */ modelos: ModelsPointResponse | null; vivo: RiesgoAhora | null }
/** Lo que se sabe del lugar tocado. */
interface Lugar { dia: number; f: string; lon: number; lat: number; nombre: string; m: ModelsPointResponse; cerca: CercaResponse | null }
export interface RiesgoCtx { mirar(l: { lon: number; lat: number; nombre: string }): void; /** Abre la explicación de cómo se calcula. */ como(): void; /** Se eligió otro mapa. */ elige(q: Que): void }

export class MapaRiesgo {
  private host: HTMLElement;
  private c: RiesgoCtx;
  private s: EstadoRiesgo = { dia: 0, fechas: [], lugar: null, severas: [], modelos: null, vivo: null };
  private que: Que = 'todo';
  private parte: number | null = null;
  /** La persona eligió esas horas; si no, el mapa de hoy sigue solo a la parte del día en que se está. */
  private elegida = false;
  private grande = false;
  private punto: { lon: number; lat: number } | null = null;
  /** Lo del lugar tocado, o el aviso mientras se busca. */
  private ficha: Lugar | string | null = null;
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
  /** Mirando el mapa que se había hecho para ayer. `false`: no quedó guardado. */
  private ayer: { hecho: string; d: Datos; ts: SeveraVista[] } | false | null = null;
  private enAyer = false;
  /** El corredor y los tornados que ya pasaron (solo en el mapa de tornados); se baja al abrirlo. */
  private cor: typeof import('./corredor.ts') | null = null;
  private conCorredor = false;
  private corPuesto = false;
  private real: number[] | null = null;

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
      this.ficha = null;
      this.parte = null;
      this.elegida = false;
      if (this.punto) void this.tocar(this.punto, s);
    }
    // A la medianoche «ayer» pasa a ser otro día.
    if (s.fechas[0] !== this.s.fechas[0]) this.ayer = null;
    if (s.dia || !this.ayer) this.enAyer = false;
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
    const v = await fetch('/api/riesgo/vivo').then((r) => (r.ok ? (r.json() as Promise<RiesgoVivoResponse>) : null)).then((r) => r && leerVivo(r, this.s.fechas[0])).catch(() => null);
    this.vivo.v = v;
    this.hechas.clear();
    this.pintar();
  }

  private get d(): Datos | null {
    if (this.enAyer) return this.ayer ? this.ayer.d : null;
    const x = this.datos.get(this.s.dia)?.d;
    if (x) x.desde = this.s.dia === 0 ? parteDe(Date.now()) : 0;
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
    return this.s.dia === 0 && k < parteDe(Date.now());
  }
  /** Hoy se ve la parte del día en que se está: un riesgo de la noche no tiene que parecer de ahora. */
  private alDia(d: Datos | null) {
    if (this.reloj || (this.elegida && (this.parte === null || !this.pasada(this.parte)))) return;
    const k = parteDe(Date.now());
    this.elegida = false;
    this.parte = this.s.dia === 0 && d?.partes[k] ? k : null;
  }
  /** «ahora, a la tarde (12 a 18 h)». */
  private cuando(d: Datos | null): string {
    const p = this.parte;
    if (p === null) return this.s.dia ? `${nombreDia(this.s.fechas[this.s.dia], this.s.dia).toLowerCase()}, todo el día` : d?.desde ? 'lo que queda de hoy' : 'hoy, todo el día';
    return `${this.s.dia ? `${nombreDia(this.s.fechas[this.s.dia], this.s.dia).toLowerCase()}, ` : p === parteDe(Date.now()) ? 'ahora, ' : 'hoy, '}a la ${PARTES[p].toLowerCase()} (${HORAS[p]} h)`;
  }
  /** Las partes del día que se están mirando, y si las tormentas de ahora entran en ellas. */
  private get horas() {
    return this.parte === null ? quedan(this.s.dia === 0, Date.now()) : [this.parte];
  }
  /** Las tormentas de ahora entran en los colores: en tornados y en potencial, no. */
  private suma(d: Datos | null) {
    return this.que !== 'tornado' && this.que !== 'potencial' && this.conVivo(d);
  }
  private conVivo(d: Datos | null) {
    return !!d?.v && (this.parte === null || d.v.partes.includes(this.parte));
  }

  private async verAyer(b: HTMLButtonElement) {
    b.disabled = true;
    if (this.ayer === null) this.ayer = await fetch('/api/riesgo/ayer').then(async (r) => { if (r.status === 404) return false as const; const x = (await r.json()) as RiesgoAyerResponse; return { hecho: x.hecho, d: leer(x.riesgo), ts: x.severas }; }).catch(() => null);
    b.disabled = false;
    if (!this.ayer) return void (b.textContent = this.ayer === false ? 'Todavía no hay un mapa de ayer guardado' : 'No se pudo cargar. Tocá de nuevo.');
    this.parar();
    this.enAyer = true;
    this.punto = this.ficha = null;
    if (this.que === 'tornado' || this.que === 'potencial') this.que = 'todo';
    this.parte = null;
    this.pintar();
    this.host.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  /** Lo que se había dicho para ayer, tal cual, y las severas que se vieron. */
  private pintarAyer(a: { hecho: string; d: Datos; ts: SeveraVista[] }) {
    const n = a.ts.length, si = acertadas(a.d, a.ts);
    this.poner('sub', `Se ve <b>lo que decía el mapa para ayer</b>, hecho a las ${hora(Date.parse(a.hecho))}. Los círculos son las tormentas severas que se vieron.`);
    this.poner('dias', '<button type="button" class="ini-sg" data-hoy>Volver a hoy</button>');
    this.poner('que', '');
    this.poner('horas', '');
    this.poner('ficha', '');
    this.poner('ley', `<b>Riesgo</b>${colores('todo')}<span><i class="co"></i>Tormentas comunes</span><span><i class="to"></i>Severa vista</span>`);
    this.poner('zonas', `<h3>Cómo nos fue ayer</h3><p class="ini-sub">${n ? `Vimos ${n === 1 ? 'una tormenta severa' : `${n} tormentas severas`}. ${si === n ? (n === 1 ? 'Estaba' : 'Todas estaban') : si ? `${si} ${si === 1 ? 'estaba' : 'estaban'}` : n === 1 ? 'No estaba' : 'Ninguna estaba'} en zonas con riesgo medio o más a esa hora.` : 'No vimos tormentas severas.'}</p>
    <p class="ini-fte">Las tormentas se estiman con satélite y rayos: no son reportes confirmados, y alguna se puede escapar. Este mapa se guarda un día y se borra.</p>`);
    this.mapa();
  }

  private pintar() {
    if (this.enAyer && this.ayer) return this.pintarAyer(this.ayer);
    const d = this.d;
    this.alDia(d);
    this.poner('sub', d ? `Se ve <b>${this.cuando(d)}</b>. Tocá cualquier lugar para ver qué puede pasar ahí.${this.suma(d) ? ` Suma las tormentas de las ${hora(d.v!.hora)}.` : ''}` : this.error ? 'No se pudo cargar el mapa. Se vuelve a intentar solo.' : 'Armando el mapa…');
    this.poner('dias', `<div class="sv-seg" role="group" aria-label="Día">${this.s.fechas.map((f, k) => `<button type="button" data-sd="${k}" aria-pressed="${k === this.s.dia}">${nombreDia(f, k)}</button>`).join('')}</div>`);
    const fila = () => this.host.querySelector<HTMLElement>('.mr-que'), corrido = fila()?.scrollLeft ?? 0;
    this.poner('que', `<div class="mr-que" role="group" aria-label="Qué peligro mirar">${QUE.map(([q, n, i]) => `<button type="button" data-rq="${q}" aria-pressed="${q === this.que}">${i ? iconoSvg(i) : ''}${n}</button>`).join('')}</div>`);
    if (corrido) fila()!.scrollLeft = corrido;
    const b = this.host.querySelector<HTMLElement>('[data-rc="grande"]')!;
    b.setAttribute('aria-label', this.grande ? 'Salir de pantalla completa' : 'Ver en pantalla completa');
    b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${this.grande ? 'M6 6l12 12M18 6 6 18' : 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5'}"/></svg>`;
    this.host.querySelector<HTMLElement>('[data-rc="yo"]')!.hidden = !this.s.lugar;
    const hay = !!d?.partes.some(Boolean);
    this.poner('horas', hay ? `<div class="mr-horas" role="group" aria-label="Hora del día"><button type="button" class="mr-play" data-rp aria-label="${this.reloj ? 'Parar' : 'Ver cómo cambia en el día'}">${this.reloj ? '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>'}</button><button type="button" data-rh="-1" aria-pressed="${this.parte === null}">${this.s.dia === 0 && d!.desde ? '<b>Resto</b>de hoy' : '<b>Todo</b>el día'}</button>${PARTES.map((n, k) => `<button type="button" data-rh="${k}" aria-pressed="${this.parte === k}"${d!.partes[k] && !this.pasada(k) ? '' : ' disabled'}><b>${n}</b>${this.pasada(k) ? 'ya pasó' : this.s.dia === 0 && k === d!.desde ? 'ahora' : `${HORAS[k]} h`}</button>`).join('')}</div>` : '');
    this.poner('ley', `<b>${this.que === 'tornado' ? 'Ambiente' : this.que === 'potencial' ? 'Potencial' : 'Riesgo'}</b>${colores(this.que)}${this.que === 'potencial' ? '' : '<span><i class="co"></i>Tormentas comunes</span>'}${this.anillos(d).length ? '<span><i class="to"></i>Severa ahora</span>' : ''}${this.que === 'tornado' && this.cor && this.conCorredor ? '<span><i class="cor"></i>Corredor</span><span><i class="real"></i>Tornados que ya pasaron</span>' : ''}<button type="button" class="ini-link" data-como>¿Qué quiere decir?</button>`);
    this.poner('ficha', this.fichaHtml(d));
    this.poner('zonas', d ? this.zonasHtml(d) : '');
    this.mapa();
  }

  private zonasHtml(d: Datos): string {
    const zs = resumenZonas(d, this.que, this.parte, zonas, ZONAS), max = 6;
    const fila = (z: (typeof zs)[number]) => `<button type="button" class="sv-t g${z.c}" data-rz="${lonDe(z.k % CAJA.ni)},${latDe(Math.floor(z.k / CAJA.ni))}"><b>${esc(nombreZona(z))}</b><span>${this.que === 'todo' ? `Riesgo ${GRADO_TEXT[z.c].toLowerCase()}: ${dichoZona(z)}` : this.que === 'tornado' ? `Ambiente ${TORNADO_GRADO[z.c].toLowerCase()}` : this.que === 'potencial' ? `Potencial ${GRADO_TEXT[z.c].toLowerCase()} si se forma una tormenta` : `Riesgo ${GRADO_TEXT[z.c].toLowerCase()}`}${z.cuando ? `, más que nada ${z.cuando}` : ''}.</span></button>`;
    const cor = this.que === 'tornado' && this.cor && this.conCorredor ? this.cor.cuandoHtml() : '', hoy = this.s.dia === 0 ? `<button type="button" class="ini-sg" data-pel="${this.que === 'todo' || this.que === 'potencial' ? 'granizo' : this.que === 'lluvia' ? 'intensa' : this.que}">Ver con el satélite</button>` : '';
    const usa = d.modelos.map((m) => m.nombre).filter((m) => (this.que === 'tornado' ? m !== 'ICON' : this.que !== 'potencial' || m === 'ECMWF'));
    const boton = this.que === 'tornado' ? `<button type="button" class="ini-sg mr-cor" data-cor aria-pressed="${this.conCorredor}">${this.conCorredor ? 'Ocultar' : 'Ver'} el corredor de tornados</button>` : '';
    return `${boton}<h3>${this.que === 'todo' ? 'Las zonas más comprometidas' : this.que === 'tornado' ? 'Dónde el ambiente ayuda a los tornados' : this.que === 'potencial' ? 'Dónde hay más potencial' : `Dónde hay más riesgo: ${DICHO[this.que].toLowerCase()}`}</h3>${
      zs.length ? zs.slice(0, max).map(fila).join('') + (zs.length > max ? `<details><summary>Ver ${zs.length - max} más</summary>${zs.slice(max).map(fila).join('')}</details>` : '') : `<p class="ini-sub">${this.que === 'tornado' ? 'Ninguna zona tiene ambiente favorable' : this.que === 'potencial' ? 'Ninguna zona llega a potencial medio' : 'Ninguna zona llega a riesgo medio'}${this.parte === null && this.s.dia ? ' este día' : ' en esas horas'}.${this.masTarde(d)}</p>`
    }<div class="ini-acc">${this.que === 'tornado' ? '' : '<button type="button" class="ini-pri" data-rs>Compartir el mapa</button>'}${hoy}${this.s.dia === 0 ? '<button type="button" class="ini-sg" data-ayer>Cómo nos fue ayer</button>' : ''}</div>${cor}${this.esHtml()}
    <p class="ini-fte">Hecho con ${usa.join(', ')}${this.que !== 'tornado' && (d.g.q0.some((x) => x < 4) || d.g.q3.some((x) => x < 4)) ? `${this.suma(d) ? ',' : ' y'} los mapas de la sinóptica` : ''}${this.suma(d) ? ' y las tormentas de ahora (satélite y rayos)' : ''}. Es una estimación de Nubento, no un aviso oficial: para eso está el SMN.</p>`;
  }

  /** Qué es lo que se está mirando y qué dice cada color, plegado para no tapar las zonas. */
  private esHtml(): string {
    const tor = this.que === 'tornado', fila = (i: string, n: string, t: string, c = '') => `<li${c}>${i}<span><b>${n}</b>${t}</span></li>`;
    const color = (c: number, n: string, t: string) => fila('<i></i>', n, t, ` class="${c ? `g${c}` : 'co'}"`), dice = COLOR[tor ? 'tornado' : this.que === 'potencial' ? 'potencial' : 'todo'];
    return `<details class="mr-que-es"${this.abierto ? ' open' : ''}><summary>Qué es cada cosa</summary><ul class="mr-es">${QUE.filter(([q]) => (this.que === 'todo' ? q !== 'todo' && q !== 'tornado' && q !== 'potencial' : q === this.que)).map(([q, n, i]) => fila(iconoSvg(i!), n, ES[q as keyof typeof ES])).join('')}${
      GRADOS.map((g) => color(g, nivel(this.que)[g], dice[g - 1])).join('')
    }${this.que === 'potencial' ? '' : color(0, 'Tormentas comunes', 'Puede haber tormenta, sin nada severo.')}</ul></details>`;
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
      if (this.enAyer) return;
      this.parar();
      const ks = this.corPuesto ? this.fondo!.realesEn(e.point) : [];
      this.real = ks.length ? ks : null;
      if (ks.length) { this.punto = this.ficha = null; return this.pintar(); }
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
    const k = `${d.fecha}|${que}|${parte}|${d.desde}|${d.v?.hora ?? ''}`;
    return this.hechas.get(k) ?? (this.hechas.set(k, manchas(d, que, parte)), this.hechas.get(k)!);
  }
  private mapa() {
    const f = this.armar(), d = this.d;
    this.host.querySelector('.mr-map')!.setAttribute('aria-label', d ? `${DICHO[this.que]}, ${this.enAyer ? 'ayer' : nombreDia(d.fecha, this.s.dia).toLowerCase()}. Las zonas están en la lista de abajo.` : 'Mapa cargando');
    if (!f) return;
    f.poner(d ? this.de(d, this.que, this.parte) : NADA);
    const cor = this.que === 'tornado' && this.conCorredor && !this.enAyer && !!this.cor;
    if (cor !== this.corPuesto) f.corredor(cor ? { zona: this.cor!.ZONA, reales: this.cor!.REALES } : null);
    this.corPuesto = cor;
    const { lugar: l } = this.s, ts = this.anillos(d);
    const ms: Marca[] = [...ts.map((t) => ({ q: 'to' as const, lon: t.lon, lat: t.lat })), ...(l ? [{ q: 'yo' as const, lon: l.lon, lat: l.lat }] : []), ...(this.punto ? [{ q: 'punto' as const, ...this.punto }] : [])];
    const k = JSON.stringify(ms);
    if (k !== this.marcado) f.marcas(ms);
    this.marcado = k;
  }

  /** Las tormentas severas que hay: solo en las horas de ahora. */
  private anillos(d: Datos | null): { lon: number; lat: number }[] {
    if (this.enAyer && this.ayer) return this.ayer.ts;
    return this.s.dia === 0 && (this.parte === null || this.parte === parteDe(Date.now()) || this.conVivo(d)) ? this.s.severas : [];
  }
  /** Ahora está tranquilo, pero más tarde no: se dice, así no se pasa por alto. */
  private masTarde(d: Datos): string {
    if (this.s.dia || this.parte === null || this.parte !== d.desde || this.que === 'potencial' || this.que === 'tornado') return '';
    const k = [0, 1, 2, 3].find((h) => h > this.parte! && d.partes[h] && resumenZonas(d, this.que, h, zonas, ZONAS).length);
    return k === undefined ? '' : ` Más tarde sí: mirá «${PARTES[k]}».`;
  }

  private parar() {
    // Si se frena a mitad, queda en la hora que se estaba viendo.
    if (this.reloj) this.elegida = true;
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
        this.elegida = false;
      } else this.parte = ks[i % ks.length];
      this.pintar();
    }, 1500);
    this.pintar();
  }

  private potHtml(p: Potencial | null): string {
    if (!p) return '';
    const a = p.a.slice(0, 2).map((x) => AYUDA_TEXT[x]).join(' y ');
    return `<li class="g${p.r}">${iconoSvg('potencial')}<span><b>Potencial de la zona</b>${p.c ? `Energía ${CHANCE_TEXT[p.e].toLowerCase()} y viento en altura ${['flojo', 'moderado', 'fuerte', 'muy fuerte'][p.v]}${a ? `; ${a}` : ''}` : 'El aire no alcanza para una tormenta fuerte'}</span><em>${GRADO_TEXT[p.r]}</em></li>`;
  }
  /** Lo que ven ahora el satélite y los rayos alrededor de un lugar. */
  private cercaHtml(c: CercaResponse | null): string {
    if (!c?.hora) return '';
    const t = c.t;
    if (!t) return `<p class="mr-ya">Ahora no hay tormentas a menos de ${CERCA_KM} km.</p>`;
    const va = t.eta === null ? (t.mov && t.mov.kmh >= 10 ? `Va hacia el ${rumbo(t.mov.heading)}, no viene hacia acá.` : 'Casi no se mueve o todavía no se sabe adónde va.') : t.eta ? `Llegaría cerca de las ${hora(Date.parse(c.hora) + t.eta * 60_000)}, si sigue igual.` : '';
    return `<p class="mr-ya p${t.clase}"><b>Ahora: ${CLASE_TEXT[t.clase].toLowerCase()} ${t.km ? `a ${t.km} km al ${rumbo(t.hacia)}` : 'ahí mismo'}.</b> ${va}</p>`;
  }
  /** Lo del lugar tocado en las horas que se miran; sin tocar nada, un renglón con lo de la zona de la persona. */
  private fichaHtml(d: Datos | null): string {
    const x = this.ficha;
    if (this.real && this.corPuesto) return this.cor!.fichaReal(this.real);
    if (typeof x === 'string') return `<div class="mr-f"><p>${x}</p></div>`;
    const f = this.s.fechas[this.s.dia], de = (m: ModelsPointResponse) => m.models.flatMap((q) => q.days.filter((y) => y.date === f)), ks = this.horas, cuando = this.cuando(d);
    if (!x) {
      const l = this.s.lugar, m = this.s.modelos, ds = m ? de(m) : [];
      if (!l || !ds.length || !d) return '';
      const v = this.conVivo(d) ? this.s.vivo : null, rs = riesgosDe(ds, false, v, peligrosEn(ds, m!.pot?.[f], ks)), top = Math.max(...rs.map((r) => r.r)) as Grado, p = potencialDe(m!.pot?.[f], ks);
      const que = top >= 3 ? `riesgo ${GRADO_TEXT[top].toLowerCase()} de ${rs.filter((r) => r.r === top).map((r) => r.corto.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' y $1')}` : top ? 'poco riesgo de algo severo' : 'nada severo a la vista';
      return `<button type="button" class="mr-tu g${top}" data-rz="${l.lon},${l.lat}"><b>En tu zona: ${que}</b><span>${cuando[0].toUpperCase()}${cuando.slice(1)}.${p ? ` Potencial ${GRADO_TEXT[p.r].toLowerCase()} si se forma una tormenta.` : ''}</span></button>`;
    }
    const ds = de(x.m);
    if (x.f !== f || !ds.length) return '<div class="mr-f"><p>Ahí no hay datos de los modelos.</p></div>';
    const k = casilla(x.lon, x.lat), g = this.conVivo(d) && k >= 0 ? d!.v!.g : null;
    const vivo = g && g.tormenta[k] ? { granizo: { c: g.granizo[k] as Chance, tam: g.tam[k] as Tamano }, rafagas: { c: g.rafagas[k] as Chance }, supercelda: { c: g.supercelda[k] as Chance }, lluvia: g.lluvia[k] as Chance, r: { granizo: g.rgranizo[k], rafagas: g.rrafagas[k], supercelda: g.rsupercelda[k], lluvia: g.rlluvia[k] } as RiesgoAhora['r'] } : null;
    const pot = x.m.pot?.[f], ps = partesDe(ds), top = Math.max(0, ...ks.map((h) => ps[h]?.c ?? 0)), hs = top && ks.length > 1 ? ks.flatMap((h) => (ps[h]?.c === top ? [PARTES[h].toLowerCase()] : [])) : [];
    return `<div class="mr-f"><button type="button" class="mr-x" data-rx aria-label="Cerrar">×</button><b>${esc(x.nombre || 'Mar o fuera de la zona')}</b><p>${cuando[0].toUpperCase()}${cuando.slice(1)}${hs.length && hs.length < ks.length ? `, con más chance de tormenta a la ${hs.join(' y la ')}` : ''}</p>${this.s.dia === 0 ? this.cercaHtml(x.cerca) : ''}<ul>${riesgosDe(ds, this.que === 'tornado', vivo, peligrosEn(ds, pot, ks))
      .map((r) => `<li class="g${r.r}">${iconoSvg(r.ico)}<span><b>${r.nombre}</b>${r.texto}</span><em>${r.pal}</em></li>`)
      .join('')}${this.potHtml(potencialDe(pot, ks))}</ul>${x.nombre ? `<button type="button" class="ini-link" data-rm="${x.lon}|${x.lat}|${esc(x.nombre)}">Ver todo el tiempo de este lugar</button>` : ''}</div>`;
  }

  private async tocar(p: { lon: number; lat: number }, s = this.s) {
    this.punto = p;
    const dia = s.dia, f = s.fechas[dia], lon = Math.round(p.lon * 100) / 100, lat = Math.round(p.lat * 100) / 100;
    this.ficha = 'Mirando ese lugar…';
    this.pintar();
    let ficha: Lugar | string = 'No se pudo ver ese lugar. Probá de nuevo.';
    try {
      const [m, l, cerca] = await Promise.all([
        fetch(`/api/modelos/punto?lon=${lon}&lat=${lat}`).then((r) => r.json() as Promise<ModelsPointResponse>),
        fetch(`/api/lugar?lat=${lat}&lon=${lon}`).then((r) => r.json() as Promise<{ lugar: { nombre: string; provincia: string } | null }>).catch(() => ({ lugar: null })),
        dia === 0 ? fetch(`/api/riesgo/cerca?lon=${lon}&lat=${lat}`).then((r) => (r.ok ? (r.json() as Promise<CercaResponse>) : null)).catch(() => null) : null,
      ]);
      const k = casilla(lon, lat), z = k < 0 ? 0 : zonas[k];
      const nombre = l.lugar ? (l.lugar.nombre === l.lugar.provincia || l.lugar.provincia === 'Ciudad Autónoma de Buenos Aires' ? l.lugar.nombre : `${l.lugar.nombre}, ${l.lugar.provincia}`) : z ? ZONAS[z - 1] : '';
      ficha = { dia, f, lon, lat, nombre, m, cerca };
    } catch { /* queda el mensaje */ }
    // Mientras tanto pudo tocar otro lugar u otro día.
    if (this.punto !== p || this.s.dia !== dia) return;
    this.ficha = ficha;
    this.pintar();
  }

  private click(e: Event) {
    const t = e.target as HTMLElement, de = (a: string) => t.closest<HTMLElement>(`[data-${a}]`)?.dataset[a];
    const c = de('rc');
    if (c === 'grande') return this.agrandar(!this.grande);
    if (c === 'yo' && this.s.lugar) return void this.fondo?.map.easeTo({ center: [this.s.lugar.lon, this.s.lugar.lat], zoom: 5.6, duration: sinAnim() ? 0 : 500 });
    if (c) return void this.fondo?.map.easeTo({ zoom: this.fondo.map.getZoom() + (c === 'mas' ? 1 : -1), duration: sinAnim() ? 0 : 280 });
    if (de('ayer') !== undefined) return void this.verAyer(t.closest('button')!);
    if (de('hoy') !== undefined) { this.enAyer = false; return this.pintar(); }
    const q = de('rq') as Que | undefined, h = de('rh'), z = de('rz'), m = de('rm');
    if (q) {
      this.que = q;
      this.real = null;
      this.c.elige(q);
    }
    else if (h !== undefined) { this.parar(); this.parte = h === '-1' ? null : Number(h); this.elegida = this.s.dia > 0 || this.parte !== parteDe(Date.now()); }
    else if (de('rp') !== undefined) return this.play();
    else if (de('rx') !== undefined) this.punto = this.ficha = this.real = null;
    else if (de('cor') !== undefined) {
      this.conCorredor = !this.conCorredor;
      this.real = null;
      if (this.conCorredor && !this.cor) void import('./corredor.ts').then((m) => { this.cor = m; this.pintar(); }).catch(() => { this.conCorredor = false; this.pintar(); });
    }
    else if (z) {
      const [lon, lat] = z.split(',').map(Number);
      this.real = null;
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
      const cv = document.createElement('canvas'), g = cv.getContext('2d')!, W = 1080, H = 1350, alto = 990;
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
      txt(`${dia[0].toUpperCase()}${dia.slice(1)}${this.parte === null ? (d.desde ? ', lo que queda del día' : '') : `, ${PARTES[this.parte].toLowerCase()} (${HORAS[this.parte]} h)`}`, 168, 130, 32, 600, '#b9c6ea', W - 200);
      let x = 40, y = 1186;
      for (const [n, c] of [...GRADOS.map((c) => [nivel(this.que)[c], c] as const), ...(this.que === 'potencial' ? [] : [['Comunes', 0]])] as [string, number][]) {
        if (c === 2) x = 40, (y = 1232);
        g.fillStyle = COL[c];
        g.beginPath();
        g.roundRect(x, y, 28, 28, 8);
        g.fill();
        x += 40 + txt(n, x + 40, y + 24, 29) + 34;
      }
      txt('nubento.online', 40, 1312, 38, 800);
      g.textAlign = 'right';
      txt(`Estimación con ${d.modelos.map((m) => m.nombre).join(', ')}${this.conVivo(d) ? ' y satélite' : ''}.`, W - 40, 1290, 24, 600, '#b9c6ea');
      txt('No oficial: seguí siempre al SMN. Mapa © OpenStreetMap', W - 40, 1322, 24, 600, '#b9c6ea');
      const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png'));
      if (blob) await deliver(blob, `nubento-riesgo-${d.fecha}.png`);
    } finally {
      b.disabled = false;
    }
  }
}
