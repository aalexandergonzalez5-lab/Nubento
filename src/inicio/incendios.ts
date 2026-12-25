/** Pestaña «Incendios y sequía»: el peligro de cada día, a qué horas corre más el fuego, el humo, y cuánta agua falta. Está siempre, con Niño, con Niña o sin ninguno. */
import type { IncendiosResponse } from '../../shared/incendios.ts';
import type { MapasCampo, PuntoCampo } from '../../shared/campo.ts';
import { GRILLA_CAMPO } from '../../shared/campo.ts';
import type { ClimaResponse } from '../../shared/clima.ts';
import type { HistoriaPunto } from '../../shared/historia-clima.ts';
import { REGION, abre, type MapasClima } from '../../shared/mapas-clima.ts';
import { nivelFwi } from '../../shared/fwi.ts';
import { Armando, pideClima, pideIncendios, pideJson, pideMapas, pidePunto, porQue, tablaHtml } from './campo-datos.ts';
import { COL_FWI, ESCALA_FWI, ESCALA_SECO, casiTreinta, diaDe, diasSeco, falta, fwiDias, giro, horaDe, lluviaQueViene, nivel, nombreDia, tabla, treinta } from './campo-texto.ts';
import { filaEnsoHtml, filasEnso } from './historia-texto.ts';
import { MapaCapas, type Capa, type Lugar } from './mapa-capas.ts';
import { ESTADO, LEY_SEG, leyUno, distancia, fichaHtml, listaHtml, reloj } from './seguimiento.ts';
import { CAPAS, abrir, enLugar, fechaCapa } from './mapas-clima-texto.ts';

export class Incendios {
  private host: HTMLElement;
  private lugar: () => Lugar | null;
  private toque: Lugar | null = null;
  private mapa: MapaCapas;
  private m: MapasCampo | null = null;
  private c: MapasClima | null = null;
  private abiertos = new Map<string, Int16Array>();
  private vez = 0;
  private s: IncendiosResponse | null = null;
  private uno: number | null = null;
  private orden: 'fuertes' | 'cerca' = 'fuertes';
  private todos = false;
  private reloj: ReturnType<typeof setInterval> | null = null;

