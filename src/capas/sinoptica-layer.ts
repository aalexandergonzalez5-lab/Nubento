/**
 * Carta sinóptica sobre el satélite (shared/sinoptica.ts): frentes con sus símbolos, centros de alta y baja, isobaras y
 * corriente en chorro de la hora que se mira. Las cartas llegan hasta 48 h adelante: ahí ya no hay satélite, es pronóstico.
 */
import type { ExpressionSpecification, GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import { cartaDe, ENCIMA_KM, enTuZona, FRENTE_COLOR, FRENTE_TEXT, HORA_MS, type CartaHora, type CartaLineas, type SinopticaResponse, type TipoFrente } from '../../shared/sinoptica.ts';
import { CAMPOS, colorCampo, esViento, type CampoId } from '../../shared/campos.ts';
import { CamposLayer, rumbo } from './campos-layer.ts';
import { esc } from '../ui/panel.ts';

const SRC = 'nb-sin', REFRESH_MS = 10 * 60_000;
const CHORRO = ['#a78bfa', '#c084fc', '#f0abfc'];
const FUENTE = ['Noto Sans Bold'];
export interface QueSinoptica {
  frentes: boolean;
  isobaras: boolean;
  chorro: boolean;
  /** Un mapa por nivel (viento, energía…) debajo de las líneas. */
  campo: CampoId | null;
  /** Hay nubes puestas: el color del campo las deja ver. */
  nubes?: boolean;
}

/** El símbolo del frente, apoyado en la línea (la mitad de arriba queda a la izquierda del recorrido). */
export function simbolo(k: TipoFrente): ImageData {
  const s = 56, c = document.createElement('canvas');
  c.width = k === 'quieto' ? s * 2 : s;
  c.height = s;
  const g = c.getContext('2d')!, m = s / 2;
  g.strokeStyle = 'rgba(15,23,42,.75)';
  g.lineWidth = 3;
  const tri = (x: number) => (g.moveTo(x - 15, m), g.lineTo(x, m - 22), g.lineTo(x + 15, m), g.closePath());
  const una = (color: string, f: () => void) => {
    g.beginPath();
    f();
    g.fillStyle = color;
    g.stroke();
    g.fill();
  };
  if (k !== 'caliente') una(k === 'frio' ? FRENTE_COLOR.frio : FRENTE_COLOR.quieto, () => tri(m));
  if (k === 'caliente') una(FRENTE_COLOR.caliente, () => g.arc(m, m, 15, Math.PI, 0));
  if (k === 'quieto') una(FRENTE_COLOR.quieto, () => g.arc(m + s, m, 15, 0, Math.PI));
  return g.getImageData(0, 0, c.width, s);
}

export class SinopticaLayer {
  private map: MlMap;
  private onUpdate: () => void;
  private que: QueSinoptica = { frentes: false, isobaras: false, chorro: false, campo: null };
  private t: number | null = null;
  private data: SinopticaResponse | null = null;
  private lineas = new Map<string, CartaLineas | null>();
  private pidiendo = new Set<string>();
  private dibujado = '';
  private pedidoEn = 0;
  error: string | null = null;
  readonly campos: CamposLayer;

  constructor(map: MlMap, onUpdate: () => void) {
    this.map = map;
    this.onUpdate = onUpdate;
    this.campos = new CamposLayer(map, () => this.run, onUpdate);
    setInterval(() => {
      if (this.prendida && !document.hidden) void this.traer();
    }, REFRESH_MS);
  }
  private get prendida() {
    return this.que.frentes || this.que.isobaras || this.que.chorro || !!this.que.campo;
  }

  attach(beforeId: string | undefined) {
    const m = this.map;
    this.dibujado = '';
    for (const k of ['frio', 'caliente', 'quieto'] as const) if (!m.hasImage(`nb-fr-${k}`)) m.addImage(`nb-fr-${k}`, simbolo(k), { pixelRatio: 2 });
    if (m.getSource(SRC)) return;
    m.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: 'Frentes y presión: Nubento con datos del ECMWF (CC BY 4.0) y boletines del SMN y la Marina de Brasil' });
    const de = (k: string): ExpressionSpecification => ['==', ['get', 'q'], k];
    const osc = document.documentElement.dataset.theme !== 'claro', tinta = osc ? '#f1f5f9' : '#0f172a', halo = osc ? '#0f172a' : '#ffffff';
    m.addLayer({ id: 'nb-sin-chorro', type: 'fill', source: SRC, filter: de('chorro'), paint: { 'fill-color': ['get', 'c'], 'fill-opacity': 0.24, 'fill-outline-color': ['get', 'c'] } }, beforeId);
    m.addLayer({ id: 'nb-sin-iso0', type: 'line', source: SRC, filter: de('iso'), paint: { 'line-color': halo, 'line-width': 2.8, 'line-opacity': 0.35 } }, beforeId);
    m.addLayer({ id: 'nb-sin-iso', type: 'line', source: SRC, filter: de('iso'), paint: { 'line-color': tinta, 'line-width': ['case', ['==', ['%', ['get', 'p'], 20], 0], 1.8, 1], 'line-opacity': 0.75 } }, beforeId);
    m.addLayer({ id: 'nb-sin-isot', type: 'symbol', source: SRC, filter: de('iso'), layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['to-string', ['get', 'p']], 'text-font': FUENTE, 'text-size': 11 }, paint: { 'text-color': tinta, 'text-halo-color': halo, 'text-halo-width': 1.6 } });
    m.addLayer({ id: 'nb-sin-fr0', type: 'line', source: SRC, filter: de('fr'), layout: { 'line-join': 'round' }, paint: { 'line-color': 'rgba(15,23,42,.75)', 'line-width': 6 } });
    m.addLayer({ id: 'nb-sin-fr', type: 'line', source: SRC, filter: de('fr'), layout: { 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': 3.2 } });
    m.addLayer({ id: 'nb-sin-frs', type: 'symbol', source: SRC, filter: de('fr'), layout: { 'symbol-placement': 'line', 'symbol-spacing': 28, 'icon-image': ['concat', 'nb-fr-', ['get', 'k']], 'icon-rotation-alignment': 'map', 'icon-keep-upright': false, 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.7, 6, 1.05] } });
    m.addLayer({
      id: 'nb-sin-centros', type: 'symbol', source: SRC, filter: de('ce'),
      layout: { 'text-field': ['format', ['get', 'k'], { 'font-scale': 1 }, '\n', {}, ['to-string', ['get', 'p']], { 'font-scale': 0.44 }], 'text-font': FUENTE, 'text-size': 28, 'text-line-height': 0.9, 'text-allow-overlap': true, 'text-ignore-placement': true },
      paint: { 'text-color': ['get', 'c'], 'text-halo-color': halo, 'text-halo-width': 2 },
    });
    this.pintar();
    this.campos.attach(beforeId);
  }

  /** `t`: la hora que se mira (null: ahora). */
  show(que: QueSinoptica, t: number | null) {
    this.que = que;
    this.t = t;
    if (this.prendida && Date.now() - this.pedidoEn > REFRESH_MS) void this.traer();
    this.pintar();
    this.campos.show(que.campo, t, !!que.nubes);
  }

  /** Las horas de pronóstico para la barra de tiempo: cada 3 h desde ahora. */
  futuras(): number[] {
    if (!this.prendida) return [];
    const now = Date.now();
    return (this.data?.horas ?? []).map((h) => h.t).filter((t) => t > now + HORA_MS && t % (3 * HORA_MS) === 0);
  }

  /** Para animar: las líneas de las horas que vienen, antes de llegar. */
  precargar(ts: number[]) {
    this.campos.precargar(ts);
    if (this.que.isobaras || this.que.chorro) for (const t of ts) void this.pedirLineas(t);
  }
  /** ¿Está bajado todo lo de esa hora? */
  listo(t: number | null): boolean {
    if (!this.campos.listo(t)) return false;
    if (!this.que.isobaras && !this.que.chorro) return true;
    const h = this.carta(t);
    return !h || this.lineas.has(this.clave(h.t));
  }

  carta(t = this.t): CartaHora | null {
    return this.data ? cartaDe(this.data.horas, t ?? Date.now()) : null;
  }
  get horas() {
    return this.data?.horas ?? [];
  }
  get guia() {
    return this.data?.guia ?? [];
  }
  get run() {
    return this.data?.run ?? null;
  }

  private async traer() {
    this.pedidoEn = Date.now();
    try {
      const r = await fetch('/api/sinoptica');
      if (!r.ok) throw new Error(r.status === 503 ? 'La carta se está armando: probá en unos minutos' : 'La carta no está disponible por ahora');
      this.data = (await r.json()) as SinopticaResponse;
      this.error = null;
    } catch (e) {
      this.error = e instanceof TypeError ? 'No se pudo bajar la carta' : (e as Error).message;
      // Antes de la próxima vuelta: en un minuto.
      this.pedidoEn = Date.now() - REFRESH_MS + 60_000;
    }
    this.dibujado = '';
    this.pintar();
    this.campos.show(this.que.campo, this.t, !!this.que.nubes);
    this.onUpdate();
  }

  private clave = (t: number) => `${this.data?.run}|${t}`;
  private async pedirLineas(t: number) {
    const h = this.carta(t), k = h && this.clave(h.t);
    if (!k || this.lineas.has(k) || this.pidiendo.has(k)) return;
    this.pidiendo.add(k);
    try {
      const r = await fetch(`/api/sinoptica/lineas?t=${h.t}&r=${encodeURIComponent(this.data!.run)}`);
      if (r.ok || r.status === 404) this.lineas.set(k, r.ok ? ((await r.json()) as CartaLineas) : null);
      while (this.lineas.size > 90) this.lineas.delete(this.lineas.keys().next().value!);
      this.pintar();
    } catch {
      /* mala señal: se vuelve a pedir al pasar de nuevo por esa hora */
    } finally {
      this.pidiendo.delete(k);
    }
  }

  private pintar() {
    const s = this.map.getSource(SRC) as GeoJSONSource | undefined;
    if (!s) return;
    const h = this.prendida ? this.carta() : null, q = this.que, k = h ? this.clave(h.t) : '', l = h ? this.lineas.get(k) : null;
    if (h && l === undefined && (q.isobaras || q.chorro)) {
      void this.pedirLineas(h.t);
      // Mientras llegan quedan las de antes: prender y apagar marea.
      if (this.dibujado && this.map.getSource(SRC)) return;
    }
    const id = `${k}|${q.frentes}${q.isobaras}${q.chorro}|${!!l}`;
    if (id === this.dibujado) return;
    this.dibujado = h ? id : '';
    const fs: unknown[] = [];
    const f = (type: string, coordinates: unknown, properties: object) => fs.push({ type: 'Feature', properties, geometry: { type, coordinates } });
    if (q.chorro) for (const z of l?.chorro ?? []) f('Polygon', z.p, { q: 'chorro', c: CHORRO[z.n] });
    if (q.isobaras) for (const z of l?.isobaras ?? []) f('LineString', z.p, { q: 'iso', p: z.hPa });
    if (q.frentes) {
      // El frente cálido avanza hacia el aire frío: el recorrido se da vuelta para que el símbolo salga para ese lado.
      for (const z of h?.frentes ?? []) f('LineString', z.k === 'caliente' ? [...z.p].reverse() : z.p, { q: 'fr', k: z.k, c: FRENTE_COLOR[z.k] });
      for (const z of h?.centros ?? []) f('Point', [z.lon, z.lat], { q: 'ce', k: z.k, p: z.hPa, c: z.k === 'A' ? '#60a5fa' : '#f87171' });
    }
    s.setData({ type: 'FeatureCollection', features: fs } as never);
  }
}

