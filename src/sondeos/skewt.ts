/** Diagrama Skew-T: temperatura, punto de rocío, la parcela y el viento, de 1050 a 100 hPa. */
import { nubes } from '../../shared/sondeo-analisis.ts';
import { bulbo, cuentas, enP, saturado, type Cuentas } from '../../shared/sondeo-calc.ts';
import type { PerfilResponse } from '../../shared/sondeos.ts';
import { grafico, graficos } from './graficos.ts';
import { n0, n1 } from '../inicio/texto.ts';

/** Márgenes: a la izquierda, alturas y presiones; a la derecha, LCL/LFC/EL y el viento. Adentro, solo las curvas. */
const W = 414, H = 520, L = 52, R = 74, T = 8, B = 22;
const P0 = 1050, P1 = 100, T0 = -40, T1 = 45;
const y = (p: number) => T + ((H - T - B) * Math.log(p / P1)) / Math.log(P0 / P1);
/** Inclinación: a 100 hPa las isotermas quedan corridas casi un ancho entero. */
const SK = (W - L - R) * 0.95;
const x = (t: number, p: number) => L + ((W - L - R) * (t - T0)) / (T1 - T0) + (SK * (y(P0) - y(p))) / (y(P0) - y(P1));
const f = (n: number) => n.toFixed(1);
const linea = (q: { p: number; t: number }[]) => q.map((a, i) => `${i ? 'L' : 'M'}${f(x(a.t, a.p))} ${f(y(a.p))}`).join('');
const PS = Array.from({ length: 48 }, (_, i) => P0 * (P1 / P0) ** (i / 47));

let fondo = '';
function armarFondo() {
  const iso: string[] = [], seca: string[] = [], hum: string[] = [], mez: string[] = [];
  for (let t = -110; t <= 40; t += 10) iso.push(`<path d="${linea([{ p: P0, t }, { p: P1, t }])}" class="i${t === 0 ? ' z' : ''}"/>`);
  for (let th = -30; th <= 170; th += 20) seca.push(linea(PS.map((p) => ({ p, t: (th + 273.15) * (p / 1000) ** 0.2854 - 273.15 }))));
  for (let t = -10; t <= 35; t += 5) {
    let k = t + 273.15, a = 1000;
    hum.push(linea(PS.filter((p) => p <= 1000 && p > 180).map((p) => { k = saturado(k, a, p); a = p; return { p, t: k - 273.15 }; })));
  }
  for (const w of [2, 5, 10, 20]) {
    const td = (p: number) => { const l = Math.log(((w / 1000) * p) / (0.622 + w / 1000) / 6.112); return (243.5 * l) / (17.67 - l); };
    mez.push(linea([P0, 900, 800, 700, 600].map((p) => ({ p, t: td(p) }))));
  }
  return `<g class="sk-f">${iso.join('')}<path d="${seca.join('')}" class="s"/><path d="${hum.join('')}" class="h"/><path d="${mez.join('')}" class="m"/></g>`;
}

/** Barba de viento (nudos). En el hemisferio sur las plumas van del otro lado: apuntan a la baja presión. */
function barba(px: number, py: number, dir: number, ms: number): string {
  let k = Math.round(ms / 0.514444 / 5) * 5;
  if (k < 5) return `<circle cx="${px}" cy="${f(py)}" r="2.2"/>`;
  const a = (dir * Math.PI) / 180, sx = Math.sin(a), sy = -Math.cos(a), nx = sy, ny = -sx, LG = 19;
  let d = `M${px} ${f(py)}L${f(px + sx * LG)} ${f(py + sy * LG)}`, pos = LG, lleno = '';
  const pt = (s: number, n: number) => `${f(px + sx * s + nx * n)} ${f(py + sy * s + ny * n)}`;
  for (; k >= 50; k -= 50, pos -= 5) lleno += `M${pt(pos, 0)}L${pt(pos - 1.5, 8)}L${pt(pos - 4.5, 0)}Z`;
  if (pos === LG && k === 5) pos -= 3;
  for (; k >= 10; k -= 10, pos -= 3) d += `M${pt(pos, 0)}L${pt(pos + 2, 8)}`;
  if (k >= 5) d += `M${pt(pos, 0)}L${pt(pos + 1, 4.5)}`;
  return `<path d="${d}"/>${lleno ? `<path d="${lleno}" class="ll"/>` : ''}`;
}

