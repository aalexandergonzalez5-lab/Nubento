/**
 * SGB (Serviço Geológico do Brasil), sistema SACE: mapa público de estaciones con su estado oficial (normal, atenção,
 * alerta, inundação). El mapa no trae la altura: la curva y las cotas de referencia salen del boletín de cada estación,
 * que pesa 127 KB, así que se pide solo cuando alguien la abre.
 */
import type { CurvaRio, EstacionRio, EstadoRio } from '../../../shared/rios.ts';
import { ralear } from './ina.ts';

const BASE = 'https://sace.sgb.gov.br/niveis';
export const SGB_URL = `${BASE}/estacoes_mapa.php?bacia=brasil`;
/** Cuencas del sur de Brasil. "cai" y "taquari" están repetidas dentro de "guaiba". */
const CUENCAS: Record<string, string> = { uruguai: 'Cuenca del Uruguay', guaiba: 'Cuenca del Guaíba', paraguai: 'Cuenca del Paraguay' };

/** Los colores de la leyenda cambian apenas de una cuenca a otra (#ff9933 y #ff6600 son "alerta"): se clasifica por tono. */
export function estadoPorColor(hex: string): EstadoRio {
  const n = parseInt(hex.slice(1), 16);
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (r < 100 && g > 150) return 0;
  if (r > 180 && g > 200 && b < 100) return 1;
  if (r > 200 && g >= 80 && g <= 200 && b < 100) return 2;
  if (r > 180 && g < 80) return 3;
  return null;
}

/** "86510000 - Muçum", "871700 - Barca do Caí - WEB", "AL - Almeirim (123)" → el nombre. */
const limpiar = (s: string) => {
  const n = s.replace(/\\"/g, '"').replace(/^[\w-]+\s+-\s+/, '').replace(/\s+-\s+WEB$/i, '').replace(/\s*\(\d+\)\s*$/, '').trim();
  return n === n.toUpperCase() ? n.toLowerCase().replace(/\p{L}+/gu, (w, i: number) => (i && /^(de|do|da|dos|das)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1))) : n;
};

export function leerMapaSgb(html: string): EstacionRio[] {
  const re = /bacia=(\w+)&pm=(\d+)&s=(\d*)&sr=(\d*)"[\s\S]*?circleMarker\(\[([-\d.]+), ([-\d.]+)\][\s\S]*?fillColor: "(#\w+)"[\s\S]*?bindTooltip\("((?:[^"\\]|\\.)*)"/g;
  const out: EstacionRio[] = [];
  let n = 0;
  for (const m of html.matchAll(re)) {
    n++;
    const [, cuenca, pm, s, sr, lat, lon, color, tip] = m;
    if (!CUENCAS[cuenca] || !s) continue; // sin sensor de nivel (s vacío) es solo un pluviómetro
    out.push({
      id: `sgb-${cuenca}-${pm}-${s}-${sr || 0}`,
      fuente: 'SGB',
      pais: 'BR',
      nombre: limpiar(tip),
      rio: CUENCAS[cuenca],
      lon: Number(lon),
      lat: Number(lat),
      h: null,
      t: null,
      dia: false,
      d24: null,
      alerta: null,
      evac: null,
      estado: estadoPorColor(color),
    });
  }
  if (!n) throw new Error('El mapa del SGB cambió de formato');
  return out;
}

export function boletinUrl(id: string): string | null {
  const m = /^sgb-([a-z]+)-(\d+)-(\d+)-(\d+)$/.exec(id);
  return m && CUENCAS[m[1]] ? `${BASE}/relatorio.php?apenas_grafico=sim&bacia=${m[1]}&pm=${m[2]}&s=${m[3]}&sr=${m[4] === '0' ? '' : m[4]}` : null;
}

/** Boletín de una estación: curva (cm → m), cotas y última medición. Horas de Brasilia (UTC−3). */
export function leerBoletin(html: string, id: string, now: number): CurvaRio {
  const arr = (name: string) => new RegExp(`const ${name} = \\[([^\\]]*)\\]`).exec(html)?.[1].split(',') ?? [];
  const ts = arr('labels').map((x) => Date.parse(`${x.trim().replace(/'/g, '').replace(' ', 'T')}-03:00`));
  const vs = arr('valoresCota').map((x) => (/^\s*-?[\d.]+\s*$/.test(x) ? Number(x) / 100 : NaN));
  const medido = ts.map((t, i): [number, number] => [t, vs[i]]).filter(([t, v]) => Number.isFinite(t) && Number.isFinite(v) && t > now - 10 * 86400_000);
  const niveles: CurvaRio['niveles'] = [];
  for (const [re, nombre, estado] of [[/Cota de aten[^&]*&gt;=\s*([\d.]+)/i, 'Atención', 1], [/Cota de alerta[^&]*&gt;=\s*([\d.]+)/i, 'Alerta', 2], [/Cota de inunda[^&]*&gt;=\s*([\d.]+)/i, 'Inundación', 3]] as const) {
    const m = re.exec(html);
    if (m) niveles.push({ nombre, h: Number(m[1]) / 100, estado });
  }
  const last = medido.at(-1);
  return { id, medido: ralear(medido, 300), previsto: [], niveles, h: last?.[1] ?? null, t: last ? new Date(last[0]).toISOString() : null };
}
