/** Referencias del mapa: la escala de la lluvia (la misma paleta con la que se pinta) y las de cada capa prendida. */
import { numero } from '../../shared/formato.ts';
import type { DsiInfo } from '../../shared/inestabilidad.ts';
import { infoBtn, infoText } from '../ui/info.ts';
import { esc } from '../ui/panel.ts';
import { capeLegendHtml } from './cape-layer.ts';
import { longFlashLegendHtml, type LongFlashLayer } from './largos-layer.ts';
import { hhmm, spaced } from './logic.ts';
import type { Opciones } from './options.ts';
import { TIPO_CORTO, type TipoPintado } from '../../shared/tipo-precip.ts';
import { NUBENTO_PALETTES, PALETA_TIPO, colorAt, type Palette } from './paletas.ts';
import { LIMITES, logPos, PRODUCTOS } from './productos.ts';
import { ageClassesFor, boltSvg, DENS_CLASSES, fmt, type LightningStats } from './rayos.ts';
import { satLegendHtml, type SatStyle } from './satelite-layer.ts';
import { otLegendHtml, type SatTopsLayer } from './topes-sat-layer.ts';
import { peligroLegendHtml } from './peligro-layer.ts';
import { satStormsKeyHtml, satStormsLegendHtml, type SatStormsLayer } from './tormentas-sat-layer.ts';

/** Lo que está prendido (null: capa apagada). */
export interface Referencias {
  opts: Opciones;
  pal: Palette;
  /** Lo que cae y no es lluvia, en lo que se ve del mapa. */
  tipos?: TipoPintado[];
  rayos: LightningStats | null;
  /** Nubes: hora de la imagen y si es la foto visible. */
  sat: { when: string; vis: boolean; style: SatStyle; pal: Palette } | null;
  ot: { r: ReturnType<SatTopsLayer['current']>; when: string } | null;
  largos: LongFlashLayer | null;
  tsat: SatStormsLayer | null;
  /** Los modelos (fondo de «Severo») no se pudieron cargar. */
  /** Hacia dónde van: de qué imagen es y cuántas hay en pantalla. */
  camino: { time: number | null; count: number; error: string | null } | null;
  /** La carta sinóptica, ya armada ('': apagada). */
  sinoptica: string;
  cape: { info: DsiInfo | null; when: string; error: string | null } | null;
}

export class Leyenda {
  private el = document.createElement('div');
  /** El resto de las referencias, desplegado. */
  private mas = false;

  constructor(host: HTMLElement) {
    this.el.className = 'rlegend';
    this.el.hidden = true;
    host.append(this.el);
    this.el.addEventListener('toggle', (e) => (e.target as Element).classList.contains('rl-mas') && (this.mas = (e.target as HTMLDetailsElement).open), true);
  }

  private puesta = '';
  update(r: Referencias) {
    const { opts: o } = r;
    const queAbierta = Boolean(this.el.querySelector<HTMLDetailsElement>('.rl-sin .rl-que')?.open);
    const nubes = r.sat ? satLegendHtml(r.sat.when, r.sat.vis, r.sat.style, r.sat.pal) : '';
    // Los colores de las nubes hacen falta a la vista; la foto se entiende sola. Lo largo queda plegado: tapaba el mapa.
    const nubesAparte = r.sat && r.sat.style !== 'foto';
    const resto = [
      r.tsat ? satStormsLegendHtml(r.tsat, r.tsat.mapRef) : '',
      r.largos ? longFlashLegendHtml(r.largos) : '',
      r.ot ? otLegendHtml(r.ot.r, r.ot.when) : '',
      nubesAparte ? '' : nubes,
    ].join('');
    const html = [
      r.sinoptica,
      o.lluvia ? lluviaHtml(o, r.pal, r.tipos ?? []) : '',
      o.rayos || o.rayosDensidad ? rayosHtml(o, r.rayos) : '',
      r.camino ? caminoHtml(r.camino, o) : '',
      r.tsat ? (o.peligro ? peligroLegendHtml(o.peligro) : satStormsKeyHtml()) : '',
      r.cape ? capeLegendHtml(r.cape.info, r.cape.when, r.cape.error) : '',
      nubesAparte ? nubes : '',
      resto ? `<details class="rl-mas"${this.mas ? ' open' : ''}><summary>${r.tsat ? 'Lista de tormentas y más' : 'Más referencias'}</summary>${resto}</details>` : '',
    ].join('');
    // Al animar se llama en cada paso y casi siempre dice lo mismo: rearmarla costaba más que el resto del paso.
    const clave = `${html}|${o.producto}|${r.pal.id}`;
    if (clave === this.puesta) return;
    this.puesta = clave;
    this.el.innerHTML = html;
    const que = this.el.querySelector<HTMLDetailsElement>('.rl-sin .rl-que');
    if (que) que.open = queAbierta;
    this.el.hidden = !this.el.innerHTML.trim();
    const p = PRODUCTOS[o.producto];
    this.el.setAttribute('aria-label', o.lluvia ? `Escala de ${p.name.toLowerCase()} (paleta ${r.pal.name}), de ${p.range[0]} a ${p.range[1]} ${p.unit}: ${p.words.map((w) => `${w.text} cerca de ${w.at}`).join(', ')}` : 'Referencias del satélite y los rayos');
  }
}

