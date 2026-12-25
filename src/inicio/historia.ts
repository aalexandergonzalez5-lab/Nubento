/** Climatología, botón «Antes y ahora»: tu zona mes a mes desde 1950, y qué hicieron allí El Niño y La Niña. */
import { ESTACIONES4, ESTACION4_TEXT, type EnsoMapa, type Estacion4, type HistoriaPunto } from '../../shared/historia-clima.ts';
import { REGION_LLUVIA, abre } from '../../shared/mapas-clima.ts';
import { leer } from './grafico-clima.ts';
import { cambio, confiable, dibujo, dibujoMeses, fichas, filaEnsoHtml, filasEnso, grafAnos, mesEn, meses, type Que } from './historia-texto.ts';
import { MapaCapas, type Capa, type Lugar } from './mapa-capas.ts';
import type { Escala } from './mapas-clima-texto.ts';

const LLUVIA: Escala = { cortes: [-25, -10, 10, 25], colores: ['#b4531a', '#e0a258', '#9aa5bd', '#4fb3a5', '#0b7a86'], ley: ['Mucho menos', 'Menos', 'Sin señal clara', 'Más', 'Mucho más'] };
export class AntesYAhora {
  private host: HTMLElement;
  private lugar: () => Lugar | null;
  private que: Que = 'mm';
  private toque: Lugar | null = null;
  private h: HistoriaPunto | null = null;
  private de = '';
  private te: ReturnType<typeof confiable> = null;
  private mapa: MapaCapas;
  private x: Map<string, { n: number; x: Int16Array }> | null = null;
  private pideMapa = false;