  constructor(host: HTMLElement, lugar: () => Lugar | null) {
    this.host = host;
    this.lugar = lugar;
    host.innerHTML = '<h2>Incendios y sequía</h2><div data-f="mapa"></div><div data-f="seg" aria-live="polite"></div><h3 class="se-z">En tu zona</h3><div data-f="zona" aria-live="polite"></div><div data-f="nina"></div>';
    this.mapa = new MapaCapas(this.q('mapa'), (s) => this.capas(s), (l, km, capa) => this.tocan(l, km, capa), -45.1);
    host.addEventListener('click', (e) => this.boton(e.target as HTMLElement));
    host.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-fv]')) { this.toque = null; this.zona(); } });
  }
  private q = (k: string) => this.host.querySelector<HTMLElement>(`[data-f="${k}"]`)!;
  private grilla(b: string) { let x = this.abiertos.get(b); if (!x) this.abiertos.set(b, (x = abre(b))); return x; }
  private capas(s: string): Capa[] {
    const { m, c } = this, out: Capa[] = [], now = Date.now();
    if (this.s) {
      const f = this.s.x.find((q) => q.id === this.uno), h = this.s.hora;
      const fte = `Última mirada: ${reloj(h)}. Puede ser también una quema controlada. No es información oficial: ante un fuego, llamá a los bomberos (100 en Argentina). El satélite no ve los más chicos ni a través de las nubes, y la posición puede errar unos 3 km. Fuente: GOES-19, NOAA.`;
      out.push(f ? { id: 'seg', n: 'Seguimiento', que: `${f.lugar}. Cada punto es un pedazo de suelo de 2 a 4 km que se vio con calor.`, fte, ley: leyUno(!!f.humo), humo: f.humo ? [{ x: f.humo }] : [], seguidos: f.px.map(([lon, lat, , z]) => ({ lon, lat, r: 6, c: h - z < 3600_000 ? '#ffe14d' : h - z < 6 * 3600_000 ? '#ff6a1f' : '#8f1d14' })).reverse() }
        : { id: 'seg', n: 'Seguimiento', que: 'Los incendios que ve el satélite, seguidos cada 10 minutos. Tocá uno para ver cómo viene.', fte, ley: LEY_SEG, seguidos: [...this.s.x].sort((a, b) => a.mw - b.mw).map((q) => ({ lon: q.lon, lat: q.lat, c: ESTADO[q.estado].c, r: q.estado === 'sin' ? 3 : 4 + Math.min(6, Math.sqrt(q.mw) / 5) })) });
    }
    if (m?.fwi.length) {
      const d = m.fwi.find((q) => q.dia === s) ?? m.fwi[0];
      out.push({ id: 'peligro', n: 'Peligro', sub: m.fwi.map((q) => [q.dia, nombreDia(q.dia, now)]), que: 'Qué tan fácil prendería y avanzaría un fuego, por lo seco que está todo, el calor, la humedad y el viento. No dice que vaya a haber uno.', fte: `El valor del medio entre ${d.de} modelos. Índice canadiense FWI con los niveles de Copernicus (EFFIS). En la estepa patagónica hay pocas plantas: ahí un nivel alto no pesa igual que en un bosque o un pastizal. Cuenta de Nubento; el nivel oficial lo da el servicio de manejo del fuego de cada lugar.`, pinta: { id: `p${d.dia}`, x: this.grilla(d.b), g: GRILLA_CAMPO, e: ESCALA_FWI } });
    }
    if (c?.fuegos) out.push({ id: 'humo', n: 'Puntos de calor', que: 'Los puntos calientes que vio el satélite, y en blanco hacia dónde lleva el viento el humo de los más grandes en las próximas 12 horas.', fte: `${fechaCapa(c, 'fuegos')}. Puede ser también una quema controlada, un volcán o el gas de Vaca Muerta. El humo es una estimación de Nubento con el viento del ECMWF cerca del suelo. Fuente: ${CAPAS.fuegos.fte}.`, focos: c.fuegos.x, humo: m?.humo, ley: '<div class="mc-fl"><span><i></i>Pocos</span><span><i class="g"></i>Muchos juntos</span><span><i class="h"></i>Hacia dónde va el humo</span></div>' });
    if (m?.seco) out.push({ id: 'seco', n: 'Días sin lluvia', que: 'Cuántos días seguidos lleva cada lugar sin 5 mm en un día.', fte: 'Con la lluvia que calculó el ECMWF cada día: una tormenta chica puede no estar.', pinta: { id: `s${m.seco.dia}`, x: this.grilla(m.seco.b), g: GRILLA_CAMPO, e: ESCALA_SECO } });
    for (const k of ['campo', 'suelo', 'plantas'] as const) {
      const d = c?.[k];
      if (c && d) out.push({ id: k, n: CAPAS[k].n, que: CAPAS[k].que, fte: `${fechaCapa(c, k)}. Fuente: ${CAPAS[k].fte}.`, pinta: { id: k, x: this.grilla(d.b), g: REGION, e: CAPAS[k].escala! } });
    }
    return out;
  }
  soltar() { if (this.reloj) clearInterval(this.reloj); this.reloj = null; this.mapa.soltar(); }
  private boton(t: HTMLElement) {
    const b = t.closest<HTMLElement>('button');
    if (!b) return;
    if (b.dataset.si) this.elige(Number(b.dataset.si));
    else if ('sv' in b.dataset) this.elige(null);
    else if (b.dataset.so) { this.orden = b.dataset.so as 'fuertes' | 'cerca'; this.seg(); }
    else if ('sm' in b.dataset) { this.todos = true; this.seg(); }
    // Con otra capa puesta, la lista de incendios no va.
    else if (b.dataset.kc) { this.uno = null; this.dibuja(); }
  }
  private elige(id: number | null) {
    const f = this.s?.x.find((q) => q.id === id) ?? null;
    this.uno = f?.id ?? null;
    this.dibuja();
    this.mapa.ir(f);
    if (f) this.host.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  private tocan(l: Lugar, km: number, capa: string) {
    if (capa === 'seg' && this.s) {
      if (this.uno !== null) return;
      const f = this.s.x.map((q) => ({ q, d: distancia(q, l) })).sort((a, b) => a.d - b.d)[0];
      if (f && f.d <= km) return this.elige(f.q.id);
    }
    this.toque = l;
    this.zona();
  }
  private seg() {
    const s = this.s, e = this.q('seg'), f = s?.x.find((q) => q.id === this.uno);
    e.hidden = this.mapa.actual !== 'seg';
    if (s && !e.hidden) e.innerHTML = f ? fichaHtml(f, this.lugar(), Date.now()) : listaHtml(s, this.orden, this.lugar(), this.todos, Date.now());
  }
  private pideSeg() {
    void pideIncendios().then((s) => {
      this.s = s;
      if (!s.x.some((q) => q.id === this.uno)) this.uno = null;
      this.dibuja();
    }).catch((e) => { if (e instanceof Armando) setTimeout(() => this.host.offsetParent && this.pideSeg(), 25_000); });
  }
  ver() {
    this.pideSeg();
    this.reloj ??= setInterval(() => { if (!document.hidden && this.host.offsetParent) this.pideSeg(); }, 5 * 60_000);
    void pideMapas().then((m) => { this.m = m; this.dibuja(); }).catch((e) => { if (e instanceof Armando) setTimeout(() => this.host.offsetParent && this.ver(), 25_000); });
    void pideClima().then((c) => { this.c = c; this.dibuja(); if (this.host.offsetParent) this.zona(); }).catch(() => undefined);
    this.dibuja();
    this.zona();
  }
  private dibuja() { if (this.host.offsetParent && (this.m || this.c || this.s)) { this.mapa.ver(); this.seg(); this.mapa.marcas(this.lugar(), this.toque); } }
  private zona() {
    const l = this.toque ?? this.lugar(), z = this.q('zona'), n = ++this.vez;
    this.mapa.marcas(this.lugar(), this.toque);
    if (!l) { z.innerHTML = '<p class="ini-sub">Elegí tu zona arriba, o tocá el mapa.</p>'; return; }
    if (!z.childElementCount) z.innerHTML = '<p class="ini-sub">Cargando…</p>';
    void pidePunto(l).then((p) => { if (n === this.vez) z.innerHTML = this.html(p, l); }).catch((e) => { if (n === this.vez) z.innerHTML = `<p class="ini-sub">${porQue(e)}</p>`; });
    void Promise.all([pideJson<ClimaResponse>('/api/clima'), pideJson<HistoriaPunto>(`/api/clima/historia?lat=${l.lat.toFixed(2)}&lon=${l.lon.toFixed(2)}`)]).then(([c, h]) => { if (n === this.vez) this.q('nina').innerHTML = ninaHtml(c, h); }).catch(() => undefined);
  }
  private html(p: PuntoCampo, l: Lugar): string {
    const now = Date.now(), ds = fwiDias(p, now), hoy = ds[0], out: string[] = [];
    if (this.toque) out.push(`<p class="ini-sub">Es el lugar que tocaste en el mapa. ${this.lugar() ? '<button type="button" class="hi-v" data-fv>Volver a mi zona</button>' : ''}</p>`);
    if (hoy) {
      const peor = ds.reduce((a, b) => (b.v > a.v ? b : a)), k = nivelFwi(hoy.v);
      out.push(`<div class="ca-h" style="--c:${COL_FWI[k]}"><span>Peligro de incendio ${nombreDia(hoy.dia, now).toLowerCase()}</span><b>${nivel(hoy.v)}</b>${peor !== hoy && nivelFwi(peor.v) > k ? `<em>El peor día: ${nombreDia(peor.dia, now).toLowerCase()}, ${nivel(peor.v).toLowerCase()}</em>` : ''}</div>
      <ul class="ca-d">${ds.map((d) => `<li><span>${nombreDia(d.dia, now)}</span><i style="background:${COL_FWI[nivelFwi(d.v)]};height:${12 + nivelFwi(d.v) * 8}px"></i><b>${nivel(d.v)}</b>${nivelFwi(d.hi) > nivelFwi(d.v) ? `<em>hasta ${nivel(d.hi).toLowerCase()}</em>` : ''}</li>`).join('')}</ul>`);
    }
    const t30 = tabla(p.modelos, treinta, now), t2 = tabla(p.modelos, casiTreinta, now), hay = (t: typeof t30) => t.some((d) => d.c.some((c) => c && c.si)), g = giro(p.modelos, now);
    out.push('<h3>A qué horas corre más el fuego</h3>');
    if (hay(t2)) out.push(tablaHtml(t2, now, 'mal', `Horas con dos de estas tres: 30° o más, humedad de 30 % o menos, viento de 30 km/h o más. El número es en cuántos modelos pasa.${hay(t30) ? ` <b>Las tres juntas: ${t30.flatMap((d) => d.c.filter((c) => c && c.si).slice(0, 1).map((c) => `${nombreDia(d.dia, now).toLowerCase()} a las ${horaDe(c!.t)}`)).join(', ')}.</b>` : ''}`));
    else out.push('<p class="ini-sub">En los próximos 5 días, ningún modelo junta dos de estas tres: 30° o más, humedad de 30 % o menos y viento de 30 km/h o más.</p>');
    if (g) out.push(`<p class="nn-c ca-g"><b>El viento cambia de golpe</b> ${nombreDia(diaDe(g.t), now).toLowerCase()} cerca de las ${horaDe(g.t)}: del ${g.de} al ${g.a} (${g.n} de ${g.tot} modelos). Si hay un fuego, el costado pasa a ser el frente.</p>`);
    out.push('<h3>Sequía</h3>', this.sequia(p, l, now));
    return out.join('');
  }
  private sequia(p: PuntoCampo, l: Lugar, now: number): string {
    const s = diasSeco(p), f = falta(p, now), ll = lluviaQueViene(p, now), li: string[] = [], a = this.c && enLugar(abrir(this.c), l.lon, l.lat);
    if (s) li.push(`<li><span>Sin una lluvia de 5 mm</span><b>${s.tope ? 'Más de ' : ''}${s.n} ${s.n === 1 ? 'día' : 'días'}</b><em>${s.n < 5 ? 'Llovió hace poco' : s.n < 15 ? 'Es común' : 'La capa de arriba ya está seca'}</em></li>`);
    if (f) li.push(f.mm > f.normal * 0.1 ? `<li><span>Para volver a lo normal</span><b>Faltan ${f.mm} mm</b><em>En 90 días cayeron ${p.medida!.mm} y lo normal son ${f.normal}</em></li>` : `<li><span>Lluvia de 90 días</span><b>No falta agua</b><em>Cayeron ${p.medida!.mm} mm y lo normal son ${f.normal}</em></li>`);
    if (ll.length) { const xs = ll.map((q) => Math.round(q.mm)).sort((x, y) => x - y); li.push(`<li><span>Lluvia de los próximos 7 días</span><b>${xs[0] === xs.at(-1) ? xs[0] : `${xs[0]} a ${xs.at(-1)}`} mm</b><em>${f && f.mm > f.normal * 0.1 ? `Cubre ${xs.at(-1)! >= f.mm ? 'todo lo que falta, en el mejor caso' : `entre ${Math.round((100 * xs[0]) / f.mm)} y ${Math.round((100 * xs.at(-1)!) / f.mm)} % de lo que falta`}` : ll.map((q) => `${q.nombre} ${Math.round(q.mm)}`).join(' · ')}</em></li>`); }
    const filas = (a?.filas ?? []).filter(([k]) => k === 'campo' || k === 'suelo' || k === 'plantas' || k === 'fuegos');
    return `<ul class="hi-fi">${li.join('')}</ul>${filas.length ? `<div class="nn-c"><ul class="mc-fi">${filas.map(([, t, x, col]) => `<li><b>${t}</b><span>${col ? `<i style="background:${col}"></i>` : ''}${x}</span></li>`).join('')}</ul></div>` : ''}`;
  }
}
/** Qué dice la NOAA de La Niña que viene, y qué hizo La Niña en ese lugar. */
export function ninaHtml(c: ClimaResponse, h: HistoriaPunto): string {
  const x = c.chances?.x ?? [], ult = x.at(-1), max = x.reduce((a, b) => (b.nina > a.nina ? b : a), x[0]), fs = filasEnso(h);
  if (!fs.length) return '';
  const dice = !ult ? '' : max.nina >= 40 ? `La NOAA le da <b>${max.nina} % de chances a La Niña</b> para ${max.t}, lo más lejos que llega su pronóstico. Todavía no se sabe si va a ser débil o fuerte.` : `Por ahora la NOAA no espera La Niña: le da como mucho ${max.nina} % de chances, para ${max.t}.`;
  return `<h3>Si viene La Niña</h3><p class="oc-q">${dice}</p><p class="ini-sub">Esto pasó con la lluvia en este lugar las otras veces. Cada punto es un año: <i class="hi-p m"></i>llovió más que el promedio, <i class="hi-p"></i>llovió menos.</p><ul class="hi-en">${fs.map((f) => filaEnsoHtml(f, 'nina')).join('')}</ul>`;
}
