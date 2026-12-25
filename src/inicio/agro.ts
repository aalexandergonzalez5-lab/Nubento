/** Pestaña «Agro»: cuánta agua le queda a tu cultivo y cuántos días aguanta, y en qué horas coinciden los modelos para trabajar. */
import type { PuntoCampo } from '../../shared/campo.ts';
import { Armando, pidePunto, porQue, tablaHtml } from './campo-datos.ts';
import { COL_ITH, CULTIVOS, ITH_NIVEL, SUELOS, balance, cosechar, diaDe, diasAgro, duracion, helada, mediana, nivelIth, nombreDia, pulverizar, siembraTipica, tabla, type Balance, type IdCultivo, type IdSuelo } from './campo-texto.ts';
import type { Lugar } from './mapa-capas.ts';

const CLAVE = 'nb.agro', W = 340, H = 150, L = 30, B = 18, T = 8;
interface Guardado { id: IdCultivo; suelo: IdSuelo; siembra: Partial<Record<IdCultivo, string>> }
const lee = (): Guardado => {
  const d: Guardado = { id: 'soja', suelo: 'franco', siembra: {} };
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE) ?? '{}') as Partial<Guardado>;
    if (x.id && x.id in CULTIVOS) d.id = x.id;
    if (x.suelo && x.suelo in SUELOS) d.suelo = x.suelo;
    for (const [k, v] of Object.entries(x.siembra ?? {})) if (k in CULTIVOS && /^\d{4}-\d\d-\d\d$/.test(v)) d.siembra[k as IdCultivo] = v;
  } catch { /* de nuevo con lo de siempre */ }
  return d;
};

export class Agro {
  private host: HTMLElement;
  private lugar: () => Lugar | null;
  private g = lee();
  private p: PuntoCampo | null = null;
  private lat = 0;
  private de = '';
  private trabajo: 'pulverizar' | 'cosechar' = 'pulverizar';

