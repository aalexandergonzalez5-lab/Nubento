/** Lo que se lee del seguimiento de incendios (/api/incendios): la lista, la ficha de cada uno y su gráfico. */
import type { EstadoFuego, Incendio, IncendiosResponse } from '../../shared/incendios.ts';
import type { Lugar } from './mapa-capas.ts';

const MIN = 60_000, HORA = 60 * MIN, AR = 3 * HORA;
export const ESTADO: Record<EstadoFuego, { t: string; que: string; c: string }> = {
  crece: { t: 'Crece', que: 'En la última hora larga bastante más calor que antes.', c: '#ff3b1f' },
  sigue: { t: 'Sigue igual', que: 'El calor es parecido al de las horas anteriores.', c: '#ff8a1f' },
  baja: { t: 'Baja', que: 'Larga bastante menos calor que antes. No quiere decir que esté controlado.', c: '#ffd23f' },
  nubes: { t: 'Tapado por nubes', que: 'Hay nubes encima: por ahora no se sabe cómo sigue.', c: '#c9d3e0' },
  sin: { t: 'Ya no se ve', que: 'El satélite no ve calor hace más de una hora. Puede seguir un fuego chico que no alcanza a ver.', c: '#8a93a1' },
};
const RUMBO = ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'];
const rumbo = (a: Lugar, b: Lugar) => RUMBO[Math.round(((Math.atan2((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180) / Math.PI + 360) / 45) % 8];
export const distancia = (a: Lugar, b: Lugar) => Math.hypot((a.lon - b.lon) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180), a.lat - b.lat) * 111.2;
/** Qué tan fuerte es, en palabras (criterio de Nubento, con la potencia que mide el satélite). */
export const fuerza = (mw: number) => (mw < 1 ? 'Sin medir' : mw < 50 ? 'Baja' : mw < 200 ? 'Media' : mw < 800 ? 'Alta' : 'Muy alta');
export const hace = (ms: number) => { const m = Math.max(0, Math.round(ms / MIN)); return m < 60 ? `hace ${m} min` : m < 2 * 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`; };
const desde = (f: Incendio, now: number) => hace(now - f.ini).replace('hace', f.antes ? 'hace más de' : 'hace');
export const reloj = (t: number) => new Date(t - AR).toISOString().slice(11, 16);
export const tamano = (km: number) => (km <= 3 ? 'Menos de 3 km' : `Unos ${km} km`);

/** Los que se ven o están tapados primero; al final, los que ya no se ven. */
export function ordenar(r: IncendiosResponse, orden: 'fuertes' | 'cerca', l: Lugar | null): { vivos: Incendio[]; ya: Incendio[] } {
  const xs = orden === 'cerca' && l ? [...r.x].sort((a, b) => distancia(a, l) - distancia(b, l)) : [...r.x].sort((a, b) => (b.estado === 'nubes' ? b.max / 3 : b.mw) - (a.estado === 'nubes' ? a.max / 3 : a.mw));
  return { vivos: xs.filter((f) => f.estado !== 'sin'), ya: xs.filter((f) => f.estado === 'sin') };
}
const chapa = (e: EstadoFuego) => `<span class="se-e"><i style="background:${ESTADO[e].c}"></i>${ESTADO[e].t}</span>`;
const lejos = (f: Lugar, l: Lugar | null) => { if (!l) return ''; const d = distancia(f, l); return d < 5 ? 'En tu zona' : `A ${Math.round(d)} km de tu zona, al ${rumbo(l, f)}`; };
const fila = (f: Incendio, l: Lugar | null, now: number) => `<li><button type="button" data-si="${f.id}"><b>${f.lugar}</b>${chapa(f.estado)}<em>${f.estado === 'sin' ? `Último calor ${hace(now - f.ult)}` : `Empezó ${desde(f, now)}`}${l ? `. ${lejos(f, l)}` : ''}</em></button></li>`;

export function listaHtml(r: IncendiosResponse, orden: 'fuertes' | 'cerca', l: Lugar | null, todos: boolean, now: number): string {
  const { vivos, ya } = ordenar(r, orden, l), n = todos ? vivos.length : 6;
  const cerca = l && ordenar(r, 'cerca', l).vivos[0], d = cerca && distancia(cerca, l);
  return `${!l ? '' : `<p class="oc-q">${cerca && d! <= 150 ? `El más cercano a tu zona está ${d! < 5 ? 'ahí mismo' : `a ${Math.round(d!)} km, al ${rumbo(l, cerca)}`}: ${ESTADO[cerca.estado].t.toLowerCase()}.` : 'No se ve ninguno a menos de 150 km de tu zona.'}</p>`}
  ${vivos.length ? `<div class="mc-di" role="group" aria-label="Orden">${([['fuertes', 'Más fuertes'], ['cerca', 'Más cerca']] as const).map(([k, t]) => (k === 'cerca' && !l ? '' : `<button type="button" data-so="${k}" aria-pressed="${k === orden}">${t}</button>`)).join('')}</div>
  <ul class="se-l">${vivos.slice(0, n).map((f) => fila(f, l, now)).join('')}</ul>${vivos.length > n ? `<button type="button" class="hi-v" data-sm>Ver los ${vivos.length}</button>` : ''}` : '<p class="ini-sub">Ahora el satélite no ve ningún incendio en la región.</p>'}
  ${ya.length ? `<details class="ca-c"><summary>Ya no se ven (${ya.length})</summary><ul class="se-l">${ya.map((f) => fila(f, l, now)).join('')}</ul></details>` : ''}`;
}

const W = 340, H = 110;
/** Una barra por media hora; las de nubes van rayadas: no es que no haya fuego, es que no se ve. */
export function curvaSvg(f: Incendio): string {
  const c = f.curva, t0 = c[0][0], n = Math.max(6, (c.at(-1)![0] - t0) / (30 * MIN) + 1), w = W / n, max = Math.max(1, ...c.map((q) => q[1] ?? 0)), pico = c.reduce((a, b) => ((b[1] ?? 0) > (a[1] ?? 0) ? b : a));
  const bs = c.map(([t, v]) => { const x = ((t - t0) / (30 * MIN)) * w, h = v === null ? H : v ? Math.max(2, (v / max) * H) : 0; return h ? `<rect x="${x.toFixed(1)}" y="${(18 + H - h).toFixed(1)}" width="${Math.max(1, w - 1.5).toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(3, w / 4).toFixed(1)}" fill="${v === null ? 'url(#se-n)' : '#f0601c'}"><title>${reloj(t)}: ${v === null ? 'tapado por nubes' : `${v} MW`}</title></rect>` : ''; }).join('');
  const px = ((pico[0] - t0) / (30 * MIN) + 0.5) * w, fin = t0 + n * 30 * MIN;
  return `<svg class="se-g" viewBox="0 0 ${W} ${H + 36}" role="img" aria-label="Calor de cada media hora. El máximo fue ${pico[1] ?? 0} MW a las ${reloj(pico[0])}."><defs><pattern id="se-n" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2" height="6" fill="#8a93a1" opacity=".4"/></pattern></defs>${bs}<path d="M0 ${18.5 + H}H${W}" stroke="currentColor" opacity=".3"/>
  ${pico[1] ? `<text x="${Math.min(W - 40, Math.max(40, px)).toFixed(0)}" y="12" text-anchor="middle" font-weight="700">${pico[1]} MW</text>` : ''}<text x="0" y="${H + 33}">${reloj(t0)}</text><text x="${W}" y="${H + 33}" text-anchor="end">${reloj(fin)}</text></svg>`;
}
export function fichaHtml(f: Incendio, l: Lugar | null, now: number): string {
  const h = f.humo, li = (t: string, b: string, e: string) => `<li><span>${t}</span><b>${b}</b><em>${e}</em></li>`, nubes = f.curva.some((q) => q[1] === null);
  return `<button type="button" class="hi-v" data-sv>Ver todos</button>
  <div class="ca-h" style="--c:${ESTADO[f.estado].c}"><span>${f.lugar}${l ? `. ${lejos(f, l)}` : ''}</span><b>${ESTADO[f.estado].t}</b><em>${ESTADO[f.estado].que}</em></div>
  <ul class="hi-fi se-f">${li('Se vio por primera vez', desde(f, now).replace(/^h/, 'H'), f.antes ? 'Ya estaba cuando empezamos a mirar' : `A las ${reloj(f.ini)}${now - f.ini > 20 * HORA ? ` del ${new Date(f.ini - AR).getUTCDate()}` : ''}`)}
  ${f.estado === 'sin' ? li('Último calor', hace(now - f.ult).replace(/^h/, 'H'), `A las ${reloj(f.ult)}`) : f.estado === 'nubes' ? '' : li('Fuerza ahora', fuerza(f.mw), f.mw ? `${f.mw} MW de calor (est.)` : 'Es muy chico o no se pudo medir')}
  ${li('De punta a punta', tamano(f.largo), 'Todo lo que se vio con calor en 24 horas')}
  ${li('Hacia dónde avanzó', f.avanza ? `Al ${f.avanza.rumbo}` : 'No se nota', f.avanza ? `Unos ${f.avanza.km} km en las últimas horas` : 'Con el satélite no se ve que se haya corrido')}
  ${h && h.length > 1 ? li('Hacia dónde iría el humo', `Al ${rumbo({ lon: h[0][0], lat: h[0][1] }, { lon: h[1][0], lat: h[1][1] })}`, 'En las próximas 3 horas, según el viento del modelo') : ''}</ul>
  <h3>Cuánto calor larga</h3>${nubes ? '<p class="ini-sub">Rayado: había nubes y no se veía.</p>' : ''}${curvaSvg(f)}`;
}
export const LEY_SEG = `<p class="se-y">${(['crece', 'sigue', 'baja', 'nubes', 'sin'] as const).map((k) => chapa(k)).join('')}</p>`;
export const leyUno = (humo: boolean) => `<p class="se-y"><span class="se-e"><i style="background:#ffe14d"></i>Con calor ahora</span><span class="se-e"><i style="background:#ff6a1f"></i>Hace unas horas</span><span class="se-e"><i style="background:#8f1d14"></i>Más viejo</span>${humo ? '<span class="se-e"><i style="background:#ebeef5"></i>Humo, 12 horas</span>' : ''}</p>`;
