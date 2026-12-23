/** El sondeo entero en una imagen horizontal de 1920×1490: los diagramas, las tablas, el análisis y, abajo, el mapa y un gráfico por pregunta. */
import fuente from '@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2?url';
import type { PerfilResponse } from '../../shared/sondeos.ts';
import { analizar, nubes, resumir } from '../../shared/sondeo-analisis.ts';
import { esc } from '../ui/panel.ts';
import { CAPAS, hodografa } from './hodografa.ts';
import { CLAVE_NIVELES, COLS_NIVEL, datosEstacion, FLECHA, filasNiveles, filasParcelas, grupos, resaltes } from './panel.ts';
import { SIGLAS, tipoDe } from '../../shared/sondeo-tipo.ts';
import { GH, graficos, GW } from './graficos.ts';
import { fotoDe, mapita, MH, MW } from './mapita.ts';
import { dibujar, parcelaElegida } from './skewt.ts';
import { COLOR_NIVEL } from './texto.ts';

const W = 1920, H = 1490;
/** Siempre en claro: se lee mejor impresa y en los chats. */
const TINTA = '#101a30', GRIS = '#56637a', LINEA = '#d5dcea';
const FONDO_RS = { hum: '#cfe6fb', seco: '#fdeeb8', viento: '#ffdcc2' } as const;
const PARCELA = { sup: 'del suelo', mez: 'mezclado', mas: 'más inestable' };