  constructor(host: HTMLElement, lugar: () => Lugar | null) {
    this.host = host;
    this.lugar = lugar;
    host.innerHTML = '<h2>Agro</h2><div class="mc-ca" role="group" aria-label="Qué cultivo"></div><div class="ca-se"></div><div data-a="agua" aria-live="polite"></div><div data-a="resto"></div>';
    host.addEventListener('click', (e) => {
      const d = (e.target as HTMLElement).closest<HTMLElement>('button')?.dataset;
      if (d?.ac) this.g.id = d.ac as IdCultivo;
      else if (d?.as) this.g.suelo = d.as as IdSuelo;
      else if (d?.at) { this.trabajo = d.at as Agro['trabajo']; this.resto(); return; }
      else return;
      this.guarda();
    });
    host.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.type !== 'date' || !/^\d{4}-\d\d-\d\d$/.test(t.value) || t.value > diaDe(Date.now())) return this.pinta();
      this.g.siembra[this.g.id] = t.value;
      this.guarda();
    });
  }
  private q = (k: string) => this.host.querySelector<HTMLElement>(`[data-a="${k}"]`)!;
  private guarda() {
    try { localStorage.setItem(CLAVE, JSON.stringify(this.g)); } catch { /* sin permiso: vale hasta cerrar */ }
    this.pinta();
  }
  ver() {
    const l = this.lugar();
    this.pinta();
    if (!l) { this.q('agua').innerHTML = '<p class="ini-sub">Elegí tu zona arriba para ver los datos de tu campo.</p>'; return; }
    const de = `${l.lat.toFixed(2)},${l.lon.toFixed(2)}`;
    if (this.de !== de) { this.p = null; this.q('agua').innerHTML = '<p class="ini-sub">Cargando…</p>'; this.q('resto').innerHTML = ''; }
    this.de = de;
    void pidePunto(l).then((p) => { if (this.de === de) { this.p = p; this.lat = l.lat; this.pinta(); this.resto(); } }).catch((e) => {
      if (this.de !== de) return;
      this.q('agua').innerHTML = `<p class="ini-sub">${porQue(e)}</p>`;
      if (e instanceof Armando) setTimeout(() => this.host.offsetParent && this.ver(), 25_000);
    });
  }
  private pinta() {
    const { id, suelo } = this.g, now = Date.now(), c = CULTIVOS[id], si = this.g.siembra[id] ?? (id === 'pastura' ? '' : siembraTipica(id, now));
    this.host.querySelector('.mc-ca')!.innerHTML = (Object.keys(CULTIVOS) as IdCultivo[]).map((k) => `<button type="button" data-ac="${k}" aria-pressed="${k === id}">${CULTIVOS[k].n}</button>`).join('');
    this.host.querySelector('.ca-se')!.innerHTML = `${id === 'pastura' ? '' : `<label>Sembrado el <input type="date" value="${si}" max="${diaDe(now)}"></label>`}<div role="group" aria-label="Tu suelo">${(Object.keys(SUELOS) as IdSuelo[]).map((k) => `<button type="button" data-as="${k}" aria-pressed="${k === suelo}">${SUELOS[k][0]}</button>`).join('')}</div>`;
    if (!this.p) return;
    const edad = (Date.parse(diaDe(now)) - Date.parse(si)) / 86400_000;
    if (id !== 'pastura' && edad > duracion(c)) { this.q('agua').innerHTML = `<p class="nn-c">Con esa fecha, el ${c.n.toLowerCase()} ya estaría cosechado: pasaron ${edad} días y dura unos ${duracion(c)}. Cambiá la fecha de siembra o elegí otro cultivo.</p>`; return; }
    const b = balance(this.p, id, si, suelo, this.lat, now);
    this.q('agua').innerHTML = b ? aguaHtml(b, id, now) : '<p class="ini-sub">Todavía no hay datos de los meses anteriores.</p>';
  }
  private resto() {
    if (!this.p) return;
    const now = Date.now(), p = this.p, ds = diasAgro(p, now), mx = Math.max(10, ...ds.flatMap((d) => d.mm)), T2 = this.trabajo, n = p.modelos.map((m) => m.nombre);
    const t = tabla(p.modelos, T2 === 'pulverizar' ? pulverizar : cosechar, now);
    this.q('resto').innerHTML = `<h3>Lluvia que viene</h3><p class="ini-sub">Cada barra es un modelo (${n.join(', ')}). Si se parecen, es más confiable.</p>
    <ul class="ca-ll">${ds.map((d) => `<li><span>${nombreDia(d.dia, now)}</span><p aria-hidden="true">${d.mm.map((v) => `<i style="width:${Math.max(1, (100 * v) / mx).toFixed(0)}%"></i>`).join('')}</p><b>${rango(d.mm)}</b></li>`).join('')}</ul>
    <h3>Cuándo trabajar</h3><div class="mc-di" role="group" aria-label="Qué trabajo"><button type="button" data-at="pulverizar" aria-pressed="${T2 === 'pulverizar'}">Pulverizar</button><button type="button" data-at="cosechar" aria-pressed="${T2 === 'cosechar'}">Cosechar</button></div>
    ${tablaHtml(t, now, 'bien', T2 === 'pulverizar' ? 'En cuántos modelos se dan las condiciones: viento de 4 a 15 km/h, sin lluvia y Delta T entre 2 y 8, para que la gota no se seque ni quede flotando.' : 'En cuántos modelos se dan las condiciones: humedad de 60 % o menos y sin lluvia.')}
    <h3>Animales, heladas y hongos</h3><table class="ca-r"><thead><tr><th></th><th>Calor para vacas</th><th>Mínima</th><th>Hoja mojada</th></tr></thead><tbody>${ds.map((d) => `<tr><th scope="row">${nombreDia(d.dia, now)}</th><td><i style="background:${COL_ITH[nivelIth(d.ith)]}"></i>${ITH_NIVEL[nivelIth(d.ith)]}${nivelIth(d.ith) && !d.alivio ? '<em>y sin alivio de noche</em>' : ''}</td><td>${Math.round(d.tn)}°${helada(d.tn) ? `<em>${helada(d.tn)}</em>` : ''}</td><td>${Math.round(d.hoja)} h${d.hoja >= 10 ? '<em>favorece hongos</em>' : ''}</td></tr>`).join('')}</tbody></table>
    <details class="ca-c"><summary>Cómo se calcula</summary><p>El agua del suelo es el balance de la FAO (cuaderno 56): entra la lluvia y sale lo que usa la planta según su edad y la temperatura (Hargreaves). La lluvia de los últimos cuatro meses es la que calculó el ECMWF, corregida con la medida en estaciones (NOAA). Las etapas son promedios: un ciclo corto o largo las corre.</p><p>El calor para vacas junta temperatura y humedad (índice ITH). Hoja mojada: horas con 90 % de humedad o más, o con lluvia. Delta T compara la temperatura con la del bulbo húmedo.</p><p>Son estimaciones de Nubento para cuadros de unos 25 km. No conocen tu lote ni reemplazan a tu ingeniero agrónomo.</p></details>`;
  }
}
const rango = (x: number[]) => { const a = Math.round(Math.min(...x)), b = Math.round(Math.max(...x)); return b === 0 ? 'Nada' : a === b ? `${a} mm` : `${a} a ${b} mm`; };

