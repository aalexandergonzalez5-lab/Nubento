/**
 * Seguir una sola tormenta: su recorrido en el mapa, una tarjeta con cómo fue cambiando y la cámara que la acompaña. Quién
 * es quién de una imagen a la otra lo resuelve el servidor (shared/seguir.ts). Los valores son los de cada imagen; las
 * chances, las mismas de la ficha.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { numero } from '../../shared/formato.ts';
import { CHANCE_TEXT, type Chance } from '../../shared/modelos.ts';
import { correrKm, lugarEn, parejo, type Paso, type Seguida } from '../../shared/seguir.ts';
import { ponerDatos } from '../map/datos.ts';
import { trazo } from '../ui/salida.ts';
import { ago, hhmm, hhmmDia } from './logic.ts';

const SRC = 'nb-sigue', L_HALO = 'nb-sigue-halo', L_LINE = 'nb-sigue-line', L_PT = 'nb-sigue-pt', LAYERS = [L_HALO, L_LINE, L_PT];
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const ray = (v: number) => numero(v, v < 10 ? 1 : 0);
const grados = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(Math.round(v))}`;
const RIESGO = ['Granizo', 'Ráfagas', 'Lluvia intensa', 'Supercelda'] as const;

/** Lo que pasó con ella, en orden. Cada cosa, la primera vez. */
export function momentos(ps: Paso[], antes = false): { t: number; que: string }[] {
  const out: { t: number; que: string }[] = [], uno = (f: (p: Paso) => unknown, que: string) => { const p = ps.find(f); if (p) out.push({ t: p.t, que }); };
  if (!antes) out.push({ t: ps[0].t, que: 'Aparece' });
  uno((p) => p.ot, 'Tope que sobresale');
  uno((p) => p.salto, 'Salto de rayos');
  RIESGO.forEach((r, k) => uno((p) => (p.p?.[k] ?? 0) === 3, `${r}: alta`));
  if (ps.length > 2) {
    const mr = ps.reduce((a, b) => (b.perMin > a.perMin ? b : a)), mc = ps.reduce((a, b) => (b.minC < a.minC ? b : a));
    if (mr.perMin >= 5) out.push({ t: mr.t, que: 'Más rayos' });
    out.push({ t: mc.t, que: 'Tope más frío' });
  }
  // Lo que pasó a la misma hora va junto.
  const por = new Map<number, string[]>();
  for (const m of out.sort((a, b) => a.t - b.t)) por.set(m.t, [...(por.get(m.t) ?? []), m.que]);
  return [...por].map(([t, xs]) => ({ t, que: xs.map((x, i) => (i ? x.charAt(0).toLowerCase() + x.slice(1) : x)).join(', ') }));
}

const W = 340, IZQ = 34, DER = 8;
interface Franja { y: number; h: number; lo: number; hi: number; v(p: Paso): number }
const franjas = (ps: Paso[]): [Franja, Franja] => {
  const c = ps.map((p) => p.minC), lo = Math.floor(Math.min(...c) / 5) * 5, hi = Math.max(lo + 10, Math.ceil(Math.max(...c) / 5) * 5);
  // En el tope, más frío es más alto: va para arriba.
  return [{ y: 16, h: 38, lo: 0, hi: Math.max(5, ...ps.map((p) => p.perMin)), v: (p) => p.perMin }, { y: 74, h: 30, lo: hi, hi: lo, v: (p) => p.minC }];
};
const equis = (ps: Paso[], t: number) => IZQ + ((t - ps[0].t) / Math.max(1, ps[ps.length - 1].t - ps[0].t)) * (W - IZQ - DER);
const alto = (f: Franja, v: number) => f.y + f.h * (1 - (v - f.lo) / (f.hi - f.lo));