type O = { t?: number; p?: number; c?: string; a?: 'start' | 'middle' | 'end' };
const tx = (x: number, y: number, s: string, { t = 17, p = 400, c = TINTA, a = 'start' }: O = {}) => `<text x="${x}" y="${y}" style="font-size:${t}px;font-weight:${p};fill:${c}" text-anchor="${a}">${esc(s)}</text>`;
const raya = (x: number, y: number, w: number) => `<path d="M${x} ${y}h${w}" stroke="${LINEA}"/>`;
/** Un diagrama de la ficha, en su lugar y a su medida. */
const poner = (svg: string, x: number, y: number, w: number, h: number) => svg.replace('<svg ', `<svg x="${x}" y="${y}" width="${w}" height="${h}" style="width:${w}px;height:${h}px" `);
/** Las reglas de los diagramas que ya usa la página: así la imagen sale siempre igual. */
function reglas() {
  const out: string[] = [];
  for (const h of document.styleSheets) {
    try {
      for (const r of h.cssRules) if (r instanceof CSSStyleRule && /^\.(sk|ho)\b(?!-)/.test(r.selectorText)) out.push(r.cssText);
    } catch {
      // Una hoja de otro sitio no se puede leer: no es de estas.
    }
  }
  return out.join('');
}
async function letra() {
  const b = new Uint8Array(await (await fetch(fuente)).arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return `@font-face{font-family:Archivo;font-weight:100 900;src:url(data:font/woff2;base64,${btoa(s)}) format("woff2")}`;
}

/** Parte una frase en renglones de hasta `n` letras. */
export function renglones(s: string, n: number): string[] {
  const out = [''];
  for (const w of s.split(' ')) out.at(-1)!.length + w.length + 1 > n ? out.push(w) : (out[out.length - 1] += `${out.at(-1) ? ' ' : ''}${w}`);
  return out;
}

export function dibujarLamina(d: PerfilResponse, estilo: string, foto: string | null): string {
  const { c, svg } = dibujar(d), e = d.estacion, ho = hodografa(d, c), out: string[] = [];
  const clave = (x: number, y: number, xs: [string, string, string?][]) => { let q = x; return xs.map(([n, col, dash]) => { const r = `<path d="M${q} ${y - 6}h22" stroke="${col}" stroke-width="4"${dash ? ` stroke-dasharray="${dash}"` : ''}/>${tx(q + 28, y, n, { t: 16, c: GRIS })}`; q += 42 + n.length * 8.4; return r; }).join(''); };
  // Encabezado.
  out.push(`<rect width="${W}" height="92" fill="${TINTA}"/>`, tx(32, 44, e.nombre, { t: 34, p: 700, c: '#fff' }), tx(32, 74, datosEstacion(e, d.sondeo.t), { t: 18, c: '#c3cee2' }),
    tx(W - 32, 44, 'nubento.online', { t: 26, p: 700, c: '#fff', a: 'end' }), tx(W - 32, 74, `${new Date(d.sondeo.t).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'long' })}, ${new Date(d.sondeo.t).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', timeStyle: 'short', hour12: false })} de Argentina`, { t: 18, c: '#c3cee2', a: 'end' }));
  // Skew-T.
  out.push(tx(32, 128, 'Temperatura y humedad (Skew-T)', { t: 20, p: 700 }), poner(svg, 22, 138, 666, 888), clave(56, 1044, [['Temperatura', '#d1342b'], ['Rocío', '#0f8a6d'], ['Bulbo húmedo', '#64748b'], ...(nubes(c).length ? ([['Nubes', '#38bdf8']] as [string, string][]) : []), [`Aire que sube (${PARCELA[parcelaElegida()]})`, TINTA, '7 4']]));
  // Hodógrafa.
  const hx = 712, hw = 548, hh = 396;
  out.push(tx(hx, 128, 'Viento con la altura (hodógrafa, nudos)', { t: 20, p: 700 }), ho ? poner(ho, hx, 142, 432, hh) : tx(hx, 190, 'Este globo no mandó viento suficiente para dibujarla.', { c: GRIS }), clave(hx, 142 + hh + 26, CAPAS.map((n, i) => [n, ['#c2255c', '#b7791f', '#1c7ed6', '#6d28d9'][i]!])));
  // Peligro posible, en siglas.
  const tp = tipoDe(c);
  if (tp) {
    const bx = 1156, bw = 104, m = bx + bw / 2, [t1, t2] = tp.top, sg = SIGLAS[tp.n];
    out.push(`<rect x="${bx}" y="142" width="${bw}" height="${t2 ? 126 : t1 ? 98 : 68}" rx="4" fill="none" stroke="${GRIS}"/><path d="M${bx} 168h${bw}" stroke="${GRIS}"/>`, tx(m, 160, 'Peligro posible', { t: 13, p: 700, a: 'middle' }),
      `<rect x="${m - 30}" y="176" width="60" height="26" rx="3" fill="${COLOR_NIVEL[tp.n]}"/>`, tx(m, 196, sg, { t: 18, p: 700, c: tp.n === 3 ? '#fff' : TINTA, a: 'middle' }), t1 ? tx(m, 227, t1, { t: 20, p: 700, a: 'middle' }) : '', t2 ? tx(m, 254, t2, { t: 16, p: 700, c: GRIS, a: 'middle' }) : '');
  }
  // Parcelas.
  let y = 142 + hh + 66;
  const fp = filasParcelas(c, e.alt), cx = [330, 440, 548];
  if (fp.length) {
    out.push(...['Del suelo', 'Mezclada', 'Más inestable'].map((n, i) => tx(hx + cx[i]!, y, n, { t: 16, p: 600, c: GRIS, a: 'end' })));
    fp.forEach((f) => {
      out.push(raya(hx, y + 8, hw), tx(hx, y + 29, f.n, { p: 700 }), tx(hx + 58, y + 29, f.q, { t: 15, c: GRIS }), ...f.v.map((v, j) => `${f.nv[j] ? `<rect x="${hx + cx[j]! - 74}" y="${y + 17}" width="12" height="12" rx="3" fill="${COLOR_NIVEL[f.nv[j]!.n]}"/>` : ''}${tx(hx + cx[j]!, y + 29, v, { p: f.nv[j] ? 700 : 500, a: 'end' })}`));
      y += 30;
    });
  }
  // Análisis, en dos columnas.
  y += 40;
  const xs = analizar(c), r = resumir(c, xs);
  out.push(tx(hx, y, 'Análisis', { t: 20, p: 700 }));
  xs.forEach((q, i) => {
    const x = hx + (i % 2) * 284, yy = y + 28 + Math.floor(i / 2) * 27;
    out.push(`<rect x="${x}" y="${yy - 13}" width="13" height="13" rx="3" fill="${q.id === 'humedad' ? '#8a97ad' : COLOR_NIVEL[q.n]}"/>`, `<text x="${x + 20}" y="${yy}" style="font-size:16px;fill:${TINTA}"><tspan style="font-weight:700">${q.nombre}:</tspan> ${q.corto}</text>`);
  });
  y += 28 + Math.ceil(xs.length / 2) * 27 + 4;
  for (const [t, ys] of [['A favor', r.favor], ['En contra', r.contra]] as const)
    if (ys.length) {
      out.push(`<text x="${hx}" y="${y}" style="font-size:16px;fill:${TINTA}"><tspan style="font-weight:700">${t}:</tspan> ${esc(ys.join(', '))}</text>`);
      y += 24;
    }
  // Valores y niveles.
  const vx = 1290, vw = W - 32 - vx;
  y = 128;
  for (const g of grupos(c, e.alt)) {
    out.push(tx(vx, y, g.t, { t: 20, p: 700 }));
    y += 6;
    for (const [k, v, , nv] of g.xs) {
      out.push(raya(vx, y, vw), tx(vx, y + 18, k, { t: 16 }), nv ? `<rect x="${vx + 300}" y="${y + 6}" width="12" height="12" rx="3" fill="${COLOR_NIVEL[nv.n]}"/>${tx(vx + 320, y + 18, nv.w, { t: 15, c: GRIS })}` : '', tx(vx + vw, y + 18, v, { t: 16, p: 600, a: 'end' }));
      y += 24;
    }
    y += 26;
  }
  const nx = [48, 150, 250, 350, 440, vw], fs = filasNiveles(d, c), paso = Math.min(23, (1030 - y - 26) / Math.max(1, fs.length));
  out.push(tx(vx, y, 'Niveles', { t: 20, p: 700 }));
  y += 22;
  out.push(...COLS_NIVEL.map((n, i) => tx(vx + nx[i]!, y, n, { t: 14, p: 600, c: GRIS, a: 'end' })));
  for (const f of fs) {
    const rs = resaltes(f);
    out.push(raya(vx, y + 5, vw), ...f.map((v, i) => { const q = rs[i]; return q ? `<rect x="${vx + nx[i]! - (i === 5 ? 96 : 40)}" y="${y + 7}" width="${i === 5 ? 98 : 58}" height="${paso - 4}" rx="4" fill="${FONDO_RS[q]}"/>${i === 5 ? '' : tx(vx + nx[i]! + 4, y + paso - 1, FLECHA[q], { t: 11 })}` : ''; }), ...f.map((v, i) => tx(vx + nx[i]!, y + paso - 1, v, { t: 15, p: i ? 400 : 700, a: 'end' })));
    y += paso;
  }
  out.push(tx(vx, 1050, `En las tablas: ${CLAVE_NIVELES.map(([k, n]) => `${FLECHA[k]} ${n}`).join(' · ')}`, { t: 13, c: GRIS }));
  // Abajo: dónde fue y un gráfico por pregunta, cada uno con lo que dice.
  const cel = [{ t: 'De dónde es este sondeo', svg: mapita(d, c, foto), w: MW, h: MH, dice: 'El aro marca 150 km a la redonda. La línea es por dónde se habrá ido el globo, estimado con el viento que midió.' }, ...graficos(d, c, c[parcelaElegida()]).map((g) => ({ t: g.titulo, svg: g.svg, w: GW, h: GH, dice: g.dice }))];
  const sep = 24, cw = (W - 64 - sep * 4) / 5, ch = (cw * GH) / GW;
  out.push(raya(32, 1082, W - 64));
  cel.forEach((q, i) => {
    const x = 32 + i * (cw + sep);
    out.push(tx(x, 1114, q.t, { t: 19, p: 700 }), poner(q.svg, x, 1126, cw, ch), ...renglones(q.dice, 53).slice(0, 5).map((r, j) => tx(x, 1126 + ch + 22 + j * 18, r, { t: 14 })));
  });
  out.push(tx(W - 32, H - 14, 'Medido por el globo; índices calculados por Nubento. Alturas sobre el mar en las tablas y sobre el suelo en los gráficos. No es un pronóstico.', { t: 13, c: GRIS, a: 'end' }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><style>${estilo}svg{--fg:${TINTA};--muted:${GRIS};--bg:#fff;--border:${LINEA}}[data-sk-cur]{display:none}text{font-family:Archivo,system-ui,sans-serif}</style><rect width="${W}" height="${H}" fill="#fff"/>${out.join('')}</svg>`;
}

export async function lamina(d: PerfilResponse): Promise<{ blob: Blob; nombre: string }> {
  const svg = dibujarLamina(d, `${await letra().catch(() => '')}${reglas()}`, await fotoDe(d.estacion, 'claro'));
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image(), c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d')!;
    img.src = url;
    await img.decode();
    g.drawImage(img, 0, 0);
    // Safari carga la letra recién después del primer dibujo.
    await new Promise((r) => setTimeout(r, 120));
    g.drawImage(img, 0, 0, W, H);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
    if (!blob) throw new Error('sin imagen');
    const s = d.estacion.nombre.normalize('NFD').replace(/[^a-zA-Z ]/g, '').trim().toLowerCase().replace(/ +/g, '-');
    return { blob, nombre: `nubento-sondeo-${s}-${d.sondeo.t.slice(0, 13).replace(/\D/g, '')}.png` };
  } finally {
    URL.revokeObjectURL(url);
  }
}