const RUMBOS = ['al norte', 'al noreste', 'al este', 'al sudeste', 'al sur', 'al sudoeste', 'al oeste', 'al noroeste'];
const DIA_HORA = new Intl.DateTimeFormat('es-AR', { weekday: 'long', hour: '2-digit', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' });
const FECHA = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' });
/** «hoy a las 15», «mañana a las 3», «el viernes a las 0». */
export const cuandoCarta = (t: number, now = Date.now()) => {
  const p = DIA_HORA.formatToParts(t), v = (k: string) => p.find((x) => x.type === k)!.value;
  const d = FECHA.format(t), dia = d === FECHA.format(now) ? 'hoy' : d === FECHA.format(now + 86_400_000) ? 'mañana' : `el ${v('weekday')}`;
  return `${dia} ${Number(v('hour')) === 1 ? 'a la 1' : `a las ${Number(v('hour'))}`}`;
};

const HORA = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' });
const cuandoGuia = (t: number) => `${FECHA.format(t)}, ${HORA.format(t)}`;

/** Qué pasa con los frentes en un lugar, en una o dos frases. */
export function textoZona(horas: CartaHora[], t: number, p: { lon: number; lat: number }): string {
  const z = enTuZona(horas, t, p.lon, p.lat), c = z.cerca;
  if (!c) return 'No hay ningún frente marcado a esta hora.';
  const n = FRENTE_TEXT[c.k].toLowerCase();
  const marco = c.de ? ` (lo marcó ${c.de === 'SMN' ? 'el SMN' : 'la Marina de Brasil'})` : '';
  const donde = c.km <= ENCIMA_KM ? `Tenés un ${n}${marco} casi encima.` : c.km > 1500 ? 'No hay frentes cerca de tu zona.' : `El más cercano es un ${n}${marco}, a unos ${Math.round(c.km / 50) * 50} km ${RUMBOS[Math.round(c.rumbo / 45) % 8]}.`;
  const pasa = z.pasa ? ` Pasaría un ${FRENTE_TEXT[z.pasa.k].toLowerCase()} ${cuandoCarta(z.pasa.t)}, más o menos.` : c.km > ENCIMA_KM ? ' No se ve que pase uno por tu zona en lo que llega la carta.' : '';
  const f = horas.find((h) => h.t === cartaDe(horas, t)?.t)?.frentes.filter((x) => x.nubes !== undefined && x.k === c.k) ?? [];
  const nb = c.km <= 1500 && f.length === 1 ? f[0].nubes! : null;
  return donde + pasa + (nb === null ? '' : nb >= 0.7 ? ' El satélite le ve nubes frías en casi todo el largo.' : nb >= 0.3 ? ' El satélite le ve nubes frías en una parte.' : ' El satélite casi no le ve nubes frías.');
}

const marca = (k: TipoFrente) =>
  `<span><svg width="34" height="16" viewBox="0 0 34 16" aria-hidden="true"><path d="M1 10h32" stroke="${FRENTE_COLOR[k]}" stroke-width="2.4"/>${k === 'caliente' ? `<path d="M6 10a5 5 0 0 1 10 0zM19 10a5 5 0 0 1 10 0z" fill="${FRENTE_COLOR[k]}"/>` : k === 'frio' ? `<path d="M6 10l5-8 5 8zM19 10l5-8 5 8z" fill="${FRENTE_COLOR[k]}"/>` : `<path d="M6 10l5-8 5 8zM19 10a5 5 0 0 0 10 0z" fill="${FRENTE_COLOR[k]}"/>`}</svg>${{ frio: 'frío', caliente: 'cálido', quieto: 'estacionario' }[k]}</span>`;

/** La escala del mapa por nivel, qué hay en el lugar elegido y de dónde sale. */
function campoHtml(l: SinopticaLayer, c: CampoId, t: number, futuro: boolean, lugar: { lon: number; lat: number } | null): string {
  const i = CAMPOS[c], lo = i.escala[0][0], hi = i.escala[i.escala.length - 1][0], pos = (v: number) => (((v - lo) / (hi - lo)) * 100).toFixed(1);
  const grad = i.escala.map(([v]) => `rgba(${colorCampo(i.escala, v).map((x, k) => (k === 3 ? (x / 255).toFixed(2) : x)).join(',')}) ${pos(v)}%`).join(',');
  const z = lugar && l.campos.leer(lugar.lon, lugar.lat), m = l.campos.medidos;
  const medido = z?.medido ? ` El satélite midió ${z.medido.kmh} km/h del ${rumbo(z.medido.dir)} a ${z.medido.km < 10 ? 'menos de 10' : z.medido.km} km.` : '';
  return `<div class="rl-title"><span class="rl-t">${i.nombre} · ${i.unidad} <span class="muted">(${futuro ? 'pronóstico' : 'ECMWF'})</span></span></div>
    <div class="rl-bar" style="background:linear-gradient(90deg,${grad})"></div><div class="rl-ticks">${i.marcas.map((v) => `<span style="left:${pos(v)}%">${v}</span>`).join('')}</div>
    ${l.campos.error ? '<p class="rl-zona">No se pudo bajar este mapa. Probá de nuevo en un rato.</p>' : z ? `<p class="rl-zona">En tu zona: <b>${esc(z.texto)}</b>.${medido}</p>` : ''}
    ${esViento(c) ? `<div class="rl-types rl-clave">${m?.v.length ? `<span><i style="background:#facc15"></i>medido por satélite, ${HORA.format(m.t)}</span>` : ''}<span><i style="background:#94a3b8"></i>modelo</span></div>` : ''}`;
}

/** Referencias de la carta. `t`: hora que se mira; `futuro`: ya no hay satélite. */
export function sinopticaLegendHtml(l: SinopticaLayer, que: QueSinoptica, t: number, futuro: boolean, lugar: { lon: number; lat: number } | null): string {
  const lineas = que.frentes || que.isobaras || que.chorro, cab = !lineas ? '' : `<div class="rl-title${que.campo ? ' rl-fr' : ''}"><span class="rl-t">Sinóptica <span class="muted">(${futuro ? 'pronóstico' : 'análisis automático'}, no oficial)</span></span></div>`;
  if (!l.horas.length) return `<div class="rl-sat rl-sin">${cab}<div class="rl-words rl-static">${esc(l.error ?? 'Cargando la carta…')}</div></div>`;
  const run = l.run ? `${new Date(l.run).getUTCDate()}/${new Date(l.run).getUTCMonth() + 1} ${l.run.slice(11, 13)} UTC` : '';
  const guia = l.guia.map((g) => `${g.de === 'SMN' ? 'del SMN' : 'de la Marina de Brasil'} (${cuandoGuia(g.t)})`).join(' y ');
  const c = que.campo;
  return `<div class="rl-sat rl-sin">${c ? campoHtml(l, c, t, futuro, lugar) : ''}${cab}
    ${que.frentes ? `<div class="rl-types rl-clave">${marca('frio')}${marca('caliente')}${marca('quieto')}<span><b style="color:#60a5fa">A</b> alta</span><span><b style="color:#f87171">B</b> baja</span></div>` : ''}
    ${que.chorro ? `<div class="rl-types rl-clave">${['144', '198', '252'].map((v, i) => `<span><i style="background:${CHORRO[i]}"></i>${v}+</span>`).join('')}<span>km/h a 10 km de altura</span></div>` : ''}
    ${que.frentes && lugar ? `<p class="rl-zona${c ? ' rl-fr' : ''}">${textoZona(l.horas, t, lugar)}</p>` : ''}
    <details class="rl-que"><summary>Qué es cada cosa</summary><div class="rl-words rl-static">
      ${c ? `<p><b>${CAMPOS[c].nombre}:</b> ${CAMPOS[c].que} Tocá el mapa para ver el valor en cualquier lugar.</p>${CAMPOS[c].hPa ? '<p><b>Flechas amarillas:</b> viento medido. NOAA sigue nubes y humedad en tres imágenes seguidas del GOES-19 y publica a cuánto se movían, una vez por hora. Donde no hay nada que seguir, o en las horas por venir, van las del modelo. El color de fondo es siempre del modelo.</p>' : ''}` : ''}${lineas ? `
      <p><b>Frente frío:</b> aire más frío que empuja al cálido. Suele traer tormentas y después refresca.</p>
      <p><b>Frente cálido:</b> aire más cálido y húmedo que avanza. Suele traer nubes y lluvia, y a veces tormentas.</p>
      <p><b>Frente estacionario:</b> los dos aires se tocan y ninguno gana. Puede dejar lluvia muchas horas en el mismo lugar.</p>
      <p><b>A y B:</b> centros de alta y baja presión. La alta suele dar buen tiempo; cerca de la baja hay más nubes, viento y lluvia.</p>
      <p><b>Isobaras:</b> líneas de igual presión (hPa). Cuanto más juntas, más viento.</p>
      <p><b>Chorro:</b> el viento más fuerte de la altura. Ayuda a que las tormentas crezcan y se organicen.</p>` : ''}
      <p>El satélite muestra las nubes, pero no la presión ni las masas de aire: eso sale del modelo europeo (ECMWF, corrida ${run}). ${!lineas ? '' : (guia ? `Parte de los frentes sale del análisis ${guia}: el modelo los va moviendo desde ahí. Los demás los marca` : 'Los frentes los marca') + ' un cálculo de Nubento, no una persona: puede faltar alguno o quedar corrido unos 100 km o más.'} Para decidir, mirá los avisos del servicio meteorológico.</p></div></details></div>`;
}