export function aguaHtml(b: Balance, id: IdCultivo, now: number): string {
  const c = CULTIVOS[id], hoy = b.antes.at(-1)![1], fin = b.viene.filter((m) => m.x.length >= 5).map((m) => m.x.at(-1)![1]), n = b.aguanta, col = n === 0 ? '#d8352a' : n !== null && n < 7 ? '#f08a24' : '#4c9f70';
  const tu = id === 'pastura' ? 'Tu pastura' : `Tu ${c.n.toLowerCase()}`, cuando = b.critico === 'ahora' ? `Está en su momento más delicado, ${c.que}: la falta de agua ahora es la que más kilos saca.` : b.critico === 'antes' ? `Su momento más delicado, ${c.que}, empieza en unos ${c.critico![0] - b.edad} días.` : b.critico === 'pasado' ? 'Ya pasó su momento más delicado.' : '';
  const f = fin.length ? mediana(fin) : null, va = f === null ? '' : `En una semana quedaría en ${Math.min(...fin) === Math.max(...fin) ? `${fin[0]} %` : `${Math.min(...fin)} a ${Math.max(...fin)} %`}, según el modelo.`;
  return `<div class="ca-h" style="--c:${col}"><span>${tu}, si no lloviera más</span><b>${n === 0 ? 'Ya le falta agua' : n === null ? 'Aguanta más de 60 días' : `Aguanta ${n} ${n === 1 ? 'día' : 'días'}`}</b><em>${id === 'pastura' ? '' : `${b.edad} días desde la siembra. `}${cuando}</em></div>
  <h3>Agua en el suelo</h3><p class="ini-sub">Hoy queda ${hoy} % de la que entra. ${va}</p>${dibujoAgua(b, now)}`;
}
function dibujoAgua(b: Balance, now: number): string {
  const an = b.antes.slice(-60), dias = Math.max(0, ...b.viene.map((m) => m.x.length)), tot = an.length + dias, x = (k: number) => L + 4 + (k / Math.max(1, tot - 1)) * (W - L - 10), y = (v: number) => T + (1 - v / 100) * (H - T - B), pt = (k: number, v: number) => `${x(k).toFixed(1)} ${y(v).toFixed(1)}`;
  const k0 = an.length - 1, v0 = an[k0][1], hi: string[] = [], lo: string[] = [];
  for (let d = 0; d < dias; d++) { const vs = b.viene.flatMap((m) => m.x[d]?.[1] ?? []); hi.push(pt(k0 + 1 + d, Math.max(...vs))); lo.unshift(pt(k0 + 1 + d, Math.min(...vs))); }
  let s = [0, 50, 100].map((v) => `<path d="M${L} ${y(v)}H${W}" class="${v ? 'oc-r' : 'oc-0'}"/><text x="${L - 5}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`).join('');
  s += `<rect x="${L}" y="${y(b.corte).toFixed(1)}" width="${W - L}" height="${(y(0) - y(b.corte)).toFixed(1)}" class="ca-fa"/><text x="${L + 5}" y="${(y(0) - 6).toFixed(1)}">Le falta agua</text>`;
  s += `<path d="M${an.map((q, k) => pt(k, q[1])).join('L')}" class="ca-li"/>`;
  if (dias) s += `<path d="M${pt(k0, v0)}L${hi.join('L')}L${lo.join('L')}Z" class="ca-ab"/>${b.viene.map((m) => `<path d="M${pt(k0, v0)}${m.x.map((q, k) => `L${pt(k0 + 1 + k, q[1])}`).join('')}" class="ca-mo"/>`).join('')}`;
  s += `<path d="M${x(k0).toFixed(1)} ${T}V${H - B}" class="oc-co"/><text x="${x(k0).toFixed(1)}" y="${H - 4}" text-anchor="middle">Hoy</text><text x="${L + 4}" y="${H - 4}">${nombreDia(an[0][0], now).split(' ')[1] ?? ''}/${Number(an[0][0].slice(5, 7))}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="oc-svg" style="cursor:default" role="img" aria-label="Agua en el suelo de los últimos dos meses y la semana que viene">${s}</svg><p class="oc-ley"><span><i style="background:#2f7de1"></i>Hasta hoy</span><span><i style="background:#a855f7;opacity:.6"></i>Lo que viene, con cada modelo</span></p>`;
}