/** Qué aire que sube se dibuja: el de los 100 hPa más bajos mezclado, el del suelo o el más inestable. */
export type Cual = 'mez' | 'sup' | 'mas';
let cual: Cual = 'mez';
export const parcelaElegida = () => cual;
let ultimo: PerfilResponse | null = null;
export const perfilEnPantalla = () => ultimo;
/** Botones de la parcela: cambia el dibujo sin rearmar el panel. */
export function elegirParcela(b: HTMLElement, q: Cual) {
  cual = q;
  for (const x of b.parentElement!.children) x.setAttribute('aria-pressed', String(x === b));
  const svg = b.closest('.sk-ficha')?.querySelector('[data-sk]');
  if (!svg || !ultimo) return;
  const { c, svg: nuevo } = dibujar(ultimo), g = graficos(ultimo, c, c[q])[0];
  svg.outerHTML = nuevo;
  // El otro dibujo que depende de qué aire sube.
  const fig = document.querySelector('[data-gr="fuerza"]');
  if (fig && g?.id === 'fuerza') fig.outerHTML = grafico(g);
}

const memo = new WeakMap<PerfilResponse, { c: Cuentas; svg: string; q: Cual }>();
export function dibujar(d: PerfilResponse): { c: Cuentas; svg: string } {
  ultimo = d;
  const hit = memo.get(d);
  if (hit?.q === cual) return hit;
  const c = hit?.c ?? cuentas(d.sondeo.niveles), pa = c[cual], ps = c.perfil.filter((q) => q.p >= P1);
  fondo ||= armarFondo();
  const cam = pa?.camino.filter((q) => q.p >= P1) ?? [];
  // Área entre la parcela y el ambiente: energía (CAPE) y tapa (CIN).
  const area = (sig: 1 | -1) => {
    if (!pa || pa.pLfc === null) return '';
    let s = '';
    for (let i = 1; i < cam.length; i++) {
      const a = cam[i - 1], b = cam[i], ea = enP(ps, a.p, 't'), eb = enP(ps, b.p, 't'), va = ps.find((q) => q.p === a.p)?.tv, vb = ps.find((q) => q.p === b.p)?.tv;
      if (ea === null || eb === null || va === undefined || vb === undefined) continue;
      const dif = (a.tv - va + b.tv - vb) / 2, arriba = b.p < pa.pLfc!;
      if (sig === 1 ? dif > 0 && b.p < pa.pLcl : dif < 0 && !arriba) s += `M${f(x(ea, a.p))} ${f(y(a.p))}L${f(x(a.t, a.p))} ${f(y(a.p))}L${f(x(b.t, b.p))} ${f(y(b.p))}L${f(x(eb, b.p))} ${f(y(b.p))}Z`;
    }
    return s;
  };
  // Una barba cada unos 16 px, para que no se pisen.
  let ant = -99;
  const barbas = d.sondeo.niveles.filter((n) => n.dir !== null && n.p >= P1 && n.p <= ps[0]?.p).sort((a, b) => a.p - b.p).map((n) => {
    if (y(n.p) - ant < 16) return '';
    ant = y(n.p);
    return barba(W - 19, ant, n.dir!, n.v!);
  }).join('');
  const presiones = [1000, 850, 700, 500, 400, 300, 200, 150, 100];
  // Las marcas van afuera del dibujo. Si dos quedan pegadas, se separan los nombres y una rayita dice de cuál es cada uno.
  const ms = pa && pa.cape >= 100 ? ([['EL', pa.pEl], ['LFC', pa.pLfc], ['LCL', pa.pLcl]] as [string, number | null][]).flatMap(([t, p]) => (p === null || p < P1 ? [] : [{ t, y: y(p), ty: y(p) }])) : [];
  for (let i = 1; i < ms.length; i++) ms[i].ty = Math.max(ms[i].ty, ms[i - 1].ty + 11);
  const sobra = (ms.at(-1)?.ty ?? 0) - (H - B - 2);
  if (sobra > 0) for (let i = ms.length - 1, tope = H - B - 2; i >= 0; i--, tope -= 11) ms[i].ty = Math.min(ms[i].ty, tope);
  const marcas = ms.map((m) => `<g class="sk-m"><path d="M${W - R - 5} ${f(m.y)}H${W - R + 2}L${W - R + 5} ${f(m.ty)}"/><text x="${W - R + 7}" y="${f(m.ty + 3.4)}">${m.t}</text></g>`).join('');
  // Donde el aire estaba casi saturado: un borde celeste, de abajo a arriba de cada capa.
  const enZ = (z: number) => ps.find((q) => q.z >= z)?.p;
  const capas = nubes(c).map(([a, b]) => { const p0 = enZ(a * 1000), p1 = enZ(b * 1000 - 1); return p0 && p1 ? `<rect x="${L + 1}" y="${f(y(p1))}" width="5" height="${f(Math.max(2, y(p0) - y(p1)))}" class="sk-nb"/>` : ''; }).join('');
  // Alturas sobre el suelo.
  const kms = [1, 3, 6, 9, 12, 15].map((k) => { const q = ps.find((a) => a.z >= k * 1000); return q ? `<g class="sk-km"><path d="M${L - 4} ${f(y(q.p))}h4"/><text x="1" y="${f(y(q.p) + 3)}">${k} km</text></g>` : ''; }).join('');
  const ini = ps[0], alt = ini ? `Skew-T: en superficie ${n1(ini.t)} °C y punto de rocío ${n1(ini.td)} °C` : 'Skew-T';
  const svg = `<svg viewBox="0 0 ${W} ${H}" class="sk" data-sk="" role="img" aria-label="${alt}">
    <defs><clipPath id="sk-c"><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/></clipPath></defs>
    <g clip-path="url(#sk-c)">${fondo}<path d="${area(1)}" class="sk-e"/><path d="${area(-1)}" class="sk-n"/>
      <path d="${linea(ps.filter((q) => q.p >= 300).map((q) => ({ p: q.p, t: bulbo(q.t, q.td, q.p) })))}" class="sk-w"/><path d="${linea(cam)}" class="sk-p"/><path d="${linea(ps.map((q) => ({ p: q.p, t: q.td })))}" class="sk-d"/><path d="${linea(ps)}" class="sk-t"/>${capas}</g>
    ${presiones.map((p) => `<path d="M${L} ${f(y(p))}H${W - R}" class="sk-l"/><text x="${L - 6}" y="${f(y(p) + 3)}" text-anchor="end">${p}</text>`).join('')}
    ${[-40, -20, 0, 20, 40].map((t) => `<text x="${f(x(t, P0))}" y="${H - 8}" text-anchor="middle">${t}°</text>`).join('')}
    <rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" class="sk-b"/>
    ${kms}
    ${marcas}
    <g class="sk-v">${barbas}</g>
    <g data-sk-cur="" hidden=""><path class="sk-cl"/><circle r="4" class="sk-ct"/><circle r="4" class="sk-cd"/></g></svg>`;
  const out = { c, svg, q: cual };
  memo.set(d, out);
  return out;
}