const tiposHtml = (ts: TipoPintado[]) => ts.length ? `<div class="rl-types rl-tipos">${ts.map((t) => `<span><i style="background:linear-gradient(90deg,${[0.1, 0.5, 2.5, 10].map((v) => { const c = colorAt(PALETA_TIPO[t], v)!; return `rgb(${c[0]},${c[1]},${c[2]})`; }).join(',')})"></i>${TIPO_CORTO[t]}</span>`).join('')}${infoBtn('l-tipos', 'qué cae')}</div>${infoText('l-tipos', `De más clarito a más oscuro, más intensa. Sale de la temperatura y la humedad de los modelos a esa hora: el satélite no distingue la nieve de la lluvia. En un valle o una ladera puede ser distinto.${ts.includes('graupel') ? ' Graupel posible: hace frío y hay rayos; son bolitas blancas y blandas, y también puede caer lluvia o nieve.' : ''}`)}` : '';

function lluviaHtml(o: Opciones, pal: Palette, tipos: TipoPintado[]): string {
  const p = PRODUCTOS[o.producto], [lo, hi] = p.range, N = 64;
  const color = (v: number) => {
    const c = colorAt(pal.stops, v * pal.scale);
    return c ? `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255).toFixed(2)})` : 'transparent';
  };
  const grad = Array.from({ length: N + 1 }, (_, i) => `${color(lo * Math.pow(hi / lo, i / N))} ${((i / N) * 100).toFixed(1)}%`).join(',');
  const frac = (v: number) => logPos(v, lo, hi) * 100;
  // Los textos en los extremos se alinean hacia adentro para que no se corten.
  const pos = (v: number) => `${frac(v).toFixed(1)}%${frac(v) < 6 ? ';transform:none' : frac(v) > 94 ? ';transform:translateX(-100%)' : ''}`;
  const words = spaced(p.words, (w) => frac(w.at), (w) => w.text.length);
  const ticks = spaced(p.ticks, frac, (d) => String(d).length);
  const propia = !NUBENTO_PALETTES.some((x) => x.id === pal.id);
  return `
    <div class="rl-title"><span class="rl-t">${p.short} · ${p.unit}${o.producto === 'acumulado' ? ` en ${o.acumHoras === 1 ? '1 hora' : `${o.acumHoras} horas`}` : ''} <span class="muted">(estimada)${propia ? ` · ${esc(pal.name)}` : ''}</span></span>${infoBtn('l-lluvia', 'la escala')}</div>${infoText(
      'l-lluvia',
      `<p><strong>${p.name}.</strong> ${p.help}</p><p>${LIMITES}</p><p class="muted">Cálculo de Nubento con nubes y rayos del satélite GOES-19 (datos abiertos de la NOAA).</p>`,
    )}
    <div class="rl-bar" style="background:linear-gradient(90deg,${grad})"></div>
    <div class="rl-ticks">${ticks.map((d) => `<span style="left:${pos(d)}">${numero(d)}</span>`).join('')}</div>
    <div class="rl-words">${words.map((w) => `<span style="left:${pos(w.at)}">${w.text}</span>`).join('')}</div>${tiposHtml(tipos)}`;
}

