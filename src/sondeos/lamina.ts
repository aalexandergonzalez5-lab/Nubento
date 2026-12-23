/** El sondeo entero en una imagen horizontal de 1920×1080: los dos diagramas, las tablas y el análisis. */
import fuente from '@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2?url';
import type { PerfilResponse } from '../../shared/sondeos.ts';
import { analizar } from '../../shared/sondeo-analisis.ts';
import { esc } from '../ui/panel.ts';
import { CAPAS, hodografa } from './hodografa.ts';
import { COLS_NIVEL, datosEstacion, filasNiveles, filasParcelas, grupos } from './panel.ts';
import { dibujar, parcelaElegida } from './skewt.ts';
import { capeColorSondeo, lectura } from './texto.ts';

const W = 1920, H = 1080;
/** Siempre en claro: se lee mejor impresa y en los chats. */
const TINTA = '#101a30', GRIS = '#56637a', LINEA = '#d5dcea';
const NOTAS = ['#8a97ad', '#c98a06', '#e2660c', '#d02424'];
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

export function dibujarLamina(d: PerfilResponse, estilo: string): string {
  const { c, svg } = dibujar(d), L = lectura(c), e = d.estacion, ho = hodografa(d, c), out: string[] = [];
  const clave = (x: number, y: number, xs: [string, string, string?][]) => { let q = x; return xs.map(([n, col, dash]) => { const r = `<path d="M${q} ${y - 6}h22" stroke="${col}" stroke-width="4"${dash ? ` stroke-dasharray="${dash}"` : ''}/>${tx(q + 28, y, n, { t: 16, c: GRIS })}`; q += 42 + n.length * 8.4; return r; }).join(''); };
  // Encabezado.
  out.push(`<rect width="${W}" height="92" fill="${TINTA}"/>`, tx(32, 44, e.nombre, { t: 34, p: 700, c: '#fff' }), tx(32, 74, datosEstacion(e, d.sondeo.t), { t: 18, c: '#c3cee2' }),
    tx(W - 32, 44, 'nubento.online', { t: 26, p: 700, c: '#fff', a: 'end' }), tx(W - 32, 74, `${new Date(d.sondeo.t).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'long' })}, ${new Date(d.sondeo.t).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', timeStyle: 'short', hour12: false })} de Argentina`, { t: 18, c: '#c3cee2', a: 'end' }),
    tx(W / 2 + 60, 58, L.titulo, { t: 26, p: 700, c: '#fff', a: 'middle' }));
  // Skew-T.
  out.push(tx(32, 128, 'Temperatura y humedad (Skew-T)', { t: 20, p: 700 }), poner(svg, 22, 138, 666, 888), clave(56, 1044, [['Temperatura', '#d1342b'], ['Rocío', '#0f8a6d'], ['Bulbo húmedo', '#64748b'], [`Aire que sube (${PARCELA[parcelaElegida()]})`, TINTA, '7 4']]));
  // Hodógrafa.
  const hx = 712, hw = 548, hh = Math.round((hw * 330) / 360);
  out.push(tx(hx, 128, 'Viento con la altura (hodógrafa, nudos)', { t: 20, p: 700 }), ho ? poner(ho, hx, 142, hw, hh) : tx(hx, 190, 'Este globo no mandó viento suficiente para dibujarla.', { c: GRIS }), clave(hx, 142 + hh + 26, CAPAS.map((n, i) => [n, ['#c2255c', '#b7791f', '#1c7ed6', '#6d28d9'][i]!])));
  // Parcelas.
  let y = 142 + hh + 66;
  const ps = [c.sup, c.mez, c.mas], fp = filasParcelas(c, e.alt), cx = [330, 440, 548];
  if (fp.length) {
    out.push(...['Del suelo', 'Mezclada', 'Más inestable'].map((n, i) => tx(hx + cx[i]!, y, n, { t: 16, p: 600, c: GRIS, a: 'end' })));
    fp.forEach((f, i) => {
      out.push(raya(hx, y + 8, hw), tx(hx, y + 29, f.n, { p: 700 }), tx(hx + 58, y + 29, f.q, { t: 15, c: GRIS }), ...f.v.map((v, j) => `${i ? '' : `<path d="M${hx + cx[j]! - 52} ${y + 35}h52" stroke="${capeColorSondeo(ps[j]?.cape ?? null)}" stroke-width="4"/>`}${tx(hx + cx[j]!, y + 29, v, { p: i ? 500 : 700, a: 'end' })}`));
      y += 30;
    });
  }
  // Análisis, en dos columnas.
  y += 40;
  out.push(tx(hx, y, 'Qué se puede esperar de ese aire', { t: 20, p: 700 }));
  analizar(c).forEach((q, i) => {
    const x = hx + (i % 2) * 284, yy = y + 28 + Math.floor(i / 2) * 27;
    out.push(`<rect x="${x}" y="${yy - 13}" width="13" height="13" rx="3" fill="${NOTAS[q.id === 'humedad' ? 0 : q.n]}"/>`, `<text x="${x + 20}" y="${yy}" style="font-size:16px;fill:${TINTA}"><tspan style="font-weight:700">${q.nombre}:</tspan> ${q.corto}</text>`);
  });
  // Valores y niveles.
  const vx = 1290, vw = W - 32 - vx;
  y = 128;
  for (const g of grupos(c, e.alt)) {
    out.push(tx(vx, y, g.t, { t: 20, p: 700 }));
    y += 6;
    for (const [k, v] of g.xs) {
      out.push(raya(vx, y, vw), tx(vx, y + 18, k, { t: 16 }), tx(vx + vw, y + 18, v, { t: 16, p: 600, a: 'end' }));
      y += 24;
    }
    y += 26;
  }
  const nx = [48, 150, 250, 350, 440, vw], fs = filasNiveles(d, c), paso = Math.min(23, (1048 - y - 26) / Math.max(1, fs.length));
  out.push(tx(vx, y, 'Niveles', { t: 20, p: 700 }));
  y += 22;
  out.push(...COLS_NIVEL.map((n, i) => tx(vx + nx[i]!, y, n, { t: 14, p: 600, c: GRIS, a: 'end' })));
  for (const f of fs) {
    out.push(raya(vx, y + 5, vw), ...f.map((v, i) => tx(vx + nx[i]!, y + paso - 1, v, { t: 15, p: i ? 400 : 700, a: 'end' })));
    y += paso;
  }
  out.push(tx(W - 32, 1070, 'Medido por el globo; índices calculados por Nubento. Alturas sobre el nivel del mar. No es un pronóstico.', { t: 14, c: GRIS, a: 'end' }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><style>${estilo}svg{--fg:${TINTA};--muted:${GRIS};--bg:#fff;--border:${LINEA}}[data-sk-cur]{display:none}text{font-family:Archivo,system-ui,sans-serif}</style><rect width="${W}" height="${H}" fill="#fff"/>${out.join('')}</svg>`;
}

export async function lamina(d: PerfilResponse): Promise<{ blob: Blob; nombre: string }> {
  const svg = dibujarLamina(d, `${await letra().catch(() => '')}${reglas()}`);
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