/** Dos gráficos con la misma hora: rayos por minuto y tope más frío. */
function grafico(ps: Paso[]): string {
  const [r, c] = franjas(ps), n = (v: number) => v.toFixed(1);
  const linea = (f: Franja) => ps.map((p, i) => `${i ? 'L' : 'M'}${n(equis(ps, p.t))} ${n(alto(f, f.v(p)))}`).join('');
  const area = (f: Franja, k: string) => `<path class="sg-a ${k}" d="${linea(f)}L${n(equis(ps, ps[ps.length - 1].t))} ${f.y + f.h}L${IZQ} ${f.y + f.h}Z"/><path class="sg-l ${k}" d="${linea(f)}"/>`;
  const eje = (f: Franja, a: string, b: string) => `<line class="rg" x1="${IZQ}" x2="${W - DER}" y1="${f.y + f.h}" y2="${f.y + f.h}"/><text x="${IZQ - 5}" y="${f.y + 6}" text-anchor="end">${a}</text><text x="${IZQ - 5}" y="${f.y + f.h + 1}" text-anchor="end">${b}</text>`;
  const ots = ps.filter((p) => p.ot).map((p) => `<circle class="sg-ot" cx="${n(equis(ps, p.t))}" cy="${n(alto(c, p.minC))}" r="3.4"/>`).join('');
  const a = ps[0].t, z = ps[ps.length - 1].t, horas = z - a > 50 * 60_000 ? [a, (a + z) / 2, z] : [a, z];
  return `<svg class="sg-svg" viewBox="0 0 ${W} 122" role="slider" tabindex="0" aria-label="Cómo fue cambiando la tormenta" aria-valuemin="0" aria-valuemax="${ps.length - 1}">
    <text class="sg-t" x="${IZQ}" y="10">Rayos por minuto</text>${eje(r, ray(r.hi), '0')}${area(r, 'r')}
    <text class="sg-t" x="${IZQ}" y="68">Tope más frío, °C${ots ? ' <tspan class="sg-tt">● sobresale</tspan>' : ''}</text>${eje(c, grados(c.hi), grados(c.lo))}${area(c, 'c')}${ots}
    ${horas.map((t, i) => `<text x="${n(equis(ps, t))}" y="119" text-anchor="${i === 0 ? 'start' : i === horas.length - 1 ? 'end' : 'middle'}">${hhmm(t)}</text>`).join('')}
    <line class="sg-cur" y1="14" y2="${c.y + c.h}"/><circle class="sg-p r" r="4"/><circle class="sg-p c" r="4"/></svg>`;
}

export interface SigueHost {
  /** Ir a la imagen de esa hora. */
  ir(t: number): void;
  reproducir(): void;
  animar(): void;
  ficha(): void;
  salir(): void;
}

export class Sigue {
  private map: MlMap;
  nombre: string;
  /** null: todavía no llegó. */
  datos: Seguida | null = null;
  private camino: { lon: number; lat: number; t: number }[] = [];
  private el: HTMLElement;
  private t = 0;
  private armada = '';

