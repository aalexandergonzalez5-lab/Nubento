/** Gráfico de una estación: lo medido, lo previsto y los niveles de referencia. SVG, sin librerías. */
import { metros, type CurvaRio } from '../../shared/rios.ts';
import { esc } from '../ui/panel.ts';

const W = 340, H = 196, L = 34, R = 8, T = 10, B = 24;
const DAY = 86400_000;
const AR = 3 * 3600_000;
const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const COLOR = { 1: '#ca8a04', 2: '#f97316', 3: '#dc2626' } as const;

/** Escala del gráfico; los niveles muy lejos de la curva no se dibujan (se achataría): se nombran abajo. */
export function escala(c: CurvaRio) {
  const ts = [...c.medido.map((p) => p[0]), ...c.previsto.map((p) => p[0])];
  const vs = [...c.medido.map((p) => p[1]), ...c.previsto.flatMap((p) => [p[1], p[2], p[3]])];
  const lo = Math.min(...vs), hi = Math.max(...vs);
  const rango = Math.max(hi - lo, 0.5);
  const dentro = c.niveles.filter((n) => n.h >= lo - rango * 1.2 && n.h <= hi + rango * 1.2);
  let y0 = Math.min(lo, ...dentro.map((n) => n.h)), y1 = Math.max(hi, ...dentro.map((n) => n.h));
  const m = Math.max((y1 - y0) * 0.08, 0.1);
  y0 -= m;
  y1 += m;
  const t0 = Math.min(...ts), t1 = Math.max(...ts, t0 + 3600_000);
  return { x: (t: number) => L + ((t - t0) / (t1 - t0)) * (W - L - R), y: (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B), t0, t1, y0, y1, dentro };
}

const paso = (r: number) => [0.1, 0.2, 0.5, 1, 2, 5, 10].find((s) => r / s <= 5) ?? 20;