  constructor(host: HTMLElement, lugar: () => Lugar | null) {
    this.host = host;
    this.lugar = lugar;
    host.innerHTML = `<h2>Antes y ahora</h2><div class="mc-ca" role="group" aria-label="Qué comparar"></div><div data-h="zona" aria-live="polite"></div>
    <h3>Qué hacen en toda la región</h3><div data-h="mapa"></div>`;
    this.mapa = new MapaCapas(this.q('mapa'), (s) => this.capas((s || ESTACIONES4[this.ahora()]) as Estacion4), (l) => { this.toque = l; this.ver(); });
    host.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('button');
      if (t?.dataset.hq) this.que = t.dataset.hq as Que;
      else if (t?.dataset.hv !== undefined) this.toque = null;
      else return;
      this.ver();
    });
    const lee = (e: PointerEvent) => {
      const s = (e.target as Element).closest<SVGSVGElement>('svg[data-hi], svg[data-oc]');
      if (!s || !this.h) return;
      const b = s.getBoundingClientRect(), en = (e.clientX - b.left) / b.width;
      if (s.dataset.hi) { const ms = meses(this.h, this.que); this.host.querySelector('[data-hi-lee]')!.innerHTML = ms[mesEn(ms.length, en)].dice; return; }
      const g = grafAnos(this.h, this.que)!, r = leer(g, en), c = s.querySelector('[data-oc-cur]')!;
      c.removeAttribute('hidden');
      c.setAttribute('d', r.d);
      this.host.querySelector(`[data-oc-lee="${g.id}"]`)!.innerHTML = r.html;
    };
    host.addEventListener('pointerdown', lee);
    host.addEventListener('pointermove', lee);
  }
  private q = (k: string) => this.host.querySelector<HTMLElement>(`[data-h="${k}"]`)!;
  private ahora = () => Math.floor(((new Date().getMonth() + 1) % 12) / 3);
  private capas(s: Estacion4): Capa[] {
    if (!this.x) return [];
    // Primero la estación de ahora.
    const k = this.ahora(), sub = [0, 1, 2, 3].map((d): [string, string] => { const e = ESTACIONES4[(k + d) % 4]; return [e, ESTACION4_TEXT[e]]; });
    return (['nino', 'nina'] as const).flatMap((que): Capa[] => {
      const v = this.x!.get(`${s}-${que}`);
      return v ? [{ id: que, n: que === 'nino' ? 'Con El Niño' : 'Con La Niña', sub, que: `Cómo fue la lluvia en los ${v.n} años con ${que === 'nino' ? 'El Niño' : 'La Niña'} en esa época, contra todos los años.`, fte: 'Solo se pinta donde coincidieron 6 de cada 10 veces o más. Muestra lo que ya pasó, no es un pronóstico. Fuente: NOAA (CPC), cuenta de Nubento.', pinta: { id: `${s}${que}`, x: v.x, g: REGION_LLUVIA, e: LLUVIA } }] : [];
    });
  }
  soltar() { this.mapa.soltar(); }
  ver() {
    const l = this.toque ?? this.lugar(), z = this.q('zona');
    this.host.querySelector('.mc-ca')!.innerHTML = ([['mm', 'Lluvia'], ['te', 'Temperatura']] as const).map(([k, n]) => `<button type="button" data-hq="${k}" aria-pressed="${k === this.que}">${n}</button>`).join('');
    if (!this.x && !this.pideMapa) {
      this.pideMapa = true;
      void fetch('/api/clima/enso-mapa').then(async (r) => { if (r.ok) this.x = new Map(((await r.json()) as EnsoMapa).x.map((q) => [`${q.e}-${q.que}`, { n: q.n, x: abre(q.b) }])); }).catch(() => undefined).finally(() => { this.pideMapa = false; if (this.x && this.host.offsetParent) { this.mapa.ver(); this.mapa.marcas(this.lugar(), this.toque); } });
    } else if (this.x) this.mapa.ver();
    this.mapa.marcas(this.lugar(), this.toque);
    if (!l) { z.innerHTML = '<p class="ini-sub">Elegí tu zona arriba, o tocá el mapa de abajo.</p>'; return; }
    const de = `${l.lat.toFixed(2)},${l.lon.toFixed(2)}`;
    if (this.de !== de) {
      this.de = de;
      this.h = null;
      z.innerHTML = '<p class="ini-sub">Buscando los datos desde 1950…</p>';
      void fetch(`/api/clima/historia?lat=${l.lat.toFixed(2)}&lon=${l.lon.toFixed(2)}`).then(async (r) => {
        if (this.de !== de) return;
        if (r.status === 503) { this.de = ''; z.innerHTML = '<p class="ini-sub">Se están bajando 77 años de datos por primera vez. Tarda unos minutos.</p>'; setTimeout(() => this.host.offsetParent && this.ver(), 20_000); return; }
        if (!r.ok) throw new Error('historia');
        const h = (await r.json()) as HistoriaPunto;
        this.te = h.te.length ? confiable(h) : null;
        this.h = this.te?.h ?? h;
        this.zona();
      }).catch(() => { this.de = ''; z.innerHTML = '<p class="ini-sub">No se pudieron cargar los datos. Salí y volvé a entrar para probar de nuevo.</p>'; });
    } else if (this.h) this.zona();
  }
  private zona() {
    const h = this.h!, q = this.que, g = h.mm.length ? grafAnos(h, q) : null, ms = h.mm.length ? meses(h, q) : [];
    const volver = this.toque && this.lugar() ? '<button type="button" class="hi-v" data-hv>Volver a mi zona</button>' : '';
    if (!g || !ms.length) { this.q('zona').innerHTML = `<p class="ini-sub">No hay datos de ese lugar. ${volver}</p>`; return; }
    const sin = q === 'te' && !this.te, desde = q === 'te' && this.te ? this.te.desde : h.desde, en = filasEnso(h);
    this.q('zona').innerHTML = `${this.toque ? `<p class="ini-sub">Donde tocaste. ${volver}</p>` : ''}
    ${sin ? '<p class="nn-c">Acá la serie de temperatura tiene saltos porque cambiaron las estaciones, algo común en la montaña. Compararla con la de antes sería engañoso, así que no la mostramos.</p>' : `<ul class="hi-fi">${fichas(h, q).map((f) => `<li><span>${f.t}</span><b>${f.v}</b><em>${f.dice}</em></li>`).join('')}</ul>
    <h3>Los últimos 12 meses</h3><p class="ini-sub">La franja gris es donde cayeron 8 de cada 10 años. La raya es lo normal.</p>${dibujoMeses(ms, q)}
    <h3>Todos los años desde ${desde}</h3><p class="ini-sub">Cada barra son 12 meses contra lo normal. ${desde > h.desde ? 'Los años anteriores no se muestran: cambiaron las estaciones y no se pueden comparar.' : cambio(h, q)}</p>${dibujo(g)}`}
    ${en.length ? `<h3>Con El Niño y La Niña en tu zona</h3><p class="ini-sub">Cada punto es un año: <i class="hi-p m"></i>llovió más que el promedio, <i class="hi-p"></i>llovió menos.</p><ul class="hi-en">${en.map((f) => filaEnsoHtml(f)).join('')}</ul>` : ''}
    <p class="ini-fte">Fuente: NOAA (CPC). Se arma con estaciones y se completa entre ellas, en cuadros de unos 50 km: no es el dato de una estación. Lo normal es el promedio de 1991 a 2020.</p>`;
  }
}
