/** «A tu alrededor»: un círculo de 150 km con el lugar en el centro y lo que hay en cada dirección. SVG, sin mapa. */
import { llegadaTxt } from '../../shared/inicio.ts';
import { ALREDEDOR_KM, type InicioResponse, type TormentaCerca } from '../../shared/inicio.ts';
import { SAFE_KM } from '../../shared/rayos.ts';
import { rumbo } from '../../shared/estaciones.ts';
import { esc } from '../ui/panel.ts';
import { hora, n0, nombreTormenta } from './texto.ts';

const RAD = Math.PI / 180;

export function alrededorSvg(d: InicioResponse, p: { lon: number; lat: number }): string {
  const kx = Math.cos(p.lat * RAD) * 111.32;
  const xy = (lon: number, lat: number): [number, number] => [(lon - p.lon) * kx, -(lat - p.lat) * 110.57];
  const f = (x: number) => x.toFixed(1);
  let s = `<defs><clipPath id="al-c"><circle r="${ALREDEDOR_KM}"/></clipPath></defs><circle r="${ALREDEDOR_KM}" class="al-f"/>`;
  s += '<g clip-path="url(#al-c)">';
  for (const t of d.tormentas?.lista ?? []) s += `<path d="${t.hull.map(([x, y], i) => { const [a, b] = xy(x, y); return `${i ? 'L' : 'M'}${f(a)} ${f(b)}`; }).join('')}Z" class="al-t${t.clase >= 2 ? ' f' : ''}"/>`;
  s += '</g>';
  s += `<circle r="50" class="al-r"/><circle r="100" class="al-r"/><path d="M0 ${-ALREDEDOR_KM}V${ALREDEDOR_KM}M${-ALREDEDOR_KM} 0H${ALREDEDOR_KM}" class="al-r"/>`;
  if (d.rayos?.within) s += `<circle r="${SAFE_KM}" class="al-s"/>`;
  // Del más viejo al más nuevo, para que el nuevo quede arriba.
  s += [...d.puntos].reverse().map(([x, y, m]) => { const [a, b] = xy(x, y); return `<circle cx="${f(a)}" cy="${f(b)}" r="${m <= 5 ? 2.4 : 1.7}" class="al-y${m <= 5 ? ' n' : m <= 15 ? '' : ' v'}"/>`; }).join('');
  for (const t of d.tormentas?.lista ?? []) {
    if (!t.mov || t.mov.kmh < 10) continue;
    const [a, b] = xy(t.lon, t.lat);
    if (Math.hypot(a, b) > ALREDEDOR_KM - 12) continue;
    // La flecha mide lo que recorrería en 30 min.
    const L = Math.min(60, Math.max(14, t.mov.kmh / 2));
    s += `<g transform="translate(${f(a)} ${f(b)}) rotate(${t.mov.heading})" class="al-m"><path d="M0 0V${f(-L)}M-5 ${f(-L + 7)}L0 ${f(-L)}L5 ${f(-L + 7)}"/></g>`;
  }
  const puestos: [number, number][] = [[52, 0], [102, 0], [0, 0]];
  for (const e of d.vecinas) {
    const [a, b] = xy(e.lon, e.lat);
    // Que los números no se pisen.
    if (puestos.some(([x, y]) => Math.abs(x - a) < 28 && Math.abs(y - b) < 17)) continue;
    puestos.push([a, b]);
    if (Math.hypot(a, b) > ALREDEDOR_KM - 8) continue;
    s += `<text x="${f(a)}" y="${f(b + 4)}" class="al-e">${n0(e.temp!)}°</text>`;
  }
  s += `<circle r="5.5" class="al-v"/>`;
  s += `<g class="al-k"><text x="52" y="-4">50 km</text><text x="102" y="-4">100 km</text></g>`;
  s += `<g class="al-c"><text y="${-ALREDEDOR_KM - 7}">N</text><text y="${ALREDEDOR_KM + 17}">S</text><text x="${ALREDEDOR_KM + 11}" y="5">E</text><text x="${-ALREDEDOR_KM - 11}" y="5">O</text></g>`;
  return `<svg viewBox="-170 -170 340 340" class="al-svg" role="img" aria-label="${esc(resumen(d))}">${s}</svg>`;
}

export function resumen(d: InicioResponse): string {
  const t = d.tormentas?.lista ?? [];
  const partes = [
    d.tormentas ? (t.length ? `${t.length} ${t.length === 1 ? 'tormenta' : 'tormentas'}` : 'Sin tormentas') : 'Satélite sin datos todavía',
    d.rayos?.complete ? (d.rayosN ? `${d.rayosN.toLocaleString('es-AR')} ${d.rayosN === 1 ? 'rayo' : 'rayos'} en 30 min` : 'sin rayos en 30 min') : '',
  ].filter(Boolean);
  return `${partes.join(' y ')} en ${ALREDEDOR_KM} km a la redonda`;
}

/** Hasta acá una tormenta alta se levanta bien del horizonte (12 km de alto a 150 km: ~4°). */
export const VER_KM = 150;
/** Para mirarla con el celular: la que viene o, si no viene ninguna, la más cercana. null: no hay ninguna a la vista. */
export function paraMirar(ts: TormentaCerca[]): TormentaCerca | null {
  const xs = ts.filter((t) => t.km <= VER_KM).sort((a, b) => a.km - b.km);
  return xs.find((t) => t.eta !== null && !t.baja) ?? xs[0] ?? null;
}

export function dichoTormenta(t: TormentaCerca, now: number): { que: string; como: string } {
  const que = `${nombreTormenta(t)} ${t.km === 0 ? 'sobre tu zona' : `a ${n0(t.km)} km`}`;
  const va = t.mov && t.mov.kmh >= 10 ? `Va hacia el ${rumbo(t.mov.heading)} a ${n0(t.mov.kmh)} km/h` : 'Casi no se mueve o todavía no se sabe adónde va';
  const llega = t.eta !== null ? `: ${t.baja ? 'se está debilitando y puede no llegar' : t.firme === false ? 'podría llegar' : 'llegaría'} ${llegadaTxt(now, t.eta, hora)}` : t.km > 0 && t.mov && t.mov.kmh >= 10 ? `, ${t.baja ? 'se está debilitando y ' : ''}lo más probable es que no llegue acá` : '';
  return { que, como: `${t.km > 0 ? `Lo más fuerte, al ${rumbo(t.hacia)}. ` : `Lo más fuerte está al ${rumbo(t.hacia)}. `}${va}${llega}. ${n0(t.rayosMin)} ${n0(t.rayosMin) === "1" ? "rayo" : "rayos"} por minuto.` };
}