function rayosHtml(o: Opciones, ray: LightningStats | null): string {
  const cuantos = ray?.noData
    ? ` · <span class="muted">sin datos a las ${hhmm(ray.ref)} (solo la última hora, o lo guardado)</span>`
    : ray ? ` · <b>${fmt(ray.inView)}</b> en pantalla${ray.live ? '' : ` · ${hhmm(ray.ref)}`}` : '';
  const cada = o.rayos ? ageClassesFor(o.rayosMin).map((c) => `<span>${o.rayosSimbolo === 'rayo' ? boltSvg(c.color, 13) : `<i style="background:${c.color}"></i>`}${c.label}</span>`).join('') : '';
  const dens = o.rayosDensidad ? `<span class="muted">por cuadro de ~10 km:</span>${DENS_CLASSES.map((c) => `<span><i style="background:${c.color}"></i>${c.label}</span>`).join('')}` : '';
  return `<div class="rl-ray"><span class="lg-k">Rayos · ${o.rayosMin} min${cuantos}</span>${cada}${dens}${infoBtn('l-ray', 'los rayos')}</div>${infoText(
    'l-ray',
    `Rayos detectados por el satélite GOES-19 (NOAA), entre nubes y a tierra, con ubicación aproximada (±10 km). No distingue positivos de negativos.${o.rayos ? ' El color de cada rayo es la antigüedad. Con las nubes en el mapa, los que cayeron antes de la imagen se dibujan donde va ahora su tormenta; las distancias y los avisos usan el lugar donde cayeron.' : ''}${o.rayosDensidad ? ` Densidad: cuántos hubo en cada cuadro de 0,1° (~10 km de lado, como el píxel del sensor) en los últimos ${o.rayosMin} min. Tocá un cuadro para ver el número.` : ''} Más opciones en Más → Opciones → Rayos.`,
  )}`;
}

function icono(style: Opciones['nowcastStyle']) {
  const zone = '<path d="M14 2.2L39 0.5V9.5L14 7.8A2.9 2.9 0 0 1 14 2.2z" fill="currentColor" opacity="0.4"/>';
  const line = '<path d="M18 5h14" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2.2"/>';
  if (style === 'barras')
    return '<svg width="40" height="12" aria-hidden="true"><path d="M1 6h10" stroke="#64748b" stroke-width="2.2" stroke-linecap="round"/><circle cx="14" cy="6" r="3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M18 6h18" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 2"/><path d="M24 3.5v5M31 2v8M38 0.5v11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  return `<svg width="40" height="10" aria-hidden="true"><path d="M1 5h10" stroke="#64748b" stroke-width="2.2" stroke-linecap="round"/>${
    style !== 'linea' ? zone : ''
  }<circle cx="14" cy="5" r="3" fill="none" stroke="currentColor" stroke-width="1.6"/>${style !== 'zona' ? line : ''}<path d="M33 1l6 4-6 4z" fill="currentColor"/></svg>`;
}

function caminoHtml(s: NonNullable<Referencias['camino']>, o: Opciones): string {
  const imagen = s.time === null ? '' : ` · ${hhmm(s.time)}`;
  const state = s.time === null ? (s.error ? `sin datos (${esc(s.error)})` : 'buscando…') : s.count ? `${s.count} en pantalla${imagen}` : `ninguna en pantalla${imagen}`;
  const dibujo = o.nowcastStyle === 'barras' ? 'marcas, dónde estaría el frente cada 15 min' : o.nowcastStyle === 'linea' ? 'punteado, hacia dónde iría' : o.nowcastStyle === 'zona' ? 'sombreado, por dónde podría pasar' : 'sombreado, por dónde podría pasar; punteado, lo más probable';
  return `<div class="rl-now">${icono(o.nowcastStyle)}<span><strong>Hacia dónde van</strong> · ${state}</span>${infoBtn('l-now', 'el seguimiento')}</div>${infoText(
    'l-now',
    `Gris, por dónde pasó cada tormenta (observado); ${dibujo}, si sigue igual, hasta ${o.nowcastMin} min desde la hora de la imagen. Es una <strong>estimación</strong> con el movimiento de la nube fría (GOES-19), no un pronóstico del SMN: la nube es más grande que la lluvia, y varias tormentas juntas bajo una misma nube se siguen como una sola. Solo tormentas con rayos. Tocá el círculo para ver la ficha.`,
  )}`;
}