export function curvaSvg(c: CurvaRio, now: number): string {
  if (c.medido.length < 2) return '<p class="muted small">No hay mediciones suficientes para dibujar la curva.</p>';
  const s = escala(c);
  const f = (n: number) => n.toFixed(1);
  const linea = (ps: [number, number][]) => ps.map((p, i) => `${i ? 'L' : 'M'}${f(s.x(p[0]))} ${f(s.y(p[1]))}`).join('');
  const st = paso(s.y1 - s.y0);
  let grid = '';
  for (let v = Math.ceil(s.y0 / st) * st; v <= s.y1; v += st)
    grid += `<line x1="${L}" x2="${W - R}" y1="${f(s.y(v))}" y2="${f(s.y(v))}" class="rg"/><text x="${L - 5}" y="${f(s.y(v) + 3.5)}" text-anchor="end">${v.toFixed(st < 1 ? 1 : 0).replace('.', ',')}</text>`;
  // Marcas a la medianoche argentina, espaciadas para que entren.
  const dias = Math.max(1, Math.ceil((s.t1 - s.t0) / DAY / 6));
  let k = 0;
  for (let t = Math.ceil((s.t0 - AR) / DAY) * DAY + AR; t <= s.t1; t += DAY, k++) {
    if (k % dias) continue;
    const x = s.x(t);
    const d = new Date(t - AR);
    grid += `<line x1="${f(x)}" x2="${f(x)}" y1="${T}" y2="${H - B}" class="rg v"/>`;
    if (x > L + 8 && x < W - 22) grid += `<text x="${f(x)}" y="${H - 8}" text-anchor="middle">${DIA[d.getUTCDay()]} ${d.getUTCDate()}</text>`;
  }
  // Dos niveles iguales: queda el más grave. Muy juntos: el texto del de abajo va debajo de su línea.
  const vis = s.dentro.filter((n) => !s.dentro.some((o) => o.h === n.h && o.estado > n.estado));
  const dy = (n: CurvaRio['niveles'][number]) => (vis.some((o) => o.h > n.h && s.y(n.h) - s.y(o.h) < 13) ? 11 : -4);
  const niveles = vis
    .map((n) => `<line x1="${L}" x2="${W - R}" y1="${f(s.y(n.h))}" y2="${f(s.y(n.h))}" stroke="${COLOR[n.estado]}" class="rn"/><text x="${L + 4}" y="${f(s.y(n.h) + dy(n))}" class="rnt">${esc(n.nombre)} ${metros(n.h)}</text>`)
    .join('');
  const ult = c.medido.at(-1)!;
  const pr = c.previsto;
  const banda = pr.some((p) => p[3] - p[2] > 0.01) ? `<path d="${linea(pr.map((p) => [p[0], p[3]]))}${linea([...pr].reverse().map((p) => [p[0], p[2]])).replace('M', 'L')}Z" class="rb"/>` : '';
  const lejos = c.niveles.filter((n) => !s.dentro.includes(n));
  const xn = s.x(now);
  return `<div class="rio-graf">
    <p class="rio-leg"><span><i></i>Medido</span>${pr.length ? '<span><i class="p"></i>Pronóstico del INA</span>' : ''}<b data-rio-lee></b></p>
    <svg viewBox="0 0 ${W} ${H}" class="rio-svg" data-rio-graf="${esc(c.id)}" role="img" aria-label="Altura del río: de ${metros(c.medido[0][1])} a ${metros(ult[1])}">
      ${grid}${banda}${niveles}
      ${pr.length && xn > L && xn < W - R ? `<line x1="${f(xn)}" x2="${f(xn)}" y1="${T}" y2="${H - B}" class="ra"/>` : ''}
      <path d="${linea(c.medido)}" class="rm"/>
      ${pr.length ? `<path d="${linea([ult, ...pr.map((p): [number, number] => [p[0], p[1]])])}" class="rp"/>` : ''}
      <circle cx="${f(s.x(ult[0]))}" cy="${f(s.y(ult[1]))}" r="4" class="ru"/>
      <g data-rio-cur hidden><line y1="${T}" y2="${H - B}" class="ra"/><circle r="4.5" class="ru"/></g>
    </svg>
    ${lejos.length ? `<p class="muted small">Fuera del gráfico: ${lejos.map((n) => `${n.nombre.toLowerCase()} ${metros(n.h)}`).join(' · ')}.</p>` : ''}
  </div>`;
}

const cuando = (t: number) => {
  const d = new Date(t - AR);
  const z = (n: number) => String(n).padStart(2, '0');
  return `${DIA[d.getUTCDay()]} ${d.getUTCDate()} ${z(d.getUTCHours())}:${z(d.getUTCMinutes())}`;
};

/** Al pasar el dedo o el mouse por el gráfico: el valor de ese momento. */
export function leerEnGrafico(svg: SVGSVGElement, clientX: number, c: CurvaRio) {
  const s = escala(c);
  const r = svg.getBoundingClientRect();
  const x = ((clientX - r.left) / r.width) * W;
  const pts = [...c.medido.map((p) => ({ t: p[0], v: p[1], pr: '' })), ...c.previsto.map((p) => ({ t: p[0], v: p[1], pr: p[3] - p[2] > 0.01 ? ` (entre ${metros(p[2])} y ${metros(p[3])})` : ' previsto' }))];
  const b = pts.reduce((a, p) => (Math.abs(s.x(p.t) - x) < Math.abs(s.x(a.t) - x) ? p : a));
  const g = svg.querySelector<SVGGElement>('[data-rio-cur]')!;
  g.removeAttribute('hidden');
  g.querySelector('line')!.setAttribute('x1', String(s.x(b.t)));
  g.querySelector('line')!.setAttribute('x2', String(s.x(b.t)));
  g.querySelector('circle')!.setAttribute('cx', String(s.x(b.t)));
  g.querySelector('circle')!.setAttribute('cy', String(s.y(b.v)));
  svg.parentElement!.querySelector('[data-rio-lee]')!.textContent = `${cuando(b.t)} · ${metros(b.v)}${b.pr}`;
}