/** Dedo o mouse sobre el diagrama: los valores a esa altura. */
export function leerSkewt(svg: SVGSVGElement, clientY: number, d: PerfilResponse) {
  const { c } = dibujar(d), r = svg.getBoundingClientRect(), py = ((clientY - r.top) / r.height) * H;
  if (!c.perfil.length) return;
  const p = Math.max(Math.max(P1, c.perfil.at(-1)!.p), Math.min(c.perfil[0].p, P1 * (P0 / P1) ** ((py - T) / (H - T - B))));
  const t = enP(c.perfil, p, 't'), td = enP(c.perfil, p, 'td'), z = enP(c.perfil, p, 'z');
  if (t === null || td === null || z === null) return;
  const w = d.sondeo.niveles.filter((n) => n.dir !== null).reduce<{ d: number; dir: number; v: number } | null>((a, n) => { const q = Math.abs(Math.log(n.p / p)); return q < (a?.d ?? 0.06) ? { d: q, dir: n.dir!, v: n.v! } : a; }, null);
  const g = svg.querySelector<SVGGElement>('[data-sk-cur]')!;
  g.removeAttribute('hidden');
  g.querySelector('path')!.setAttribute('d', `M${L} ${f(y(p))}H${W - R}`);
  for (const [k, v] of [['.sk-ct', t], ['.sk-cd', td]] as const) {
    const o = g.querySelector(k)!;
    o.setAttribute('cx', f(x(v, p)));
    o.setAttribute('cy', f(y(p)));
  }
  const cel = [`${n0(p)} hPa`, `${n1((z + d.estacion.alt) / 1000)} km`, `${n1(t)}°`, `rocío ${n1(td)}°`, w ? `viento ${n0(w.v / 0.514444)} nudos, ${n0(w.dir)}°` : ''];
  svg.parentElement!.querySelector('[data-sk-lee]')!.textContent = cel.filter(Boolean).join(' · ');
}