  constructor(map: MlMap, nombre: string, host: SigueHost) {
    this.map = map;
    this.nombre = nombre;
    this.el = document.createElement('section');
    this.el.className = 'sg-card';
    this.el.setAttribute('aria-label', 'Tormenta que se sigue');
    this.el.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-sg]'), k = b?.dataset.sg;
      if (k === 'x') host.salir();
      else if (k === 'ver') host.reproducir();
      else if (k === 'video') host.animar();
      else if (k === 'ficha') host.ficha();
      else if (k) host.ir(Number(k));
    });
    // El gráfico también es la barra de tiempo: se toca o se arrastra.
    const leer = (e: PointerEvent) => {
      const svg = (e.target as Element).closest?.<SVGSVGElement>('.sg-svg'), ps = this.datos?.pasos;
      if (!svg || !ps || (e.type === 'pointermove' && !e.buttons)) return;
      const r = svg.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W;
      host.ir(ps.reduce((a, b) => (Math.abs(equis(ps, b.t) - x) < Math.abs(equis(ps, a.t) - x) ? b : a)).t);
    };
    this.el.addEventListener('pointerdown', leer);
    this.el.addEventListener('pointermove', leer);
    this.el.addEventListener('keydown', (e) => {
      const ps = this.datos?.pasos, d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      if (!d || !ps || !(e.target as Element).closest('.sg-svg')) return;
      e.preventDefault();
      host.ir(ps[Math.max(0, Math.min(ps.length - 1, ps.indexOf(this.paso()!) + d))].t);
    });
    document.body.append(this.el);
    document.documentElement.classList.add('nb-sigue');
    this.tarjeta(false);
  }

  /** El lugar se supo después (el mapa de fondo tarda en traer los nombres). */
  llamar(nombre: string) {
    this.nombre = nombre;
    const b = this.el.querySelector('.lf-h b');
    if (b) b.textContent = nombre;
  }

  poner(d: Seguida) {
    this.datos = d;
    this.camino = parejo(d.pasos);
  }

  falla(e: string) {
    this.el.innerHTML = `${this.cabeza('')}<p class="sg-n">No se pudo seguir: ${esc(e)}.</p>`;
  }

  /** Dónde está a esa hora; después de la última imagen sigue con su velocidad. null: todavía no se sabe. */
  lugar(t: number): [number, number] | null {
    const u = this.datos?.pasos.at(-1);
    if (!u) return null;
    const [x, y] = lugarEn(this.camino, t);
    return t > u.t && t - u.t < 11 * 60_000 ? correrKm({ lon: x, lat: y }, u.v, (t - u.t) / 60_000) : [x, y];
  }

  /** Lo que se vio de ella en la imagen de esa hora. */
  paso(t = this.t): Paso | null {
    return this.datos?.pasos.findLast((p) => p.t <= t + 60_000) ?? this.datos?.pasos[0] ?? null;
  }
  /** ¿Es esa la tormenta, en la imagen de esa hora? */
  es(s: { lon: number; lat: number }, t: number): boolean {
    const p = this.datos?.pasos.find((q) => Math.abs(q.t - t) < 60_000);
    return !!p && Math.abs(p.lon - s.lon) < 0.002 && Math.abs(p.lat - s.lat) < 0.002;
  }

  attach(beforeId: string | undefined) {
    const m = this.map;
    if (!m.getSource(SRC)) m.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    for (const id of LAYERS) if (m.getLayer(id)) m.removeLayer(id);
    const l = ['==', ['geometry-type'], 'LineString'] as never, op = ['case', ['get', 'ya'], 1, 0.4] as never, borde = { 'line-cap': 'round', 'line-join': 'round' } as const;
    m.addLayer({ id: L_HALO, type: 'line', source: SRC, filter: l, layout: borde, paint: { 'line-color': '#0f172a', 'line-width': 5.5, 'line-opacity': ['case', ['get', 'ya'], 0.75, 0.25] as never } }, beforeId);
    m.addLayer({ id: L_LINE, type: 'line', source: SRC, filter: l, layout: borde, paint: { 'line-color': '#ffffff', 'line-width': 2.4, 'line-opacity': op } }, beforeId);
    m.addLayer({ id: L_PT, type: 'circle', source: SRC, filter: ['==', ['geometry-type'], 'Point'] as never, paint: { 'circle-radius': 2.6, 'circle-color': '#ffffff', 'circle-stroke-color': '#0f172a', 'circle-stroke-width': 1, 'circle-opacity': op, 'circle-stroke-opacity': op } }, beforeId);
    this.linea();
  }

  private linea() {
    const c = this.camino, t = this.t, fs: unknown[] = [];
    if (c.length > 1) {
      const aca = this.lugar(Math.max(c[0].t, Math.min(t, c[c.length - 1].t)))!, pt = (p: { lon: number; lat: number }) => [p.lon, p.lat];
      const tramo = (xs: number[][], ya: boolean) => xs.length > 1 && fs.push({ type: 'Feature', properties: { ya }, geometry: { type: 'LineString', coordinates: xs } });
      tramo([aca, ...c.filter((p) => p.t > t).map(pt)], false);
      tramo([...c.filter((p) => p.t <= t).map(pt), aca], true);
      for (const p of c) if (Math.abs(p.t - t) > 60_000) fs.push({ type: 'Feature', properties: { ya: p.t <= t }, geometry: { type: 'Point', coordinates: pt(p) } });
    }
    ponerDatos(this.map, SRC, { type: 'FeatureCollection', features: fs });
  }

  /** Se mira esta hora. */
  ver(t: number, anda: boolean) {
    this.t = t;
    this.linea();
    this.tarjeta(anda);
  }

  private cabeza(sub: string): string {
    return `<div class="lf-h"><b>${esc(this.nombre)}</b><button type="button" data-sg="x" aria-label="Dejar de seguirla">✕</button></div>${sub}`;
  }

  private tarjeta(anda: boolean) {
    const d = this.datos;
    if (!d) return void (this.el.innerHTML = this.cabeza('<p class="sg-n">Buscándola en las imágenes de antes…</p>'));
    const ps = d.pasos, u = ps[ps.length - 1], k = `${u.t}|${ps.length}`, varias = ps.length > 1;
    if (k !== this.armada) {
      this.armada = k;
      const dura = Math.round((u.t - ps[0].t) / 60_000), rato = dura >= 60 ? `${Math.floor(dura / 60)} h${dura % 60 ? ` ${dura % 60} min` : ''}` : `${dura} min`;
      const vida = !varias ? 'Recién aparece: hay una sola imagen.' : `${d.antes ? 'Se la ve hace más de' : d.viva ? 'Empezó hace' : 'Duró'} ${rato}${d.viva ? '' : `. Se apagó o se unió a otra a las ${hhmmDia(u.t)}`}.`;
      this.el.innerHTML = `${this.cabeza(`<p class="sg-n">${vida}</p>`)}
        <p class="sg-v" aria-live="polite"></p>
        ${varias ? `${grafico(ps)}<div class="sg-m" role="group" aria-label="Momentos">${momentos(ps, d.antes).map((m) => `<button type="button" data-sg="${m.t}"><b>${hhmm(m.t)}</b> ${m.que}</button>`).join('')}</div>` : ''}
        <div class="sg-b">${varias ? `<button type="button" data-sg="ver"></button><button type="button" data-sg="video">${trazo('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10.2 9.2v5.6l4.6-2.8z" fill="currentColor"/>', 17)}Hacer video</button>` : ''}<button type="button" data-sg="ficha">Todos los datos</button></div>`;
    }
    const p = this.paso()!, fuerte = p.p ? RIESGO.map((r, i) => [r, p.p![i]] as const).filter(([, c]) => c >= 2) : [];
    this.el.querySelector('.sg-v')!.innerHTML = `<b>${hhmm(p.t)}</b><span class="muted">${ago(p.t, Date.now())}</span><span><b>${ray(p.perMin)}</b> rayos/min</span><span><b>${grados(p.minC)}</b> °C</span>${fuerte.length ? `<span class="sg-f">${fuerte.map(([r, c]) => `${r}: <b>${CHANCE_TEXT[c as Chance].toLowerCase()}</b>`).join(' · ')}</span>` : ''}`;
    if (!varias) return;
    const [r, c] = franjas(ps), x = equis(ps, p.t).toFixed(1), cur = this.el.querySelector('.sg-cur')!;
    cur.setAttribute('x1', x);
    cur.setAttribute('x2', x);
    for (const [q, f] of [['r', r], ['c', c]] as const) {
      const o = this.el.querySelector(`.sg-p.${q}`)!;
      o.setAttribute('cx', x);
      o.setAttribute('cy', alto(f, f.v(p)).toFixed(1));
    }
    const svg = this.el.querySelector('.sg-svg')!;
    svg.setAttribute('aria-valuenow', String(ps.indexOf(p)));
    svg.setAttribute('aria-valuetext', `${hhmm(p.t)}, ${ray(p.perMin)} rayos por minuto, tope ${grados(p.minC)} °C`);
    const b = this.el.querySelector('[data-sg="ver"]')!, txt = anda ? '❚❚ Pausar' : '▶ Ver cómo fue';
    if (b.textContent !== txt) b.textContent = txt;
  }

  /** El recuadro del video: qué tormenta es y cómo venía a esa hora. `s`: tamaño de los textos. */
  recuadro(g: CanvasRenderingContext2D, t: number, x: number, y: number, s: number) {
    const ps = this.datos?.pasos, p = this.paso(t);
    if (!ps || !p) return;
    const w = 218 * s, h = 84 * s, letra = (peso: number, px: number) => (g.font = `${peso} ${Math.round(px * s)}px 'Archivo Variable', system-ui, sans-serif`), ix = x + 10 * s, iw = w - 20 * s;
    g.save();
    g.fillStyle = 'rgba(8,11,18,.84)';
    g.beginPath();
    g.roundRect(x, y, w, h, 8 * s);
    g.fill();
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    letra(700, 11.5);
    g.fillStyle = '#fff';
    g.fillText(this.nombre, ix, y + 17 * s, iw);
    letra(600, 11);
    g.fillText(`${ray(p.perMin)} rayos/min`, ix, y + 33 * s);
    g.textAlign = 'right';
    g.fillText(`Tope ${grados(p.minC)} °C`, ix + iw, y + 33 * s);
    // Los rayos de toda su vida, y por dónde va.
    const y0 = y + 41 * s, gh = 34 * s, mx = Math.max(5, ...ps.map((q) => q.perMin)), a = ps[0].t, z = ps[ps.length - 1].t, px = (q: number) => ix + ((q - a) / Math.max(1, z - a)) * iw, py = (v: number) => y0 + gh * (1 - v / mx);
    const camino = () => { g.beginPath(); ps.forEach((q, i) => (i ? g.lineTo(px(q.t), py(q.perMin)) : g.moveTo(px(q.t), py(q.perMin)))); };
    const ya = px(Math.max(a, Math.min(z, t)));
    g.lineJoin = 'round';
    g.lineWidth = 1.6 * s;
    g.strokeStyle = 'rgba(255,255,255,.3)';
    camino();
    g.stroke();
    g.beginPath();
    g.rect(ix - 4 * s, y0 - 4 * s, ya - ix + 4 * s, gh + 8 * s);
    g.clip();
    g.strokeStyle = '#facc15';
    g.lineWidth = 2.2 * s;
    camino();
    g.stroke();
    g.lineTo(px(z), y0 + gh);
    g.lineTo(ix, y0 + gh);
    g.fillStyle = 'rgba(250,204,21,.2)';
    g.fill();
    g.restore();
  }

  quitar() {
    this.el.remove();
    document.documentElement.classList.remove('nb-sigue');
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.removeLayer(id);
    if (this.map.getSource(SRC)) this.map.removeSource(SRC);
  }
}
